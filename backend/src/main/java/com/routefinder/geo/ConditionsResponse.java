package com.routefinder.geo;

import java.util.List;

/**
 * Result of applying a road condition (simulation or live) from a given origin.
 * All route values come from the recalculated OSRM road geometry. Fuel and
 * cost are estimates from the user's own vehicle values.
 */
public record ConditionsResponse(
        String statusLabel,
        String conditionType,
        String conditionLabel,
        String conditionNote,
        boolean simulated,
        boolean live,
        boolean feasible,
        String message,
        LatLng zoneCenter,
        Double zoneRadiusMeters,
        List<String> order,
        boolean orderChanged,
        Metrics before,
        Metrics after,
        RouteResponse route,
        boolean detourUsed,
        boolean avoidsClosedRoad,
        double simulatedDelaySeconds,
        double roadDurationSeconds,
        double affectedMeters,
        boolean journeyActive,
        boolean completedPreserved,
        List<String> reasons,
        String attribution,
        String note) {

    /** durationSeconds is total journey time: effective driving plus every delivery duration. */
    public record Metrics(
            double distanceMeters,
            double durationSeconds,
            double drivingSeconds,
            double fuelAmount,
            String fuelUnit,
            double energyCost) {
    }
}
