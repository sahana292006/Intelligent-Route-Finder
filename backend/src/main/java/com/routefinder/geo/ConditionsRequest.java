package com.routefinder.geo;

import java.util.List;

/**
 * Recalculates the route with a simulated or live road condition.
 *
 * <p>{@code start} is the original starting point, or the delivery person's
 * current position when {@code journeyActive} is true. In that case
 * {@code stops} contains only the remaining (open) stops; completed stops are
 * kept out on purpose so they can never come back into the route.
 *
 * <p>{@code optimize} runs the existing stop-order optimizer on a matrix that
 * includes the condition. The final route and figures are then measured on the
 * real OSRM road network under the condition.
 */
public record ConditionsRequest(
        LatLng start,
        List<OptimizeRequest.Stop> stops,
        String mode,
        String fuelType,
        Double efficiency,
        Double pricePerUnit,
        String currency,
        ConditionSpec condition,
        Boolean optimize,
        Boolean journeyActive,
        Integer completedCount) {
}
