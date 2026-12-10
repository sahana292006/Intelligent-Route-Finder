package com.routefinder.geo;

import java.util.Locale;
import java.util.Optional;

/**
 * Fuel or energy a vehicle can use, with the units shown to the user.
 *
 * <p>Petrol and diesel are bought per litre, CNG per kilogram and electricity
 * per kilowatt-hour. The user supplies both the efficiency and the price; the
 * project never hardcodes a fuel price or a vehicle's mileage.
 */
public enum FuelType {

    PETROL("petrol", "Petrol", "L", "per litre", "km/L", "litres"),
    DIESEL("diesel", "Diesel", "L", "per litre", "km/L", "litres"),
    CNG("cng", "CNG", "kg", "per kg", "km/kg", "kg"),
    ELECTRIC("electric", "Electricity", "kWh", "per kWh", "km/kWh", "kWh");

    private final String key;
    private final String label;
    private final String priceUnit;
    private final String priceLabel;
    private final String efficiencyUnit;
    private final String consumptionUnit;

    FuelType(String key, String label, String priceUnit, String priceLabel,
             String efficiencyUnit, String consumptionUnit) {
        this.key = key;
        this.label = label;
        this.priceUnit = priceUnit;
        this.priceLabel = priceLabel;
        this.efficiencyUnit = efficiencyUnit;
        this.consumptionUnit = consumptionUnit;
    }

    public String key() {
        return key;
    }

    public String label() {
        return label;
    }

    /** "L", "kg" or "kWh". */
    public String priceUnit() {
        return priceUnit;
    }

    /** "per litre", "per kg" or "per kWh". */
    public String priceLabel() {
        return priceLabel;
    }

    /** "km/L", "km/kg" or "km/kWh". */
    public String efficiencyUnit() {
        return efficiencyUnit;
    }

    /** "litres", "kg" or "kWh". */
    public String consumptionUnit() {
        return consumptionUnit;
    }

    public static Optional<FuelType> from(String raw) {
        if (raw == null || raw.isBlank()) return Optional.empty();
        String key = raw.trim().toLowerCase(Locale.ROOT);
        for (FuelType fuel : values()) {
            if (fuel.key.equals(key)) return Optional.of(fuel);
        }
        return Optional.empty();
    }
}
