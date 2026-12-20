package com.routefinder.geo;

import java.util.List;

/** The route line to sample for optional TomTom live traffic. */
public record LiveTrafficRequest(List<LatLng> geometry) {
}
