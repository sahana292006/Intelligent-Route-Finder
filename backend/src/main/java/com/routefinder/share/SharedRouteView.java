package com.routefinder.share;

import java.util.List;

/**
 * The public, read-only content of a shared route.
 *
 * <p>This record is the whole stored payload. It has no field for a driver name,
 * contact number, email or account id, so private details cannot be shared by
 * accident — there is nowhere to put them.
 */
public record SharedRouteView(
        String title,
        List<Point> points,
        List<Coord> geometry,
        double distanceMeters,
        double durationSeconds,
        String mode,
        String modeLabel,
        String profileLabel,
        String fuelType,
        String fuelLabel,
        Double efficiency,
        String efficiencyUnit,
        Double consumption,
        String consumptionUnit,
        Double cost,
        String currency,
        Long sharedAt) {

    public record Point(String kind, int order, String name, String label, double lat, double lon) {
    }

    public record Coord(double lat, double lon) {
    }
}
