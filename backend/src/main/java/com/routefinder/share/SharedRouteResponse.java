package com.routefinder.share;

/** A share token plus the sanitised route behind it. */
public record SharedRouteResponse(String token, String path, SharedRouteView route) {
}
