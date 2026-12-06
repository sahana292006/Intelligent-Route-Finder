package com.routefinder.geo;

/** The upstream geocoding or routing service could not answer the request. */
public class GeoServiceException extends RuntimeException {

    public GeoServiceException(String message) {
        super(message);
    }
}
