package com.routefinder.geo;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * Re-orders delivery stops using real road-network distances.
 *
 * <p>One OSRM table request supplies the driving distance and time between every
 * pair of points, so the optimizer never has to guess. The caller then asks for
 * the actual route in the chosen order, which means the distance and travel time
 * shown to the user still come from the routing engine's own response.
 *
 * <p>Orders are compared with a normalized balanced objective: road distance
 * (35%), driving time (35%), estimated fuel use (15%) and estimated fuel cost
 * (15%). Fuel and cost come from the user's own vehicle values. Priority is
 * optional: when no High or Low priority is selected, only the balanced
 * objective decides. When priority is selected, its benefit is weighed against
 * the real extra distance, time and cost, so a high-priority stop is not forced
 * first at any cost.
 *
 * <p>Fuel, energy and cost are estimates: the user supplies the vehicle's
 * efficiency and the price. No live traffic, fuel-price or road-condition data is
 * used.
 */
@Service
public class OptimizationService {

    private static final Logger log = LoggerFactory.getLogger(OptimizationService.class);

    private static final int MAX_STOPS = 24;
    private static final int MAX_DELIVERY_MINUTES = 24 * 60;

    private final RoadMatrixClient matrices;

    public OptimizationService(RoadMatrixClient matrices) {
        this.matrices = matrices;
    }

    public OptimizeResponse optimize(OptimizeRequest request) {
        if (request == null || request.start() == null) {
            throw new GeoBadRequestException("A starting location is needed before the order can be optimized.");
        }

        List<OptimizeRequest.Stop> stops = request.stops() == null ? List.of() : request.stops();
        if (stops.isEmpty()) {
            throw new GeoBadRequestException("Add at least one destination before optimizing the route.");
        }
        if (stops.size() > MAX_STOPS) {
            throw new GeoBadRequestException(
                    "Optimization supports up to " + MAX_STOPS + " destinations. Please shorten the journey.");
        }

        LatLng start = request.start();
        requireCoordinates(start.lat(), start.lon());
        for (OptimizeRequest.Stop stop : stops) {
            if (stop == null) throw new GeoBadRequestException("One of the destinations is missing.");
            requireCoordinates(stop.lat(), stop.lon());
        }

        TravelMode mode = TravelMode.from(request.mode())
                .orElseThrow(() -> new GeoBadRequestException("Choose a valid travel mode."));

        // Older clients sent only a km-per-litre value; treat that as petrol.
        Double efficiency = request.efficiency() != null ? request.efficiency() : request.fuelKmPerLitre();
        String fuelKey = request.fuelType();
        if (fuelKey == null && efficiency != null) fuelKey = FuelType.PETROL.key();

        EnergyCalculator.Vehicle vehicle = EnergyCalculator.resolve(
                mode, fuelKey, efficiency, request.pricePerUnit(), request.currency());

        int count = stops.size();
        List<LatLng> points = new ArrayList<>(count + 1);
        points.add(start);
        for (OptimizeRequest.Stop stop : stops) points.add(stop.point());

        RoadMatrixClient.Matrix matrix = matrices.fetch(points, mode);

        int[] priority = new int[count];
        double[] deliverySeconds = new double[count];
        for (int index = 0; index < count; index += 1) {
            OptimizeRequest.Stop stop = stops.get(index);
            // An unselected priority is normal scheduling importance and adds no penalty.
            priority[index] = rank(stop.priority());
            deliverySeconds[index] = deliverySeconds(stop.deliveryMinutes());
        }

        int[] original = new int[count];
        for (int index = 0; index < count; index += 1) original[index] = index + 1;

        boolean priorityUsed = RouteOptimizer.hasNonDefaultPriority(priority);
        RouteOptimizer.Result solved = RouteOptimizer.solve(
                matrix.duration(), matrix.distance(), priority, deliverySeconds, vehicle.motorised());
        RouteOptimizer.Result balanced = solved;
        if (priorityUsed) {
            int[] neutral = new int[count];
            Arrays.fill(neutral, RouteOptimizer.MEDIUM);
            balanced = RouteOptimizer.solve(
                    matrix.duration(), matrix.distance(), neutral, deliverySeconds, vehicle.motorised());
        }

        OptimizeResponse.Metrics before = measure(original, matrix, deliverySeconds, vehicle);
        OptimizeResponse.Metrics after = measure(solved.order(), matrix, deliverySeconds, vehicle);
        OptimizeResponse.Metrics balancedAfter = measure(balanced.order(), matrix, deliverySeconds, vehicle);

        boolean changed = !Arrays.equals(original, solved.order());
        EnergyEstimate energy = EnergyCalculator.estimate(after.distanceMeters(), vehicle);

        String tradeoff = tradeoff(
                priorityUsed, solved, balanced, after, balancedAfter, vehicle);

        log.info("Optimized {} stop(s) by {} with {} (priority {}): {} m -> {} m, total {} s -> {} s",
                count, mode.key(), solved.exact() ? "exact DP" : "2-opt heuristic",
                priorityUsed ? "used" : "not used",
                Math.round(before.distanceMeters()), Math.round(after.distanceMeters()),
                Math.round(before.durationSeconds()), Math.round(after.durationSeconds()));

        return new OptimizeResponse(
                ids(stops, solved.order()),
                before,
                after,
                before.distanceMeters() - after.distanceMeters(),
                before.durationSeconds() - after.durationSeconds(),
                vehicle.motorised()
                        ? EnergyCalculator.round(before.fuelAmount() - after.fuelAmount(), 3)
                        : null,
                vehicle.motorised()
                        ? EnergyCalculator.round(before.energyCost() - after.energyCost(), 2)
                        : null,
                mode.key(),
                mode.label(),
                energy,
                "OSRM road distance matrix (" + mode.profileLabel() + ")",
                solved.method(),
                changed,
                itinerary(stops, solved.order(), matrix.duration(), deliverySeconds),
                reasons(stops, solved, before, after, changed, mode, vehicle, priorityUsed, tradeoff),
                note(mode, vehicle),
                priorityUsed,
                tradeoff);
    }

