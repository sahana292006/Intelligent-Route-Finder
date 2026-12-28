package com.routefinder.geo;

/**
 * One turn-by-turn step from the routing engine (OSRM).
 *
 * <p>Every value comes straight from OSRM's own step list: the maneuver at the
 * start of the step, the road name, and how far the step runs. Nothing here is
 * guessed, so the phone can give directions that match the real road line.
 */
public record RouteStep(
        String type,
        String modifier,
        String name,
        String ref,
        Integer exit,
        double distanceMeters,
        double durationSeconds,
        LatLng location) {
}
