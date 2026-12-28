package com.routefinder.navigation;

import com.routefinder.geo.LatLng;

import java.util.List;

/**
 * A navigation route request: where the driver is now, then every stop that is
 * still open, in the order the optimizer already produced.
 *
 * <p>The order is never changed here. Valhalla visits locations in the order it
 * receives them, so the optimized delivery order is preserved exactly.
 */
public record NavigationRequest(LatLng start, List<NavigationStop> stops, String mode) {
}
