package com.routefinder.geo;

import java.util.List;

/**
 * A mid-journey replan: where the delivery person is now, and the stops that are
 * still open. Completed stops are never sent, so they cannot come back.
 *
 * <p>{@code thresholdMetres} is the deviation distance the user configured;
 * {@code pinnedStopId} is optionally the stop to keep first because the driver is
 * already beside it.
 */
public record JourneyRequest(
        LatLng current,
        List<OptimizeRequest.Stop> remainingStops,
        String mode,
        String fuelType,
        Double efficiency,
        Double pricePerUnit,
        String currency,
        Double thresholdMetres,
        String pinnedStopId) {
}
