package com.routefinder.geo;

import java.util.List;

/** Ordered stops plus the travel mode: index 0 is the start, the rest follow. */
public record RouteRequest(List<LatLng> stops, String mode) {
}
