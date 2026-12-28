package com.routefinder.geo;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * Applies a simulated (or live) road condition to the route and recalculates the
 * real OSRM road geometry, distance, time and fuel.
 *
 * <p>How the simulation changes the calculation:
 * <ul>
 *   <li>Only the route part inside the selected road stretch is affected.</li>
 *   <li>Traffic, construction and restriction multiply the time spent inside
 *       that stretch by a fixed factor. Distances always come from OSRM.</li>
 *   <li>A road closure must be avoided completely. The service adds a real
 *       waypoint beside the closed stretch and asks OSRM for a detour route.
 *       A detour that still enters the closed stretch is rejected.</li>
 *   <li>Re-optimization runs the existing {@link RouteOptimizer} on a matrix
 *       that includes the condition, then measures the best order on the real
 *       road network under the condition. The current order is only replaced
 *       when the new route is genuinely better; after a closure the new route
 *       may honestly be longer than the original free-flow route.</li>
 * </ul>
 *
 * <p>Nothing here calls a paid service. Live mode uses TomTom only when the
 * user configured a free API key on the server.
 */
@Service
public class ConditionsService {

    private static final Logger log = LoggerFactory.getLogger(ConditionsService.class);

    private static final int MAX_STOPS = 24;
    private static final int MAX_DELIVERY_MINUTES = 24 * 60;
    private static final double MIN_RADIUS_METRES = 25;
    private static final double MAX_RADIUS_METRES = 1000;
    private static final double CORRIDOR_BUFFER_METRES = 200;
    /** Distances beyond the simulated stretch edge tried for a detour route. */
    private static final double[] DETOUR_OFFSETS = { 120, 300, 520 };
    private static final int MAX_DETOUR_ATTEMPTS = 6;

    private final RoadMatrixClient matrices;
    private final RoutingService routing;
    private final TomTomTrafficService liveTraffic;

    public ConditionsService(RoadMatrixClient matrices, RoutingService routing, TomTomTrafficService liveTraffic) {
        this.matrices = matrices;
        this.routing = routing;
        this.liveTraffic = liveTraffic;
    }

