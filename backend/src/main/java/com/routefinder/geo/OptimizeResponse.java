package com.routefinder.geo;

import java.util.List;

/**
 * The result of a stop-order optimization.
 *
 * <p>Every distance and time here is measured on the road network by the routing
 * engine's distance matrix, using the profile of the chosen travel mode. Fuel,
 * energy and cost are estimates derived from those road distances and the values
 * the user entered — they are not measurements.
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
        boolean deadlinesMet,
        List<StopTiming> itinerary,
        List<String> reasons,
        String note) {

    /** fuelAmount uses the fuel's own unit: litres, kg or kWh. Zero for walking. */
    public record Metrics(
            double distanceMeters,
            double durationSeconds,
            double fuelAmount,
            String fuelUnit,
            double energyCost) {
    }

    /** When each stop is reached in the optimized order, in seconds of driving. */
    public record StopTiming(String id, double arrivalSeconds, Double deadlineSeconds, boolean late) {
    }
}
