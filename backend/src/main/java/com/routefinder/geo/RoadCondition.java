package com.routefinder.geo;

import java.util.Locale;

/**
 * A simulated or live road condition applied to a stretch of the planned route.
 *
 * <p>Simulation factors are transparent estimates, not measured traffic:
 * <ul>
 *   <li>moderate traffic: time inside the stretch × 1.6</li>
 *   <li>heavy traffic: time inside the stretch × 3.0</li>
 *   <li>road construction: time inside the stretch × 2.0</li>
 *   <li>road restriction: time inside the stretch × 1.8</li>
 *   <li>road closure: the stretch must be avoided completely</li>
 * </ul>
 * Only the time spent inside the selected stretch is scaled. Distances always
 * come from the OSRM road geometry of the recalculated route.
 */
final class RoadCondition {

    enum Type {
        NORMAL,
        MODERATE,
        HEAVY,
        ROAD_CLOSURE,
        CONSTRUCTION,
        RESTRICTION,
        LIVE
    }

    /** One circular road stretch with a time factor or a complete closure. */
    record Zone(LatLng center, double radiusMeters, double factor, boolean closed, String label) {
    }

    private RoadCondition() {
    }

    static Type parse(String raw) {
        if (raw == null || raw.isBlank()) return Type.NORMAL;
        String key = raw.trim().toLowerCase(Locale.ROOT).replace('-', '_').replace(' ', '_');
        return switch (key) {
            case "normal", "none", "clear" -> Type.NORMAL;
            case "moderate", "moderate_traffic" -> Type.MODERATE;
            case "heavy", "heavy_traffic" -> Type.HEAVY;
            case "road_closure", "closure", "closed" -> Type.ROAD_CLOSURE;
            case "construction", "road_construction", "road_works" -> Type.CONSTRUCTION;
            case "restriction", "road_restriction", "road_restrictions" -> Type.RESTRICTION;
            case "live", "live_traffic" -> Type.LIVE;
            default -> throw new GeoBadRequestException(
                    "Choose a valid road condition: moderate traffic, heavy traffic, road closure, "
                            + "road construction or road restriction.");
        };
    }

    static String key(Type type) {
        return switch (type) {
            case NORMAL -> "normal";
            case MODERATE -> "moderate";
            case HEAVY -> "heavy";
            case ROAD_CLOSURE -> "road_closure";
            case CONSTRUCTION -> "construction";
            case RESTRICTION -> "restriction";
            case LIVE -> "live";
        };
    }

    static String label(Type type) {
        return switch (type) {
            case NORMAL -> "Normal conditions";
            case MODERATE -> "Moderate traffic";
            case HEAVY -> "Heavy traffic";
            case ROAD_CLOSURE -> "Road closure";
            case CONSTRUCTION -> "Road construction";
            case RESTRICTION -> "Road restrictions";
            case LIVE -> "Live traffic (TomTom)";
        };
    }

    static String statusLabel(Type type) {
        return switch (type) {
            case NORMAL -> "NORMAL CONDITIONS";
            case LIVE -> "LIVE DATA";
            default -> "SIMULATION";
        };
    }

    static double factor(Type type) {
        return switch (type) {
            case MODERATE -> 1.6;
            case HEAVY -> 3.0;
            case CONSTRUCTION -> 2.0;
            case RESTRICTION -> 1.8;
            default -> 1.0;
        };
    }

    static boolean closed(Type type) {
        return type == Type.ROAD_CLOSURE;
    }

    static double defaultRadius(Type type) {
        return type == Type.ROAD_CLOSURE ? 60 : 150;
    }

    static String note(Type type) {
        return switch (type) {
            case NORMAL -> "Free-flow OSRM travel times are used. No traffic or road work is included.";
            case MODERATE -> "SIMULATION: time spent inside the selected road stretch is multiplied by 1.6.";
            case HEAVY -> "SIMULATION: time spent inside the selected road stretch is multiplied by 3.0.";
            case ROAD_CLOSURE -> "SIMULATION: the selected road stretch is fully closed and must be avoided.";
            case CONSTRUCTION -> "SIMULATION: time spent inside the selected road stretch is multiplied by 2.0.";
            case RESTRICTION -> "SIMULATION: time spent inside the selected road stretch is multiplied by 1.8.";
            case LIVE -> "LIVE DATA: TomTom flow samples along this route are applied approximately by location.";
        };
    }

    static boolean isSimulated(Type type) {
        return type != Type.NORMAL && type != Type.LIVE;
    }
}