    public ConditionsResponse apply(ConditionsRequest request) {
        if (request == null || request.start() == null) {
            throw new GeoBadRequestException(
                    "A starting location is needed before road conditions can be applied.");
        }
        List<OptimizeRequest.Stop> stops = request.stops() == null ? List.of() : request.stops();
        if (stops.isEmpty()) {
            throw new GeoBadRequestException(
                    "Add or keep at least one destination before applying road conditions.");
        }
        if (stops.size() > MAX_STOPS) {
            throw new GeoBadRequestException(
                    "Road condition simulation supports up to " + MAX_STOPS + " destinations.");
        }

        LatLng start = request.start();
        requireCoordinates(start);
        for (OptimizeRequest.Stop stop : stops) {
            if (stop == null) throw new GeoBadRequestException("One of the destinations is missing.");
            requireCoordinates(stop.point());
        }

        TravelMode mode = TravelMode.from(request.mode())
                .orElseThrow(() -> new GeoBadRequestException("Choose a valid travel mode."));
        EnergyCalculator.Vehicle vehicle = EnergyCalculator.resolve(
                mode, request.fuelType(), request.efficiency(), request.pricePerUnit(), request.currency());

        ConditionSpec spec = request.condition();
        RoadCondition.Type type = spec == null ? RoadCondition.Type.NORMAL : RoadCondition.parse(spec.type());
        boolean journeyActive = Boolean.TRUE.equals(request.journeyActive());
        boolean optimize = Boolean.TRUE.equals(request.optimize());

        LatLng zoneCenter = null;
        Double zoneRadius = null;
        if (RoadCondition.isSimulated(type)) {
            if (spec.lat() == null || spec.lon() == null) {
                throw new GeoBadRequestException(
                        "Choose the road stretch on the map before applying this condition.");
            }
            zoneCenter = new LatLng(spec.lat(), spec.lon());
            requireCoordinates(zoneCenter);
            zoneRadius = spec.radiusMeters() == null
                    ? RoadCondition.defaultRadius(type)
                    : spec.radiusMeters();
            if (!(zoneRadius >= MIN_RADIUS_METRES) || zoneRadius > MAX_RADIUS_METRES) {
                throw new GeoBadRequestException(
                        "The affected road stretch must be between " + (int) MIN_RADIUS_METRES
                                + " and " + (int) MAX_RADIUS_METRES + " metres.");
            }
        } else if (type == RoadCondition.Type.LIVE && !liveTraffic.configured()) {
            throw new GeoBadRequestException(
                    "Live traffic is not connected. Add a free TomTom API key on the server "
                            + "(TOMTOM_API_KEY) and restart the backend.");
        }

        int count = stops.size();
        List<LatLng> points = new ArrayList<>(count + 1);
        points.add(start);
        for (OptimizeRequest.Stop stop : stops) points.add(stop.point());

        RoadMatrixClient.Matrix matrix = matrices.fetch(points, mode);

        int[] priority = new int[count];
        double[] deliverySeconds = new double[count];
        for (int index = 0; index < count; index += 1) {
            OptimizeRequest.Stop stop = stops.get(index);
            priority[index] = rank(stop.priority());
            deliverySeconds[index] = deliverySeconds(stop.deliveryMinutes());
        }
        int[] incomingOrder = new int[count];
        for (int index = 0; index < count; index += 1) incomingOrder[index] = index + 1;

        // One real road route for the current order. It also gives the before
        // figures, the line that live traffic is sampled on and the base for a
        // closure detour. Using the route (not the matrix) keeps before and
        // after figures built from the same OSRM road response.
        RouteResponse baseRoute = routing.route(points, mode);
        ConditionsResponse.Metrics before = measureRoute(baseRoute, deliverySeconds, vehicle);

        List<RoadCondition.Zone> zones = new ArrayList<>();
        LiveTrafficResponse liveCheck = null;
        if (RoadCondition.isSimulated(type)) {
            zones.add(new RoadCondition.Zone(
                    zoneCenter, zoneRadius, RoadCondition.factor(type), RoadCondition.closed(type),
                    RoadCondition.label(type)));
        } else if (type == RoadCondition.Type.LIVE) {
            liveCheck = liveTraffic.check(baseRoute.geometry());
            if (!liveCheck.connected()) {
                throw new GeoServiceException(liveCheck.message());
            }
            zones.addAll(liveTraffic.zonesFor(liveCheck, baseRoute.geometry()));
        }

        boolean allowDetours = type != RoadCondition.Type.LIVE || hasClosure(zones);
        RouteChoice original = bestRoute(points, zones, mode, baseRoute, allowDetours);

        List<OptimizeRequest.Stop> chosenStops = stops;
        boolean orderChanged = false;
        boolean optimizerTried = false;
        boolean optimizerFoundBetterButRejected = false;
        String optimizerNote = "";
        RouteChoice chosen = original;

        if (optimize) {
            optimizerTried = true;
            double[][] adjusted = conditionWeightedDuration(matrix.duration(), points, zones);
            RouteOptimizer.Result solved = RouteOptimizer.solve(
                    adjusted, matrix.distance(), priority, deliverySeconds, vehicle.motorised());
            optimizerNote = solved.method();

            int[] candidateOrder = solved.order();
            if (!Arrays.equals(candidateOrder, incomingOrder)) {
                List<OptimizeRequest.Stop> candidateStops = orderedStops(stops, candidateOrder);
                List<LatLng> candidatePoints = pointsFor(start, candidateStops);
                RouteResponse candidateBase = routing.route(candidatePoints, mode);
                RouteChoice candidate = bestRoute(candidatePoints, zones, mode, candidateBase, true);

                boolean accept = false;
                if (candidate.feasible()) {
                    if (!original.feasible()) {
                        accept = true;
                    } else {
                        double originalEffective = original.effectiveDrivingSeconds();
                        double candidateEffective = candidate.effectiveDrivingSeconds();
                        // A worse candidate is never presented as an improvement.
                        if (candidateEffective < originalEffective - 1) {
                            accept = true;
                        } else if (Math.abs(candidateEffective - originalEffective) <= 1
                                && candidate.route().distanceMeters()
                                < original.route().distanceMeters() - 1) {
                            accept = true;
                        }
                    }
                }
                if (accept) {
                    chosenStops = candidateStops;
                    orderChanged = true;
                    chosen = candidate;
                } else {
                    optimizerFoundBetterButRejected = true;
                    optimizerNote = "Re-optimization proposed another order, but it was not better "
                            + "feasible under the condition, so the current order is kept.";
                }
            }
        }

        boolean hasClosure = hasClosure(zones);
        String attribution = attributionFor(type, mode);
        String note = note(type, mode, vehicle);

        if (!chosen.feasible()) {
            String message = infeasibleMessage(type, zones, journeyActive);
            List<String> reasons = new ArrayList<>();
            reasons.add(RoadCondition.note(type));
            if (journeyActive) reasons.add(dynamicNote(request));
            if (optimizerTried && !optimizerNote.isBlank()) reasons.add("Optimizer: " + optimizerNote);
            reasons.add("The current order was not replaced because no feasible route was found.");
            log.info("Road condition {} infeasible for {} stop(s) from {}", RoadCondition.key(type), count, journeyActive ? "current position" : "start");
            return new ConditionsResponse(
                    RoadCondition.statusLabel(type),
                    RoadCondition.key(type),
                    RoadCondition.label(type),
                    RoadCondition.note(type),
                    RoadCondition.isSimulated(type),
                    type == RoadCondition.Type.LIVE,
                    false,
                    message,
                    zoneCenter,
                    zoneRadius,
                    ids(stops),
                    false,
                    before,
                    before,
                    null,
                    false,
                    false,
                    0,
                    0,
                    0,
                    journeyActive,
                    journeyActive,
                    reasons,
                    attribution,
                    note);
        }

        RouteResponse adjustedRoute = adjustedRoute(chosen, type, mode);
        ConditionsResponse.Metrics after = measureRoute(adjustedRoute, deliverySeconds, vehicle);
        boolean avoidsClosedRoad = hasClosure && chosen.feasible();

        List<String> orderIds = ids(chosenStops);
        List<String> reasons = reasonsFor(
                type, zones, before, after, chosen, orderChanged, journeyActive, request,
                optimizerTried, optimizerNote, optimizerFoundBetterButRejected, liveCheck, zoneRadius);

        String message = messageFor(
                type, zones, before, after, chosen, orderChanged, journeyActive, request,
                optimizerTried, optimizerFoundBetterButRejected, liveCheck, hasClosure);

        log.info("Road condition {} (simulated={}, live={}) for {} stop(s) from {}: {} m -> {} m, driving {} s -> {} s (delay {} s, detour {})",
                RoadCondition.key(type), RoadCondition.isSimulated(type), type == RoadCondition.Type.LIVE,
                count, journeyActive ? "current position" : "start",
                Math.round(before.distanceMeters()), Math.round(after.distanceMeters()),
                Math.round(before.drivingSeconds()), Math.round(after.drivingSeconds()),
                Math.round(chosen.delaySeconds()), chosen.detourUsed());

        return new ConditionsResponse(
                RoadCondition.statusLabel(type),
                RoadCondition.key(type),
                RoadCondition.label(type),
                RoadCondition.note(type),
                RoadCondition.isSimulated(type),
                type == RoadCondition.Type.LIVE,
                true,
                message,
                zoneCenter,
                zoneRadius,
                orderIds,
                orderChanged,
                before,
                after,
                adjustedRoute,
                chosen.detourUsed(),
                avoidsClosedRoad,
                round(chosen.delaySeconds(), 1),
                round(chosen.roadDrivingSeconds(), 1),
                round(chosen.affectedMeters(), 1),
                journeyActive,
                journeyActive,
                reasons,
                attribution,
                note);
    }

