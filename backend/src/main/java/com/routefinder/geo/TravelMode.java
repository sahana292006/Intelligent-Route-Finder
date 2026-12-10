package com.routefinder.geo;

import java.util.List;
import java.util.Locale;
import java.util.Optional;

/**
 * The travel modes the planner offers, with the routing profile each one uses.
 *
 * <p>Two-, three- and four-wheelers all use the car road network, because no
 * free public routing server publishes a scooter- or auto-rickshaw-specific
 * network. Walking uses a real foot profile (foot paths, foot speeds). The
 * profile label is shown to the user so the difference is never hidden.
 */
public enum TravelMode {

    WALKING(
            "walking",
            "Walking",
            "Foot paths and walking times",
            false,
            List.of()),

    TWO_WHEELER(
            "two_wheeler",
            "Two-wheeler",
            "Car road network, free-flow times (no scooter-specific network)",
            true,
            List.of(FuelType.PETROL, FuelType.ELECTRIC)),

    THREE_WHEELER(
            "three_wheeler",
            "Three-wheeler",
            "Car road network, free-flow times (no auto-rickshaw-specific network)",
            true,
            List.of(FuelType.PETROL, FuelType.CNG, FuelType.ELECTRIC)),

    FOUR_WHEELER(
            "four_wheeler",
            "Four-wheeler",
            "Car road network, free-flow times",
            true,
            List.of(FuelType.PETROL, FuelType.DIESEL, FuelType.CNG, FuelType.ELECTRIC));

    private final String key;
    private final String label;
    private final String profileLabel;
    private final boolean needsFuel;
    private final List<FuelType> fuels;

    TravelMode(String key, String label, String profileLabel, boolean needsFuel, List<FuelType> fuels) {
        this.key = key;
        this.label = label;
        this.profileLabel = profileLabel;
        this.needsFuel = needsFuel;
        this.fuels = fuels;
    }

    public String key() {
        return key;
    }

    public String label() {
        return label;
    }

    public String profileLabel() {
        return profileLabel;
    }

    public boolean needsFuel() {
        return needsFuel;
    }

    public List<FuelType> fuels() {
        return fuels;
    }

    /** The default mode for older requests that do not send one. */
    public static TravelMode defaultMode() {
        return FOUR_WHEELER;
    }

    public static Optional<TravelMode> from(String raw) {
        if (raw == null || raw.isBlank()) return Optional.of(defaultMode());
        String key = raw.trim().toLowerCase(Locale.ROOT).replace('-', '_').replace(' ', '_');
        for (TravelMode mode : values()) {
            if (mode.key.equals(key)) return Optional.of(mode);
        }
        return Optional.empty();
    }
}
