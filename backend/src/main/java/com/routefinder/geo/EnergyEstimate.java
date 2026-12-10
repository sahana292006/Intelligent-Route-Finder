package com.routefinder.geo;

/**
 * An estimate of the fuel or energy a journey uses, and what it costs.
 *
 * <p>Everything here is calculated from the road distance, the efficiency the
 * user entered and the price the user entered. It is an estimate, never a
 * measured consumption, and it uses no live fuel prices.
 */
public record EnergyEstimate(
        String fuelType,
        String fuelLabel,
        double efficiency,
        String efficiencyUnit,
        double pricePerUnit,
        String priceUnit,
        double consumption,
        String consumptionUnit,
        double cost,
        String currency) {
}
