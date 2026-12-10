package com.routefinder.journey;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * A journey the client wants to keep. The plan is stored as it was sent, so the
 * route screen can open it again with the same map line and stop order.
 */
public record SavedJourneyRequest(
        String title,
        String startName,
        String destinations,
        Integer stopCount,
        Double distanceMeters,
        Double durationSeconds,
        String mode,
        String modeLabel,
        String fuelType,
        String fuelLabel,
        Double fuelAmount,
        Double energyCost,
        String currency,
        JsonNode plan) {
}
