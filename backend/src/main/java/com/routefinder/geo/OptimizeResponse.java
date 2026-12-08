package com.routefinder.geo;

import java.util.List;

/**
 * The result of a stop-order optimization.
 *
 * <p>Every number here is measured on the road network by the routing engine's
 * distance matrix. Fuel is an estimate derived from those road distances and the
 * caller's fuel-efficiency value — it is not a measurement.
 */
public record OptimizeResponse(
        List<String> order,
        Metrics original,
        Metrics optimized,
        double savedDistanceMeters,
        double savedDurationSeconds,
        double savedFuelLitres,
        double fuelKmPerLitre,
        String matrixSource,
        String method,
        boolean changed,
        boolean deadlinesMet,
        List<StopTiming> itinerary,
        List<String> reasons,
        String note) {

    public record Metrics(double distanceMeters, double durationSeconds, double fuelLitres) {
    }

    /** When each stop is reached in the optimized order, in seconds of driving. */
    public record StopTiming(String id, double arrivalSeconds, Double deadlineSeconds, boolean late) {
    }
}