    /* ---------------- route choice under conditions ---------------- */

    private record Eval(
            boolean violatesClosure,
            String violatedLabel,
            double delaySeconds,
            double affectedMeters,
            double[] legDelays,
            RoadCondition.Zone targetZone,
            int targetLegIndex) {
    }

    private record RouteChoice(
            boolean feasible,
            RouteResponse route,
            Eval eval,
            boolean detourUsed,
            double delaySeconds,
            double affectedMeters) {

        double effectiveDrivingSeconds() {
            return route.durationSeconds() + eval.delaySeconds();
        }

        double roadDrivingSeconds() {
            return route.durationSeconds();
        }
    }

    private RouteChoice bestRoute(
            List<LatLng> orderedPoints,
            List<RoadCondition.Zone> zones,
            TravelMode mode,
            RouteResponse baseRoute,
            boolean allowDetours) {
        Eval baseEval = evaluate(baseRoute, zones);
        if (zones.isEmpty()) {
            return new RouteChoice(true, baseRoute, baseEval, false, 0, 0);
        }
        if (!allowDetours && !baseEval.violatesClosure()) {
            return new RouteChoice(true, baseRoute, baseEval, false,
                    baseEval.delaySeconds(), baseEval.affectedMeters());
        }

        boolean needDetour = baseEval.violatesClosure() || baseEval.delaySeconds() > 5;
        if (!needDetour) {
            return new RouteChoice(true, baseRoute, baseEval, false,
                    baseEval.delaySeconds(), baseEval.affectedMeters());
        }

        RouteChoice best = baseEval.violatesClosure()
                ? null
                : new RouteChoice(true, baseRoute, baseEval, false,
                        baseEval.delaySeconds(), baseEval.affectedMeters());
        double baseEffective = baseEval.violatesClosure()
                ? Double.POSITIVE_INFINITY
                : baseRoute.durationSeconds() + baseEval.delaySeconds();
        double bestEffective = baseEffective;
        // A detour is only reported when it gives a real gain, not a rounding win.
        double requiredGain = Math.max(15, baseEffective * 0.05);

        RoadCondition.Zone target = baseEval.targetZone();
        int legIndex = Math.max(0, Math.min(orderedPoints.size() - 2, baseEval.targetLegIndex()));
        if (target == null) {
            return best != null
                    ? best
                    : new RouteChoice(false, baseRoute, baseEval, false, 0, 0);
        }

        GeoMath.Nearest nearest = GeoMath.nearestOnPolyline(target.center(), baseRoute.geometry());
        double heading = nearest == null ? 0 : nearest.headingRadians();
        int attempts = 0;
        boolean closureTarget = target.closed();

        for (double offset : DETOUR_OFFSETS) {
            for (int side = 0; side < 2; side += 1) {
                if (attempts >= MAX_DETOUR_ATTEMPTS) break;
                double bearing = heading + (side == 0 ? Math.PI / 2 : -Math.PI / 2)
                        + (offset > 400 ? (side == 0 ? Math.PI / 4 : -Math.PI / 4) : 0);
                LatLng anchor = GeoMath.destination(target.center(), bearing, target.radiusMeters() + offset);
                attempts += 1;
                try {
                    RouteResponse via = routeVia(orderedPoints, legIndex, anchor, mode);
                    Eval viaEval = evaluate(via, zones);
                    if (viaEval.violatesClosure()) continue;
                    double effective = via.durationSeconds() + viaEval.delaySeconds();
                    if (best == null || effective < bestEffective - 1e-6) {
                        best = new RouteChoice(true, via, viaEval, true,
                                viaEval.delaySeconds(), viaEval.affectedMeters());
                        bestEffective = effective;
                    }
                    // A feasible detour for a closure is enough; for traffic stop as
                    // soon as a genuinely faster alternative beats the delayed route.
                    if (closureTarget || bestEffective < baseEffective - requiredGain) {
                        return best;
                    }
                } catch (GeoServiceException ignored) {
                    // No road route through this anchor; try the next nearby road.
                }
            }
        }

        if (best != null && (baseEval.violatesClosure() || bestEffective < baseEffective - requiredGain)) {
            return best;
        }
        if (!baseEval.violatesClosure()) {
            return new RouteChoice(true, baseRoute, baseEval, false,
                    baseEval.delaySeconds(), baseEval.affectedMeters());
        }
        return new RouteChoice(false, baseRoute, baseEval, false, 0, 0);
    }

