package com.routefinder.geo;

import java.util.List;

/**
 * A journey to re-order: the starting location plus every destination, each
 * carrying the delivery constraints the planner collected.
 *
 * <p>{@code priority} is "high", "medium" or "low"; {@code deliveryMinutes} is
 * the estimated time spent delivering at that stop. Both are optional, so a
 * plain list of stops can be optimized on driving time alone.
 *
 * <p>The travel mode and the vehicle's own efficiency and fuel price are optional
 * too. Motor vehicles need them for the cost estimate; walking does not.
 */
public record OptimizeRequest(
        LatLng start,
        List<Stop> stops,
        String mode,
        String fuelType,
        Double efficiency,
        Double pricePerUnit,
        String currency,
        Double fuelKmPerLitre) {

    public record Stop(
            String id,
            double lat,
            double lon,
            String priority,
            Integer deliveryMinutes) {

        public LatLng point() {
            return new LatLng(lat, lon);
        }
    }
}
