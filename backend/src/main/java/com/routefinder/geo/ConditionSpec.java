package com.routefinder.geo;

/**
 * The road condition chosen in the route screen. For simulation, {@code lat}
 * and {@code lon} mark the affected stretch (a map click on the route).
 */
public record ConditionSpec(
        String type,
        Double lat,
        Double lon,
        Double radiusMeters) {
}
