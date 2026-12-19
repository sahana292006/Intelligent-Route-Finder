package com.routefinder.geo;

import java.util.List;

/**
 * The result of a stop-order optimization.
 *
 * <p>Every distance and driving time here is measured on the road network by the
 * routing engine's distance matrix, using the profile of the chosen travel mode.
 * {@code durationSeconds} is the estimated total journey time: driving time plus
 * the delivery duration at every stop. Fuel, energy and cost are estimates
 * derived from those road distances and the values the user entered — they are
 * not measurements.
 */
public record OptimizeResponse(
        List<String> order,
        Metrics original,
        Metrics optimized,
        double savedDistanceMeters,
        double savedDurationSeconds,
        Double savedFuelAmount,
        Double savedCost,
        String mode,
        String modeLabel,
        EnergyEstimate energy,
        String matrixSource,
        String method,
        boolean changed,
        List<StopTiming> itinerary,
        List<String> reasons,
        String note,
        boolean priorityUsed,
        String tradeoff) {

    /** durationSeconds is total journey time: driving plus every delivery duration. */
    public record Metrics(
            double distanceMeters,
            double durationSeconds,
            double drivingSeconds,
            double fuelAmount,
            String fuelUnit,
            double energyCost) {
    }

    /** When each stop is reached and how long the delivery there takes. */
    public record StopTiming(String id, double arrivalSeconds, double serviceSeconds, String priority) {
    }
}
