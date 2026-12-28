package com.routefinder.geo;

import java.util.List;

/**
 * A computed road route. Values come straight from the routing engine — nothing
 * is estimated locally, and no travel-time prediction beyond the engine's own
 * model (which assumes free-flowing traffic).
 *
 * <p>The mode fields say which profile produced it, so the screen can show that
 * walking used foot paths while motor vehicles used the car road network.
 */
public record RouteResponse(
        double distanceMeters,
        double durationSeconds,
        List<LatLng> geometry,
        List<RouteLeg> legs,
        List<RouteStep> steps,
        String attribution,
        String mode,
        String modeLabel,
        String profileLabel) {
}