    /**
     * Adds one real road waypoint beside the affected stretch and asks OSRM for
     * the route. Legs are merged back so there is still one leg per destination.
     */
    private RouteResponse routeVia(
            List<LatLng> orderedPoints,
            int legIndex,
            LatLng anchor,
            TravelMode mode) {
        List<LatLng> waypoints = new ArrayList<>(orderedPoints);
        int insertAt = Math.max(1, Math.min(waypoints.size() - 1, legIndex + 1));
        waypoints.add(insertAt, anchor);

        RouteResponse raw = routing.route(waypoints, mode);
        int deliveryLegs = orderedPoints.size() - 1;
        if (raw.legs() == null || raw.legs().size() != waypoints.size() - 1) {
            throw new GeoServiceException(
                    "The routing service returned an unexpected detour shape. Please try again.");
        }

        List<RouteLeg> merged = new ArrayList<>(deliveryLegs);
        int cursor = 0;
        for (int leg = 0; leg < deliveryLegs; leg += 1) {
            int parts = leg == legIndex ? 2 : 1;
            double distance = 0;
            double duration = 0;
            for (int part = 0; part < parts && cursor < raw.legs().size(); part += 1, cursor += 1) {
                distance += raw.legs().get(cursor).distanceMeters();
                duration += raw.legs().get(cursor).durationSeconds();
            }
            merged.add(new RouteLeg(distance, duration));
        }

        return new RouteResponse(
                raw.distanceMeters(),
                raw.durationSeconds(),
                raw.geometry(),
                merged,
                raw.steps(),
                raw.attribution(),
                raw.mode(),
                raw.modeLabel(),
                raw.profileLabel());
    }