    /* ---------------- helpers ---------------- */

    /** Driving time plus the delivery durations for the given order. */
    private static OptimizeResponse.Metrics measure(
            int[] order,
            RoadMatrixClient.Matrix matrix,
            double[] deliverySeconds,
            EnergyCalculator.Vehicle vehicle) {
        double metres = 0;
        double driving = 0;
        int previous = 0;
        for (int node : order) {
            metres += matrix.distance()[previous][node];
            driving += matrix.duration()[previous][node];
            previous = node;
        }

        double delivery = 0;
        for (double seconds : deliverySeconds) delivery += seconds;
        double total = driving + delivery;

        EnergyEstimate energy = EnergyCalculator.estimate(metres, vehicle);
        double amount = energy == null ? 0 : energy.consumption();
        String unit = energy == null ? "" : energy.consumptionUnit();
        double cost = energy == null ? 0 : energy.cost();
        return new OptimizeResponse.Metrics(metres, total, driving, amount, unit, cost);
    }

    /**
     * Explains the physical cost of moving high-priority stops earlier when the
     * priority-aware order is worse than the best balanced order without priority.
     */
    private static String tradeoff(
            boolean priorityUsed,
            RouteOptimizer.Result solved,
            RouteOptimizer.Result balanced,
            OptimizeResponse.Metrics after,
            OptimizeResponse.Metrics balancedAfter,
            EnergyCalculator.Vehicle vehicle) {
        if (!priorityUsed || Arrays.equals(solved.order(), balanced.order())) return null;

        double extraMetres = after.distanceMeters() - balancedAfter.distanceMeters();
        double extraSeconds = after.drivingSeconds() - balancedAfter.drivingSeconds();
        double extraCost = after.energyCost() - balancedAfter.energyCost();

        List<String> costs = new ArrayList<>();
        if (extraMetres > 1) costs.add(String.format(Locale.ROOT, "%.1f km more road distance", extraMetres / 1000));
        if (extraSeconds > 1) costs.add(minutes(extraSeconds) + " more driving time");
        if (vehicle.motorised() && extraCost > 0.01) {
            costs.add(String.format(Locale.ROOT, "%s %.2f more estimated fuel cost", vehicle.currency(), extraCost));
        }
        if (costs.isEmpty()) return null;

        return "Priority trade-off: this order uses " + joinWords(costs)
                + " than the best balanced order without priority. It visits higher-priority stops earlier, "
                + "so the optimizer accepted this extra cost.";
    }

