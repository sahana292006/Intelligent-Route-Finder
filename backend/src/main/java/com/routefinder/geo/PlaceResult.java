package com.routefinder.geo;

/**
 * One place resolved from a free-text search (or reverse lookup).
 *
 * <p>{@code inArea} is true when the place sits inside the planner's Davanagere
 * service area. Searches prefer those results, but a valid place outside the
 * city is still returned (flagged) so the person can choose it knowingly rather
 * than having the lookup quietly fail or snap to something else.
 */
public record PlaceResult(String name, String label, double lat, double lon, boolean inArea) {
}