    private static Eval evaluate(RouteResponse route, List<RoadCondition.Zone> zones) {
        List<LatLng> geometry = route.geometry() == null ? List.of() : route.geometry();
        List<RouteLeg> legs = route.legs() == null ? List.of() : route.legs();
        int legCount = legs.size();
        double[] legDelays = new double[Math.max(0, legCount)];
        if (zones.isEmpty() || geometry.size() < 2 || legCount == 0) {
            return new Eval(false, null, 0, 0, legDelays, null, 0);
        }

        double[] cum = new double[geometry.size()];
        for (int i = 1; i < geometry.size(); i += 1) {
            cum[i] = cum[i - 1] + GeoMath.distance(geometry.get(i - 1), geometry.get(i));
        }
        double geomTotal = cum[cum.length - 1];
        double geometryScale = geomTotal > 1e-6 ? route.distanceMeters() / geomTotal : 1;

        double[] legStart = new double[legCount];
        double[] legEnd = new double[legCount];
        double cursor = 0;
        for (int leg = 0; leg < legCount; leg += 1) {
            legStart[leg] = cursor;
            cursor += Math.max(0, legs.get(leg).distanceMeters());
            legEnd[leg] = cursor;
        }
        double legSum = cursor;
        double legScale = legSum > 1e-6 ? route.distanceMeters() / legSum : 1;
        for (int leg = 0; leg < legCount; leg += 1) {
            legStart[leg] *= legScale;
            legEnd[leg] *= legScale;
        }

        double totalDelay = 0;
        double affected = 0;
        boolean violates = false;
        String violatedLabel = null;
        RoadCondition.Zone targetZone = null;
        int targetLeg = 0;
        double bestZoneScore = -1;

        for (RoadCondition.Zone zone : zones) {
            double zoneInside = 0;
            boolean zoneViolated = false;
            double[] legInside = new double[legCount];

            for (int i = 0; i < geometry.size() - 1; i += 1) {
                double fraction = GeoMath.insideFraction(
                        geometry.get(i), geometry.get(i + 1), zone.center(), zone.radiusMeters());
                if (fraction <= 0) continue;

                double segStart = cum[i] * geometryScale;
                double segEnd = cum[i + 1] * geometryScale;
                double segLength = segEnd - segStart;
                double inside = segLength * fraction;
                zoneInside += inside;
                if (zone.closed() && inside > 0.05) zoneViolated = true;

                if (segLength > 1e-6) {
                    for (int leg = 0; leg < legCount; leg += 1) {
                        double overlap = Math.min(segEnd, legEnd[leg]) - Math.max(segStart, legStart[leg]);
                        if (overlap > 0) legInside[leg] += inside * (overlap / segLength);
                    }
                }
            }

            int busiestLeg = 0;
            double busiest = -1;
            for (int leg = 0; leg < legCount; leg += 1) {
                if (legInside[leg] > busiest) {
                    busiest = legInside[leg];
                    busiestLeg = leg;
                }
            }

            double zoneDelay = 0;
            double busiestDelay = 0;
            if (!zone.closed()) {
                for (int leg = 0; leg < legCount; leg += 1) {
                    double legDistance = legs.get(leg).distanceMeters();
                    double fraction = legDistance > 1e-6
                            ? Math.min(1, legInside[leg] / legDistance)
                            : 0;
                    double delay = legs.get(leg).durationSeconds() * fraction * (zone.factor() - 1.0);
                    legDelays[leg] += delay;
                    zoneDelay += delay;
                    if (delay > busiestDelay) busiestDelay = delay;
                }
            }

            totalDelay += zoneDelay;
            affected += zoneInside;

            if (zoneViolated) {
                violates = true;
                violatedLabel = zone.label();
                if (targetZone == null || !targetZone.closed()) {
                    targetZone = zone;
                    targetLeg = busiestLeg;
                    bestZoneScore = Double.MAX_VALUE;
                }
            } else if (!zone.closed() && zoneDelay > 0
                    && (targetZone == null || (!targetZone.closed() && zoneDelay > bestZoneScore))) {
                targetZone = zone;
                targetLeg = busiestLeg;
                bestZoneScore = zoneDelay;
            }
        }

        return new Eval(violates, violatedLabel, totalDelay, affected, legDelays, targetZone, targetLeg);
    }

    private RouteResponse adjustedRoute(RouteChoice choice, RoadCondition.Type type, TravelMode mode) {
        RouteResponse raw = choice.route();
        List<RouteLeg> legs = raw.legs() == null ? List.of() : raw.legs();
        List<RouteLeg> adjusted = new ArrayList<>(legs.size());
        double total = 0;
        for (int i = 0; i < legs.size(); i += 1) {
            double delay = i < choice.eval().legDelays().length ? choice.eval().legDelays()[i] : 0;
            double duration = legs.get(i).durationSeconds() + delay;
            adjusted.add(new RouteLeg(legs.get(i).distanceMeters(), duration));
            total += duration;
        }
        if (adjusted.isEmpty()) total = raw.durationSeconds() + choice.delaySeconds();
        return new RouteResponse(
                raw.distanceMeters(),
                total,
                raw.geometry(),
                adjusted,
                raw.steps(),
                attributionFor(type, mode),
                raw.mode(),
                raw.modeLabel(),
                raw.profileLabel());
    }

    /* ---------------- scoring and metrics ---------------- */

    private static double[][] conditionWeightedDuration(
            double[][] duration,
            List<LatLng> points,
            List<RoadCondition.Zone> zones) {
        int n = duration.length;
        double[][] adjusted = new double[n][n];
        for (int i = 0; i < n; i += 1) adjusted[i] = duration[i].clone();
        if (zones.isEmpty()) return adjusted;

        for (int i = 0; i < n; i += 1) {
            for (int j = 0; j < n; j += 1) {
                if (i == j) continue;
                double factor = 1.0;
                boolean closedCorridor = false;
                for (RoadCondition.Zone zone : zones) {
                    if (!zone.closed() && zone.factor() <= 1.05) continue;
                    double straight = GeoMath.distanceToSegment(
                            zone.center(), points.get(i), points.get(j));
                    if (straight <= zone.radiusMeters() + CORRIDOR_BUFFER_METRES) {
                        if (zone.closed()) closedCorridor = true;
                        else factor = Math.max(factor, Math.min(zone.factor(), 4.0));
                    }
                }
                if (closedCorridor) adjusted[i][j] *= 8.0;
                else adjusted[i][j] *= factor;
            }
        }
        return adjusted;
    }

