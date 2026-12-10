package com.routefinder.geo;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Re-orders delivery stops using real road-network distances.
 *
 * <p>One OSRM table request supplies the driving distance and time between every
 * pair of points, so the optimizer never has to guess. The caller then asks for
 * the actual route in the chosen order, which means the distance and travel time
 * shown to the user still come from the routing engine's own response.
 *
 * <p>The stop-order search itself lives in {@link RouteOptimizer} and is unchanged.
 * This service only feeds it the matrix of the selected travel mode and turns the
 * result into a screen-ready response.
 *
 * <p>Fuel, energy and cost are estimates: the user supplies the vehicle's
 * efficiency and the price. No live traffic, fuel-price or road-condition data is
 * used.
 */
@Service
public class OptimizationService {

    private static final Logger log = LoggerFactory.getLogger(OptimizationService.class);

    private static final int MAX_STOPS = 24;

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
        double[] deadlineSeconds = new double[count];
        for (int index = 0; index < count; index += 1) {
            OptimizeRequest.Stop stop = stops.get(index);
            priority[index] = rank(stop.priority());
            Double minutes = stop.deadlineMinutes();
            deadlineSeconds[index] = minutes == null || minutes <= 0 ? 0 : minutes * 60;
        }

        int[] original = new int[count];
        for (int index = 0; index < count; index += 1) original[index] = index + 1;

        RouteOptimizer.Result solved =
                RouteOptimizer.solve(matrix.duration(), matrix.distance(), priority, deadlineSeconds);

        OptimizeResponse.Metrics before = measure(original, matrix, vehicle);
        OptimizeResponse.Metrics after = measure(solved.order(), matrix, vehicle);

        boolean changed = !Arrays.equals(original, solved.order());
        boolean deadlinesMet = solved.latenessSeconds() <= 0.5;
        EnergyEstimate energy = EnergyCalculator.estimate(after.distanceMeters(), vehicle);

        log.info("Optimized {} stop(s) by {} with {}: {} m -> {} m, {} s -> {} s",
                count, mode.key(), solved.exact() ? "exact DP" : "2-opt heuristic",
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
                deadlinesMet,
                itinerary(stops, solved.order(), matrix.duration(), deadlineSeconds),
                reasons(stops, priority, deadlineSeconds, solved, before, after, changed, mode, vehicle),
                note(mode, vehicle));
    }

    /* ---------------- helpers ---------------- */

    private static OptimizeResponse.Metrics measure(
            int[] order, RoadMatrixClient.Matrix matrix, EnergyCalculator.Vehicle vehicle) {
        double metres = 0;
        double seconds = 0;
        int previous = 0;
        for (int node : order) {
            metres += matrix.distance()[previous][node];
            seconds += matrix.duration()[previous][node];
            previous = node;
        }

        EnergyEstimate energy = EnergyCalculator.estimate(metres, vehicle);
        double amount = energy == null ? 0 : energy.consumption();
        String unit = energy == null ? "" : energy.consumptionUnit();
        double cost = energy == null ? 0 : energy.cost();
        return new OptimizeResponse.Metrics(metres, seconds, amount, unit, cost);
    }

    private static String note(TravelMode mode, EnergyCalculator.Vehicle vehicle) {
        if (!vehicle.motorised()) {
            return "Optimised with the OSRM foot profile, so walking times use foot paths. "
                    + "Walking uses no fuel, so no fuel or cost figure is shown.";
        }
        return "Optimised with the OSRM car road network and free-flow driving times. "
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

    private static List<OptimizeResponse.StopTiming> itinerary(
            List<OptimizeRequest.Stop> stops, int[] order, double[][] duration, double[] deadlineSeconds) {
        List<OptimizeResponse.StopTiming> timings = new ArrayList<>(order.length);
        double seconds = 0;
        int previous = 0;
        for (int node : order) {
            seconds += duration[previous][node];
            previous = node;
            double deadline = deadlineSeconds[node - 1];
            timings.add(new OptimizeResponse.StopTiming(
                    stops.get(node - 1).id(),
                    seconds,
                    deadline > 0 ? deadline : null,
                    deadline > 0 && seconds > deadline));
        }
        return timings;
    }

    private static List<String> reasons(
            List<OptimizeRequest.Stop> stops,
            int[] priority,
            double[] deadlineSeconds,
            RouteOptimizer.Result solved,
            OptimizeResponse.Metrics before,
            OptimizeResponse.Metrics after,
            boolean changed,
            TravelMode mode,
            EnergyCalculator.Vehicle vehicle) {

        List<String> reasons = new ArrayList<>();

        if (!changed) {
            reasons.add("Your order is already the best found for these stops, so nothing was moved.");
        } else {
            reasons.add(String.format(
                    "Re-ordering the stops cuts the drive from %.1f km to %.1f km and from %s to %s.",
                    before.distanceMeters() / 1000,
                    after.distanceMeters() / 1000,
                    minutes(before.durationSeconds()),
                    minutes(after.durationSeconds())));
        }

        reasons.add("Method: " + solved.method() + ".");
        reasons.add("Travel mode: " + mode.label() + " — " + mode.profileLabel() + ".");

        boolean hasDeadline = false;
        boolean hasUrgent = false;
        for (int index = 0; index < priority.length; index += 1) {
            if (deadlineSeconds[index] > 0) hasDeadline = true;
            if (priority[index] == RouteOptimizer.URGENT) hasUrgent = true;
        }

        if (hasDeadline) {
            if (solved.latenessSeconds() <= 0.5) {
                reasons.add("Every delivery still arrives inside its time limit, and urgent stops are not "
                        + "pushed behind lower-priority ones when that would make them late.");
            } else {
                reasons.add(String.format(
                        "No order can meet every time limit: the best found is %s late in total. "
                                + "Allow more time or move the affected stops.",
                        minutes(solved.latenessSeconds())));
            }
        } else if (hasUrgent) {
            reasons.add("No time limits were set, so the order minimizes driving time; delivery priority "
                    + "only breaks ties between routes of equal length.");
        } else {
            reasons.add("No deadlines or priorities were set, so the order purely minimizes driving time.");
        }

        if (vehicle.motorised()) {
            reasons.add(String.format(
                    "Estimated %s use: %.2f %s for the optimized order (%.2f %s before), at %s %s. "
                            + "This is an estimate, not measured consumption.",
                    vehicle.fuel().label().toLowerCase(java.util.Locale.ROOT),
                    after.fuelAmount(),
                    after.fuelUnit(),
                    before.fuelAmount(),
                    before.fuelUnit(),
                    vehicle.efficiency(),
                    vehicle.fuel().efficiencyUnit()));
            reasons.add(String.format(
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
        if (priority == null) return RouteOptimizer.NORMAL;
        return switch (priority.trim().toLowerCase()) {
            case "urgent", "high" -> RouteOptimizer.URGENT;
            case "low" -> RouteOptimizer.LOW;
            default -> RouteOptimizer.NORMAL;
        };
    }

    private static void requireCoordinates(double lat, double lon) {
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            throw new GeoBadRequestException("One of the locations has invalid coordinates.");
        }
    }
}