    private static String joinWords(List<String> parts) {
        if (parts.size() == 1) return parts.get(0);
        if (parts.size() == 2) return parts.get(0) + " and " + parts.get(1);
        return String.join(", ", parts.subList(0, parts.size() - 1))
                + " and " + parts.get(parts.size() - 1);
    }

    private static String note(TravelMode mode, EnergyCalculator.Vehicle vehicle) {
        if (!mode.needsFuel()) {
            return "Optimized with the OSRM foot profile, so walking times use foot paths. "
                    + "The balanced objective for walking is 50% road distance and 50% walking time. "
                    + "Total journey time includes the delivery duration at every stop. "
                    + "Walking uses no fuel, so no fuel or cost figure is shown.";
        }
        if (!vehicle.motorised()) {
            return "Optimized with the OSRM car road network and free-flow driving times. "
                    + "No fuel details were entered, so the balanced objective uses road distance (50%) "
                    + "and driving time (50%). Total journey time includes the delivery duration at every stop. "
                    + "No fuel use or cost figure is calculated.";
        }
        return "Optimized with the OSRM car road network and free-flow driving times. "
                + "The balanced objective is a normalized weighted sum of road distance (35%), "
                + "driving time (35%), estimated fuel use (15%) and estimated fuel cost (15%). "
                + "Total journey time includes the delivery duration at every stop. "
                + "Fuel or energy use is an estimate from the road distance, your "
                + vehicle.fuel().efficiencyUnit() + " value and your price. "
                + "No live traffic, road works or fuel prices are used.";
    }

    private static List<String> ids(List<OptimizeRequest.Stop> stops, int[] order) {
        List<String> ids = new ArrayList<>(order.length);
        for (int node : order) {
            String id = stops.get(node - 1).id();
            ids.add(id == null || id.isBlank() ? "stop-" + node : id);
        }
        return ids;
    }

    /** Arrival at each stop includes the delivery time spent at earlier stops. */
    private static List<OptimizeResponse.StopTiming> itinerary(
            List<OptimizeRequest.Stop> stops,
            int[] order,
            double[][] duration,
            double[] deliverySeconds) {
        List<OptimizeResponse.StopTiming> timings = new ArrayList<>(order.length);
        double elapsed = 0;
        int previous = 0;
        for (int node : order) {
            elapsed += duration[previous][node];
            previous = node;
            timings.add(new OptimizeResponse.StopTiming(
                    stops.get(node - 1).id(),
                    elapsed,
                    deliverySeconds[node - 1],
                    priorityLabel(node, stops)));
            // Delivery time at this stop is added before the arrival at the next stop.
            elapsed += deliverySeconds[node - 1];
        }
        return timings;
    }

    private static String priorityLabel(int node, List<OptimizeRequest.Stop> stops) {
        String value = stops.get(node - 1).priority();
        if (value == null || value.isBlank()) return "none";
        return switch (value.trim().toLowerCase(Locale.ROOT)) {
            case "high", "urgent" -> "high";
            case "low" -> "low";
            case "medium" -> "medium";
            default -> "none";
        };
    }

