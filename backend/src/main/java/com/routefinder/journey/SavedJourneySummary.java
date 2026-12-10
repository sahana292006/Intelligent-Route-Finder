package com.routefinder.journey;

import java.time.Instant;

/** List row for "My Routes" and the dashboard. */
public record SavedJourneySummary(
        Long id,
        String title,
        String startName,
        String destinations,
        int stopCount,
        double distanceMeters,
        double durationSeconds,
        String mode,
        String modeLabel,
        String fuelType,
        String fuelLabel,
        Double fuelAmount,
        Double energyCost,
        String currency,
        Instant createdAt) {

    public static SavedJourneySummary from(SavedJourney journey) {
        return new SavedJourneySummary(
                journey.getId(),
                journey.getTitle(),
                journey.getStartName(),
                journey.getDestinations(),
                journey.getStopCount(),
                journey.getDistanceMeters(),
                journey.getDurationSeconds(),
                journey.getMode(),
                journey.getModeLabel(),
                journey.getFuelType(),
                journey.getFuelLabel(),
                journey.getFuelAmount(),
                journey.getEnergyCost(),
                journey.getCurrency(),
                journey.getCreatedAt());
    }
}
