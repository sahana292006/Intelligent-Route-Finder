package com.routefinder.geo;

import java.util.List;

/**
 * A computed road route. Values come straight from the routing engine — nothing
 * is estimated locally, and no travel-time prediction beyond the engine's own
 * model (which assumes free-flowing traffic).
 */
public record RouteResponse(
        double distanceMeters,
        double durationSeconds,
        List<LatLng> geometry,
        List<RouteLeg> legs,
        String attribution) {
}