    private static ConditionsResponse.Metrics measureOrder(
            int[] order,
            RoadMatrixClient.Matrix matrix,
            double[] deliverySeconds,
            EnergyCalculator.Vehicle vehicle) {
        double distance = 0;
        double driving = 0;
        int previous = 0;
        for (int node : order) {
            distance += matrix.distance()[previous][node];
            driving += matrix.duration()[previous][node];
            previous = node;
        }
        return metrics(distance, driving, deliverySeconds, vehicle);
    }

    private static ConditionsResponse.Metrics measureRoute(
            RouteResponse route,
            double[] deliverySeconds,
            EnergyCalculator.Vehicle vehicle) {
        return metrics(route.distanceMeters(), route.durationSeconds(), deliverySeconds, vehicle);
    }

    private static ConditionsResponse.Metrics metrics(
            double distance,
            double driving,
            double[] deliverySeconds,
            EnergyCalculator.Vehicle vehicle) {
        double delivery = 0;
        for (double seconds : deliverySeconds) delivery += seconds;
        EnergyEstimate energy = EnergyCalculator.estimate(distance, vehicle);
        double amount = energy == null ? 0 : energy.consumption();
        String unit = energy == null ? "" : energy.consumptionUnit();
        double cost = energy == null ? 0 : energy.cost();
        return new ConditionsResponse.Metrics(distance, driving + delivery, driving, amount, unit, cost);
    }

    /* ---------------- messages ---------------- */

    private String messageFor(
            RoadCondition.Type type,
            List<RoadCondition.Zone> zones,
            ConditionsResponse.Metrics before,
            ConditionsResponse.Metrics after,
            RouteChoice chosen,
            boolean orderChanged,
            boolean journeyActive,
            ConditionsRequest request,
            boolean optimizerTried,
            boolean optimizerRejected,
            LiveTrafficResponse liveCheck,
            boolean hasClosure) {
        StringBuilder text = new StringBuilder();
        if (journeyActive) {
            text.append(dynamicNote(request)).append(" ");
        }

        switch (type) {
            case NORMAL -> text.append("Route recalculated with normal free-flow road conditions.");
            case MODERATE, HEAVY, CONSTRUCTION, RESTRICTION -> {
                text.append(RoadCondition.label(type)).append(" simulated on the selected road stretch");
                text.append(" (time inside it × ")
                        .append(String.format(Locale.ROOT, "%.1f", chosen.eval() == null ? RoadCondition.factor(type) : RoadCondition.factor(type)))
                        .append("). ");
                appendDelay(text, chosen, before, after);
                if (chosen.detourUsed()) {
                    text.append(" A real OSRM detour around the slower stretch was faster than staying on it.");
                } else {
                    text.append(" No faster feasible detour was found, so the route keeps this stretch with the simulated delay.");
                }
            }
            case ROAD_CLOSURE -> {
                if (chosen.detourUsed()) {
                    text.append("Road closure simulated. The recalculated OSRM route avoids the closed stretch by a real detour.");
                    double extraMetres = after.distanceMeters() - before.distanceMeters();
                    if (extraMetres > 1) {
                        text.append(" The detour is ")
                                .append(String.format(Locale.ROOT, "%.1f km", extraMetres / 1000))
                                .append(" longer than the original free-flow route, which is expected after a closure.");
                    }
                } else if (chosen.affectedMeters() <= 0.05) {
                    text.append("Road closure simulated. The current route does not pass through the closed stretch.");
                } else {
                    text.append("Road closure simulated. The route avoids the closed stretch.");
                }
            }
            case LIVE -> {
                text.append("Live traffic checked from TomTom. ");
                if (liveCheck != null) text.append(liveCheck.message()).append(" ");
                if (zones.isEmpty()) {
                    text.append("No notable delay or closure was reported on the sampled points, so the route is unchanged.");
                } else {
                    appendDelay(text, chosen, before, after);
                    if (chosen.detourUsed()) {
                        text.append(" A detour avoided a live closure or slow stretch.");
                    }
                    text.append(" TomTom segments are matched to the OSRM route by location, so this is an approximation.");
                }
            }
        }

        if (orderChanged) {
            text.append(" Remaining stops were re-ordered under the condition; the before-and-after comparison shows the real road result.");
        } else if (optimizerTried) {
            text.append(optimizerRejected
                    ? " Re-optimization did not find a better feasible stop order under this condition, so the current order is kept."
                    : " The stop order is already the best feasible order found under this condition.");
        }
        if (hasClosure && chosen.feasible() && !chosen.detourUsed() && chosen.affectedMeters() <= 0.05) {
            text.append(" Closed road avoided.");
        }
        if (type != RoadCondition.Type.NORMAL && !journeyActive) {
            text.append(type == RoadCondition.Type.LIVE
                    ? " Status: LIVE DATA."
                    : " Status: SIMULATION — not live traffic.");
        }
        return text.toString().trim();
    }

