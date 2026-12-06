package com.routefinder.geo;

/** Distance and duration of the drive between two consecutive stops. */
public record RouteLeg(double distanceMeters, double durationSeconds) {
}
