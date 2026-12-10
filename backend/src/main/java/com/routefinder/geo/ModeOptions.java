package com.routefinder.geo;

import java.util.List;

/** The travel modes this server can route, and whether each one answered recently. */
public record ModeOptions(List<Option> modes) {

    public record Option(
            String key,
            String label,
            String profileLabel,
            boolean needsFuel,
            boolean available,
            String unavailableReason,
            List<Fuel> fuels) {
    }

    public record Fuel(
            String key,
            String label,
            String efficiencyUnit,
            String priceUnit,
            String priceLabel) {
    }
}
