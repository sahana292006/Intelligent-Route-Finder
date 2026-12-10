package com.routefinder.geo;

import java.util.List;

/**
 * The re-ordered remaining stops after a deviation, with the numbers measured on
 * the road network from the driver's current position.
 */
public record JourneyResponse(
        List<String> order,
        String method,
        String reason,
        double distanceMeters,
        double durationSeconds,
        EnergyEstimate energy,
        boolean changed,
        double thresholdMetres,
        String pinnedStopId,
        String note) {
}