    private List<String> reasonsFor(
            RoadCondition.Type type,
            List<RoadCondition.Zone> zones,
            ConditionsResponse.Metrics before,
            ConditionsResponse.Metrics after,
            RouteChoice chosen,
            boolean orderChanged,
            boolean journeyActive,
            ConditionsRequest request,
            boolean optimizerTried,
            String optimizerNote,
            boolean optimizerRejected,
            LiveTrafficResponse liveCheck,
            Double zoneRadius) {
        List<String> reasons = new ArrayList<>();
        reasons.add(RoadCondition.note(type));

        if (type == RoadCondition.Type.LIVE && liveCheck != null && liveCheck.connected()) {
            reasons.add(String.format(Locale.ROOT,
                    "TomTom live sample: %d point(s), average travel-time ratio %.2f, %d slow point(s), closure detected: %s. "
                            + "Flow data is matched to the OSRM route by location; it is not an exact road-segment match.",
                    liveCheck.sampledPoints(), liveCheck.averageRatio(), liveCheck.slowPoints(),
                    liveCheck.roadClosureDetected() ? "yes" : "no"));
        }

        if (!zones.isEmpty() && RoadCondition.isSimulated(type)) {
            reasons.add(String.format(Locale.ROOT,
                    "Affected road stretch: about %.0f m of the route inside a %.0f m radius. "
                            + "Simulated delay on this route: %s.",
                    chosen.affectedMeters(), zoneRadius == null ? 0 : zoneRadius,
                    duration(chosen.delaySeconds())));
        }
        if (chosen.detourUsed()) {
            double extra = after.distanceMeters() - before.distanceMeters();
            reasons.add(String.format(Locale.ROOT,
                    "Real OSRM detour via a nearby road: %.2f km total distance (%s%.1f km compared with before).",
                    after.distanceMeters() / 1000, extra >= 0 ? "+" : "", extra / 1000));
        }
        if (type == RoadCondition.Type.ROAD_CLOSURE && chosen.feasible()) {
            reasons.add("Closure check: the returned road geometry does not enter the closed stretch.");
        }
        if (chosen.route() != null && chosen.route().legs() != null) {
            reasons.add("Every remaining destination is visited once; distance and time come from the recalculated OSRM route, and fuel and cost use your vehicle values.");
        }
        reasons.add(String.format(Locale.ROOT,
                "Before: %.1f km, %s driving (%s total). After the condition: %.1f km, %s driving (%s total).",
                before.distanceMeters() / 1000, duration(before.drivingSeconds()), duration(before.durationSeconds()),
                after.distanceMeters() / 1000, duration(after.drivingSeconds()), duration(after.durationSeconds())));
        if (before.drivingSeconds() > 0 && !RoadCondition.isSimulated(type) && type != RoadCondition.Type.NORMAL) {
            reasons.add("Live traffic is approximate; observed samples can add delay to the free-flow road time.");
        }
        if (journeyActive) reasons.add(dynamicNote(request));
        if (optimizerTried) {
            reasons.add(optimizerNote.isBlank()
                    ? "Stop order checked with the existing balanced optimizer on a condition-weighted matrix; the final figures come from the real road route."
                    : optimizerNote);
        }
        if (orderChanged) {
            reasons.add("Order changed: the new order is measured on the real road network under this condition; a worse candidate is never shown as an improvement.");
        }
        if (optimizerRejected) {
            reasons.add("The current order is kept because no better feasible order was found.");
        }
        return reasons;
    }

    private static void appendDelay(
            StringBuilder text,
            RouteChoice chosen,
            ConditionsResponse.Metrics before,
            ConditionsResponse.Metrics after) {
        if (chosen.delaySeconds() > 0.5) {
            text.append("Simulated delay inside the affected stretch: ")
                    .append(duration(chosen.delaySeconds())).append(". ");
        }
        text.append(String.format(Locale.ROOT,
                "Recalculated road route: %.1f km and %s driving (%s total with deliveries), against %.1f km and %s driving before. ",
                after.distanceMeters() / 1000, duration(after.drivingSeconds()), duration(after.durationSeconds()),
                before.distanceMeters() / 1000, duration(before.drivingSeconds())));
    }

    private static String infeasibleMessage(
            RoadCondition.Type type,
            List<RoadCondition.Zone> zones,
            boolean journeyActive) {
        String base = type == RoadCondition.Type.ROAD_CLOSURE || hasClosure(zones)
                ? "No feasible road route avoids the closed stretch from this position. "
                        + "OSRM could not find a detour around the closed stretch with the nearby roads that were tried. "
                        + "Try a smaller closure radius, move the closure to another road, or reset conditions."
                : "No feasible road route was found under this condition from this position. "
                        + "Try another road stretch or reset conditions.";
        return journeyActive ? "Completed stops were preserved. " + base : base;
    }

