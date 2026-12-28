package com.routefinder.navigation;

import com.routefinder.geo.LatLng;

/**
 * One ordered destination for the navigation route.
 *
 * <p>{@code id} is the delivery stop key the screen already uses, so the answer
 * can be matched back to the stop list. It is optional.
 */
public record NavigationStop(String id, String name, double lat, double lon) {

    public LatLng point() {
        return new LatLng(lat, lon);
    }
}
