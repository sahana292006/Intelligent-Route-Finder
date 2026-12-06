package com.routefinder.geo;

/**
 * A place was found, but outside the single area this version supports.
 * Reported separately from "not found" so the planner can explain why.
 */
public class GeoOutOfAreaException extends RuntimeException {

    public GeoOutOfAreaException(String message) {
        super(message);
    }
}