    private static List<String> reasons(
            List<OptimizeRequest.Stop> stops,
            RouteOptimizer.Result solved,
            OptimizeResponse.Metrics before,
            OptimizeResponse.Metrics after,
            boolean changed,
            TravelMode mode,
            EnergyCalculator.Vehicle vehicle,
            boolean priorityUsed,
            String tradeoff) {

        List<String> reasons = new ArrayList<>();

        if (!changed) {
            reasons.add("Your order is already the best route found for these stops under the "
                    + (priorityUsed ? "balanced objective and your priorities" : "balanced objective")
                    + ", so nothing was moved.");
        } else {
            reasons.add(String.format(Locale.ROOT,
                    "Re-ordering the stops changes the route from %.1f km to %.1f km and the estimated "
                            + "total journey time from %s to %s.",
                    before.distanceMeters() / 1000,
                    after.distanceMeters() / 1000,
                    minutes(before.durationSeconds()),
                    minutes(after.durationSeconds())));
        }

        if (vehicle.motorised()) {
            reasons.add("Balanced objective: a normalized weighted sum of road distance (35%), driving time "
                    + "(35%), estimated fuel use (15%) and estimated fuel cost (15%). Each measure is divided "
                    + "by the original route's value, so kilometres, minutes, fuel and rupees are comparable.");
        } else {
            reasons.add("Balanced objective: 50% normalized road distance and 50% normalized travel time. "
                    + (mode.needsFuel()
                            ? "No fuel details were provided, so no fuel or cost term is used."
                            : "Walking has no fuel or cost term."));
        }

        if (priorityUsed) {
            reasons.add(String.format(
                    "Priority rule: each time a lower-priority stop is placed before a higher-priority stop, "
                            + "its score increases by %s for each priority level (High to Low is two levels), "
                            + "converted to the same normalized scale. The optimizer compares this with real "
                            + "distance, time, fuel and cost, so a high-priority stop is not forced first at any cost.",
                    minutes(RouteOptimizer.PRIORITY_PENALTY_SECONDS)));
        } else {
            reasons.add("No high or low priority was selected, so the balanced objective alone decided the order.");
        }

        if (tradeoff != null) reasons.add(tradeoff);

        reasons.add("Method: " + solved.method() + ".");
        reasons.add("Travel mode: " + mode.label() + " — " + mode.profileLabel() + ".");

        if (changed && after.drivingSeconds() > before.drivingSeconds() + 1) {
            reasons.add(priorityUsed
                    ? String.format(Locale.ROOT,
                            "The chosen order uses %s more driving time than your original order to visit "
                                    + "higher-priority stops earlier.",
                            minutes(after.drivingSeconds() - before.drivingSeconds()))
                    : String.format(Locale.ROOT,
                            "The chosen order uses %s more driving time than your original order, accepted "
                                    + "because it reduces the weighted distance, fuel and cost measures.",
                            minutes(after.drivingSeconds() - before.drivingSeconds())));
        }
        if (changed && after.distanceMeters() > before.distanceMeters() + 1) {
            reasons.add(priorityUsed
                    ? String.format(Locale.ROOT,
                            "The chosen order uses %.1f km more road distance than your original order to visit "
                                    + "higher-priority stops earlier.",
                            (after.distanceMeters() - before.distanceMeters()) / 1000)
                    : String.format(Locale.ROOT,
                            "The chosen order uses %.1f km more road distance than your original order, accepted "
                                    + "because it saves more weighted time and fuel cost.",
                            (after.distanceMeters() - before.distanceMeters()) / 1000));
        }

        if (vehicle.motorised()) {
            reasons.add(String.format(Locale.ROOT,
                    "Estimated %s use: %.2f %s for the optimized order (%.2f %s before), at %s %s. "
                            + "This is an estimate, not measured consumption.",
                    vehicle.fuel().label().toLowerCase(Locale.ROOT),
                    after.fuelAmount(),
                    after.fuelUnit(),
                    before.fuelAmount(),
                    before.fuelUnit(),
                    vehicle.efficiency(),
                    vehicle.fuel().efficiencyUnit()));
            reasons.add(String.format(Locale.ROOT,
                    "Estimated cost: %s %.2f for the optimized order (%s %.2f before).",
                    vehicle.currency(),
                    after.energyCost(),
                    vehicle.currency(),
                    before.energyCost()));
        }

        return reasons;
    }

    private static String minutes(double seconds) {
        long total = Math.max(1, Math.round(seconds / 60));
        if (total < 60) return total + " min";
        long hours = total / 60;
        long rest = total % 60;
        return rest == 0 ? hours + " h" : hours + " h " + rest + " min";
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

    private static void requireCoordinates(double lat, double lon) {
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            throw new GeoBadRequestException("One of the locations has invalid coordinates.");
        }
    }
}
