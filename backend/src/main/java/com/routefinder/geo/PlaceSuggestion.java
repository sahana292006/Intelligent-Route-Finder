package com.routefinder.geo;

/**
 * One row in the location search list.
 *
 * <p>Places found by the geocoder carry their coordinates and
 * {@code needsResolve = false}. A name offered from the local OpenStreetMap index
 * has no coordinates yet ({@code lat}/{@code lon} are null) and
 * {@code needsResolve = true}: the browser must ask the geocoder for that name
 * before it can be used, so every coordinate in the app comes from the geocoder.
 */
public record PlaceSuggestion(
        String name,
        String label,
        Double lat,
        Double lon,
        boolean inArea,
        boolean needsResolve) {

    public static PlaceSuggestion of(PlaceResult place) {
        return new PlaceSuggestion(place.name(), place.label(), place.lat(), place.lon(), place.inArea(), false);
    }

    public static PlaceSuggestion unresolved(String name, String label) {
        return new PlaceSuggestion(name, label, null, null, true, true);
    }
}
