package com.routefinder.geo;

import java.util.List;

/**
 * Result of an optional TomTom live traffic check along the planned route.
 *
 * <p>TomTom road segments do not share IDs with OSRM, so flow is sampled at
 * evenly spaced points on the route and matched by location. That match is an
 * approximation and is labelled as such in the browser.
 *
 * <p>{@code status} is the simple traffic condition for people who deliver:
 * light, moderate, heavy or unavailable. It uses TomTom's documented relative
 * speed bands (free flow 90-100%, heavy 62.5-90%, slow 35-62.5%). A reported
 * closure is always heavy.
 */
public record LiveTrafficResponse(
        boolean configured,
        boolean connected,
        String provider,
        String statusLabel,
        String status,
        String message,
        double averageRatio,
        int sampledPoints,
        int slowPoints,
        boolean roadClosureDetected,
        List<Sample> samples,
        String lastUpdated,
        String attribution,
        String note) {

    public record Sample(
            double lat,
            double lon,
            double currentSpeedKmph,
            double freeFlowSpeedKmph,
            double currentTravelTimeSeconds,
            double freeFlowTravelTimeSeconds,
            double ratio,
            boolean roadClosure,
            double confidence,
            String status) {
    }
}