    private static String dynamicNote(ConditionsRequest request) {
        int completed = request.completedCount() == null ? 0 : Math.max(0, request.completedCount());
        return "Recalculated from your current position; "
                + (completed > 0
                        ? completed + " completed stop" + (completed == 1 ? " is" : "s are") + " preserved and kept out of the route. "
                        : "completed stops are kept out of the route. ")
                + "Only the remaining destinations are included.";
    }

    private static String note(RoadCondition.Type type, TravelMode mode, EnergyCalculator.Vehicle vehicle) {
        String fuel = vehicle.motorised()
                ? " Fuel and cost are estimates from the recalculated road distance and your vehicle values."
                : mode.needsFuel()
                        ? " No fuel details were provided, so no fuel or cost figure is shown."
                        : " Walking uses no fuel, so no fuel or cost figure is shown.";
        if (type == RoadCondition.Type.NORMAL) {
            return "OSRM free-flow road route (" + mode.key() + ", " + mode.profileLabel() + "). "
                    + "No traffic or road condition is applied." + fuel;
        }
        if (type == RoadCondition.Type.LIVE) {
            return "LIVE DATA from TomTom is sampled by location along the OSRM route and applied approximately. "
                    + "It is not an exact OSRM road-segment match." + fuel;
        }
        return "SIMULATION ONLY — not live traffic. The selected road stretch is simulated with a transparent factor; "
                + "distance and geometry still come from the real OSRM road route. "
                + (type == RoadCondition.Type.ROAD_CLOSURE
                        ? "The closed stretch must be avoided completely."
                        : "Only time inside the affected stretch is changed; distance changes only when a real detour is used.")
                + fuel;
    }

    private static String attributionFor(RoadCondition.Type type, TravelMode mode) {
        String profile = mode == TravelMode.WALKING ? "foot profile" : "car profile";
        return switch (type) {
            case NORMAL -> "Routing by OSRM (" + profile + ") · Map data © OpenStreetMap contributors (ODbL). "
                    + "Travel time is a free-flow estimate and does not include live traffic.";
            case LIVE -> "LIVE DATA: TomTom traffic sampled along an OSRM road route (" + profile + "). "
                    + "Map data © OpenStreetMap contributors (ODbL). Location-based sample match only.";
            default -> "SIMULATION: OSRM road route (" + profile + ") with simulated road conditions. "
                    + "Map data © OpenStreetMap contributors (ODbL). Not live traffic.";
        };
    }

    /* ---------------- helpers ---------------- */

    private static List<OptimizeRequest.Stop> orderedStops(
            List<OptimizeRequest.Stop> stops, int[] order) {
        List<OptimizeRequest.Stop> ordered = new ArrayList<>(order.length);
        for (int node : order) ordered.add(stops.get(node - 1));
        return ordered;
    }

    private static List<LatLng> pointsFor(LatLng start, List<OptimizeRequest.Stop> stops) {
        List<LatLng> points = new ArrayList<>(stops.size() + 1);
        points.add(start);
        for (OptimizeRequest.Stop stop : stops) points.add(stop.point());
        return points;
    }

    private static List<String> ids(List<OptimizeRequest.Stop> stops) {
        List<String> ids = new ArrayList<>(stops.size());
        for (int i = 0; i < stops.size(); i += 1) {
            String id = stops.get(i).id();
            ids.add(id == null || id.isBlank() ? "stop-" + (i + 1) : id);
        }
        return ids;
    }

    private static boolean hasClosure(List<RoadCondition.Zone> zones) {
        for (RoadCondition.Zone zone : zones) if (zone.closed()) return true;
        return false;
    }

    private static int rank(String priority) {
        if (priority == null || priority.isBlank()) return RouteOptimizer.MEDIUM;
        return switch (priority.trim().toLowerCase(Locale.ROOT)) {
            case "high", "urgent" -> RouteOptimizer.HIGH;
            case "low" -> RouteOptimizer.LOW;
            case "medium" -> RouteOptimizer.MEDIUM;
            default -> RouteOptimizer.MEDIUM;
        };
    }

    private static double deliverySeconds(Integer minutes) {
        if (minutes == null || minutes <= 0) return 0;
        int capped = Math.min(minutes, MAX_DELIVERY_MINUTES);
        return capped * 60.0;
    }

    private static void requireCoordinates(LatLng point) {
        if (point == null || point.lat() < -90 || point.lat() > 90
                || point.lon() < -180 || point.lon() > 180) {
            throw new GeoBadRequestException("One of the locations has invalid coordinates.");
        }
    }

    private static String duration(double seconds) {
        if (!Double.isFinite(seconds) || seconds <= 0) return "0 min";
        long total = Math.max(1, Math.round(seconds / 60));
        if (total < 60) return total + " min";
        long hours = total / 60;
        long rest = total % 60;
        return rest == 0 ? hours + " h" : hours + " h " + rest + " min";
    }

    private static double round(double value, int places) {
        double factor = Math.pow(10, places);
        return Math.round(value * factor) / factor;
    }
}
