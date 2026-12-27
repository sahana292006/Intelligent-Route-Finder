package com.routefinder.geo;

import java.util.Locale;
import java.util.stream.Collectors;

/**
 * Turns distance + the user's own efficiency and price into consumption and cost.
 *
 * <p>consumption = (road kilometres) / (kilometres per litre, kg or kWh)<br>
 * cost        = consumption × (price per litre, kg or kWh)
 *
 * <p>No value is hardcoded: a missing efficiency or price is a validation error,
 * not a silent default.
 */
final class EnergyCalculator {

    private static final double MAX_EFFICIENCY = 200.0;
    private static final double MAX_PRICE = 10_000.0;
    private static final String DEFAULT_CURRENCY = "INR";

    private EnergyCalculator() {
    }

    /** The validated vehicle inputs for one journey. */
    record Vehicle(TravelMode mode, FuelType fuel, double efficiency, double pricePerUnit, String currency) {
        boolean motorised() {
            return fuel != null;
        }
    }

    /**
     * Checks the vehicle inputs before any upstream call is made, so the user gets
     * a clear message instead of a late failure. Fuel details are optional: when
     * the fuel type, efficiency or price is missing, the vehicle carries no fuel
     * estimate and the route is optimized on distance and travel time only.
     */
    static Vehicle resolve(TravelMode mode, String fuelKey, Double efficiency, Double price, String currency) {
        if (mode == null) throw new GeoBadRequestException("Choose a travel mode.");
        String validCurrency = normaliseCurrency(currency);
        if (!mode.needsFuel()) {
            return new Vehicle(mode, null, 0, 0, validCurrency);
        }

        FuelType fuel = null;
        if (fuelKey != null && !fuelKey.isBlank()) {
            fuel = FuelType.from(fuelKey)
                    .orElseThrow(() -> new GeoBadRequestException(
                            "Choose a valid fuel type for a " + mode.label().toLowerCase(Locale.ROOT) + "."));
            if (!mode.fuels().contains(fuel)) {
                String allowed = mode.fuels().stream().map(FuelType::label).collect(Collectors.joining(", "));
                throw new GeoBadRequestException(
                        "A " + mode.label().toLowerCase(Locale.ROOT) + " cannot use " + fuel.label()
                                + ". Choose one of: " + allowed + ".");
            }
        }

        // Only values that were entered are validated. Missing values mean
        // "not calculated", not a rejected route.
        if (efficiency != null && (!(efficiency > 0) || efficiency > MAX_EFFICIENCY)) {
            String unit = fuel == null ? "km per unit" : fuel.efficiencyUnit();
            throw new GeoBadRequestException(
                    "Efficiency must be more than 0 and at most " + (int) MAX_EFFICIENCY + " " + unit + ".");
        }
        if (price != null && (!(price > 0) || price > MAX_PRICE)) {
            String unit = fuel == null ? "per unit" : fuel.priceUnit();
            throw new GeoBadRequestException(
                    "Price must be more than 0 and at most " + (int) MAX_PRICE + " " + unit + ".");
        }

        if (fuel == null || efficiency == null || price == null) {
            return new Vehicle(mode, null, 0, 0, validCurrency);
        }
        return new Vehicle(mode, fuel, efficiency, price, validCurrency);
    }

    /** Null for walking: there is no fuel or energy figure to show. */
    static EnergyEstimate estimate(double metres, Vehicle vehicle) {
        if (vehicle == null || !vehicle.motorised()) return null;

        double kilometres = metres / 1000.0;
        double consumption = kilometres / vehicle.efficiency();
        double cost = consumption * vehicle.pricePerUnit();
        FuelType fuel = vehicle.fuel();

        return new EnergyEstimate(
                fuel.key(),
                fuel.label(),
                round(vehicle.efficiency(), 2),
                fuel.efficiencyUnit(),
                round(vehicle.pricePerUnit(), 2),
                fuel.priceLabel(),
                round(consumption, 3),
                fuel.consumptionUnit(),
                round(cost, 2),
                vehicle.currency());
    }

    private static String normaliseCurrency(String currency) {
        if (currency == null || currency.isBlank()) return DEFAULT_CURRENCY;
        String code = currency.trim().toUpperCase(Locale.ROOT);
        if (!code.matches("[A-Z]{3}")) {
            throw new GeoBadRequestException("Currency must be a three-letter code, for example INR.");
        }
        return code;
    }

    static double round(double value, int places) {
        double factor = Math.pow(10, places);
        return Math.round(value * factor) / factor;
    }
}
