package com.routefinder.geo;

import java.util.List;

/**
 * A journey to re-order: the starting location plus every destination, each
 * carrying the optional delivery constraints the planner collected.
 *
 * <p>{@code priority} is "urgent", "normal" or "low"; {@code deadlineMinutes} is
 * how many minutes of driving the delivery may take from departure. Both are
 * optional, so a plain list of stops can be optimized on distance alone.
 */
public record OptimizeRequest(LatLng start, List<Stop> stops, Double fuelKmPerLitre) {

    public record Stop(String id, double lat, double lon, String priority, Double deadlineMinutes) {

        public LatLng point() {
            return new LatLng(lat, lon);
        }
    }
}
