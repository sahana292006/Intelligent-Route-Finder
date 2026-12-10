package com.routefinder.geo;

/** The upstream geocoding or routing service could not answer the request. */
public class GeoServiceException extends RuntimeException {

    private final boolean profileUnavailable;

    public GeoServiceException(String message) {
        this(message, false);
    }

    public GeoServiceException(String message, boolean profileUnavailable) {
        super(message);
        this.profileUnavailable = profileUnavailable;
    }

    /**
     * True only when the routing server says the profile itself does not exist.
     * A busy server or a lost connection is temporary and must not take a mode
     * offline for minutes.
     */
    public boolean isProfileUnavailable() {
        return profileUnavailable;
    }
}
