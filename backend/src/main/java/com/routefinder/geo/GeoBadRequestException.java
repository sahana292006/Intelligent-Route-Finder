package com.routefinder.geo;

/** The map request itself is malformed (blank search, out-of-range coordinates). */
public class GeoBadRequestException extends RuntimeException {

    public GeoBadRequestException(String message) {
        super(message);
    }
}
