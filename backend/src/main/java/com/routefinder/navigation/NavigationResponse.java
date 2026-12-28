package com.routefinder.navigation;

import com.routefinder.geo.LatLng;

import java.util.List;

/**
 * A navigation route ready for the phone: the road line, the maneuvers and the
 * stop ids in the order Valhalla drove them.
 *
 * <p>Distance and duration come from Valhalla's own summary. They are not
 * recalculated on this server.
 */
public record NavigationResponse(
        double distanceMeters,
        double durationSeconds,
        List<LatLng> geometry,
        List<NavigationManeuver> maneuvers,
        List<String> stopIds,
        String engine,
        String mode,
        String modeLabel,
        String attribution) {
}
