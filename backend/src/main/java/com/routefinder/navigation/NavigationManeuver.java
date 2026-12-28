package com.routefinder.navigation;

import com.routefinder.geo.LatLng;

import java.util.List;

/**
 * One maneuver, normalised from Valhalla's own maneuver list.
 *
 * <p>Shape indices point into the decoded route line of the same leg, so the
 * screen can tell exactly which stretch of road a maneuver covers. Optional
 * fields stay null when Valhalla did not send them; nothing is invented.
 */
public record NavigationManeuver(
        int index,
        int legIndex,
        int type,
        String typeName,
        String icon,
        String instruction,
        String verbalPre,
        String verbalSuccinct,
        String verbalPost,
        List<String> streetNames,
        double distanceMeters,
        double durationSeconds,
        int beginShapeIndex,
        int endShapeIndex,
        Integer roundaboutExit,
        LatLng location) {
}
