package com.routefinder.geo;

/** One place resolved from a free-text search (or reverse lookup). */
public record PlaceResult(String name, String label, double lat, double lon) {
}
