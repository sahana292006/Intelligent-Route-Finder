package com.routefinder.geo;

/** The service answered, but no place matched the request. */
public class GeoNotFoundException extends RuntimeException {

    public GeoNotFoundException(String message) {
        super(message);
    }
}
