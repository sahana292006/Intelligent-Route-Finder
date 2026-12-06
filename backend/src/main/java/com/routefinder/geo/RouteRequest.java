package com.routefinder.geo;

import java.util.List;

/** Ordered stops: index 0 is the starting location, the rest follow in visit order. */
public record RouteRequest(List<LatLng> stops) {
}
