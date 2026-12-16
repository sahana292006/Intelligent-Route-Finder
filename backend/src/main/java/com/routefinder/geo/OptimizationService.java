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
 * <p>Each destination carries a priority (High, Medium or Low) and a delivery
 * duration. The optimizer scores an order by driving time plus a priority
 * penalty, and adds every delivery duration to the estimated total journey time.
 * Delivery time at one stop is included before the arrival at the next stop.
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
            priority[index] = rank(stop.priority());
            deliverySeconds[index] = deliverySeconds(stop.deliveryMinutes());
        }

        int[] original = new int[count];
        for (int index = 0; index < count; index += 1) original[index] = index + 1;

        RouteOptimizer.Result solved =
                RouteOptimizer.solve(matrix.duration(), matrix.distance(), priority, deliverySeconds);

        OptimizeResponse.Metrics before = measure(original, matrix, deliverySeconds, vehicle);
        OptimizeResponse.Metrics after = measure(solved.order(), matrix, deliverySeconds, vehicle);

        boolean changed = !Arrays.equals(original, solved.order());
        EnergyEstimate energy = EnergyCalculator.estimate(after.distanceMeters(), vehicle);

        log.info("Optimized {} stop(s) by {} with {}: {} m -> {} m, total {} s -> {} s",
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
                itinerary(stops, solved.order(), matrix.duration(), deliverySeconds),
                reasons(stops, solved, before, after, changed, mode, vehicle),
                note(mode, vehicle));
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

    private static String note(TravelMode mode, EnergyCalculator.Vehicle vehicle) {
        if (!vehicle.motorised()) {
            return "Optimised with the OSRM foot profile, so walking times use foot paths. "
                    + "Total journey time includes the delivery duration at every stop. "
                    + "Walking uses no fuel, so no fuel or cost figure is shown.";
        }
        return "Optimised with the OSRM car road network and free-flow driving times. "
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
        if (value == null) return "medium";
        return switch (value.trim().toLowerCase(Locale.ROOT)) {
            case "high", "urgent" -> "high";
            case "low" -> "low";
            default -> "medium";
        };
    }

    private static List<String> reasons(
            List<OptimizeRequest.Stop> stops,
            RouteOptimizer.Result solved,
            OptimizeResponse.Metrics before,
            OptimizeResponse.Metrics after,
            boolean changed,
            TravelMode mode,
            EnergyCalculator.Vehicle vehicle) {

        List<String> reasons = new ArrayList<>();

        if (!changed) {
            reasons.add("Your order is already the best found for these stops and priorities, so nothing was moved.");
        } else {
            reasons.add(String.format(
                    "Re-ordering the stops changes the route from %.1f km to %.1f km and the estimated "
                            + "total journey time from %s to %s.",
                    before.distanceMeters() / 1000,
                    after.distanceMeters() / 1000,
                    minutes(before.durationSeconds()),
                    minutes(after.durationSeconds())));
        }

        reasons.add("Total journey time is driving time plus the delivery duration at every stop. "
                + "The delivery time at one stop is added before the arrival at the next stop.");
        reasons.add(String.format(
                "Priority rule: each time a lower-priority stop is placed before a higher-priority stop, "
                        + "its score increases by %s for each priority level (High to Low is two levels). "
                        + "The optimizer picks the lowest score: driving time plus this priority penalty. "
                        + "High priority carries more weight, but it does not guarantee a fixed visit order "
                        + "when the extra driving is large.",
                minutes(RouteOptimizer.PRIORITY_PENALTY_SECONDS)));
        reasons.add("Method: " + solved.method() + ".");
        reasons.add("Travel mode: " + mode.label() + " — " + mode.profileLabel() + ".");

        if (changed && after.drivingSeconds() > before.drivingSeconds() + 1) {
            reasons.add(String.format(
                    "The chosen order uses %s more driving time to move higher-priority stops earlier.",
                    minutes(after.drivingSeconds() - before.drivingSeconds())));
        }

        if (vehicle.motorised()) {
            reasons.add(String.format(
                    "Estimated %s use: %.2f %s for the optimized order (%.2f %s before), at %s %s. "
                            + "This is an estimate, not measured consumption.",
                    vehicle.fuel().label().toLowerCase(Locale.ROOT),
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
        if (priority == null) return RouteOptimizer.MEDIUM;
        return switch (priority.trim().toLowerCase(Locale.ROOT)) {
            case "high", "urgent" -> RouteOptimizer.HIGH;
            case "low" -> RouteOptimizer.LOW;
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
