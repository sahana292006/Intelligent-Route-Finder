package com.routefinder.geo;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Endpoints and policy settings for the public OpenStreetMap services.
 * Override in application.yml or with environment variables; the defaults
 * point at the free community servers, which are demo-grade only.
 */
@Component
@ConfigurationProperties(prefix = "app.geo")
public class GeoProperties {

    /** Identifies this application to Nominatim/OSRM, as both policies require. */
    private String userAgent = "IntelligentRouteFinder/1.0 (college project)";

    private String geocodeUrl = "https://nominatim.openstreetmap.org";

    /** Car profile: used by two-, three- and four-wheelers. */
    private String routingUrl = "https://routing.openstreetmap.de/routed-car";

    /**
     * Foot profile. The demo server at router.project-osrm.org ignores the profile
     * name and always routes on the car network, so walking needs a server that
     * really publishes a foot profile (FOSSGIS routing.openstreetmap.de).
     */
    private String footRoutingUrl = "https://routing.openstreetmap.de/routed-foot";

    private int timeoutMs = 8000;

    /**
     * The single service area this version of the planner supports. Searches are
     * bounded to {@link #areaViewbox} and results outside it are rejected, so a
     * Davanagere lookup can never silently resolve to a same-named street
     * somewhere else in India.
     */
    private String areaName = "Davanagere, Karnataka";

    /** Nominatim viewbox: lng,lat of the top-left corner then lng,lat of the bottom-right. */
    private String areaViewbox = "75.7800,14.5800,76.1200,14.3000";

    public String getAreaName() {
        return areaName;
    }

    public void setAreaName(String areaName) {
        this.areaName = areaName;
    }

    public String getAreaViewbox() {
        return areaViewbox;
    }

    public void setAreaViewbox(String areaViewbox) {
        this.areaViewbox = areaViewbox;
    }

    /** The viewbox as [south, north, west, east] degrees, for coordinate checks. */
    public double[] getAreaBounds() {
        double[] bounds = { 14.30, 14.58, 75.78, 76.12 };
        String[] parts = areaViewbox.split(",");
        if (parts.length == 4) {
            try {
                double west = Double.parseDouble(parts[0].trim());
                double north = Double.parseDouble(parts[1].trim());
                double east = Double.parseDouble(parts[2].trim());
                double south = Double.parseDouble(parts[3].trim());
                bounds[0] = Math.min(south, north);
                bounds[1] = Math.max(south, north);
                bounds[2] = Math.min(west, east);
                bounds[3] = Math.max(west, east);
            } catch (NumberFormatException ignored) {
                // Keep the Davanagere defaults if the property is malformed.
            }
        }
        return bounds;
    }

    public String getUserAgent() {
        return userAgent;
    }

    public void setUserAgent(String userAgent) {
        this.userAgent = userAgent;
    }

    public String getGeocodeUrl() {
        return geocodeUrl;
    }

    public void setGeocodeUrl(String geocodeUrl) {
        this.geocodeUrl = geocodeUrl;
    }

    public String getRoutingUrl() {
        return routingUrl;
    }

    public void setRoutingUrl(String routingUrl) {
        this.routingUrl = routingUrl;
    }

    public String getFootRoutingUrl() {
        return footRoutingUrl;
    }

    public void setFootRoutingUrl(String footRoutingUrl) {
        this.footRoutingUrl = footRoutingUrl;
    }

    /**
     * The routing base URL for a mode. `/route/v1/...` and `/table/v1/...` are added
     * by the callers, so one setting covers both services.
     */
    public String routingUrlFor(TravelMode mode) {
        return mode == TravelMode.WALKING ? footRoutingUrl : routingUrl;
    }

    public int getTimeoutMs() {
        return timeoutMs;
    }

    public void setTimeoutMs(int timeoutMs) {
        this.timeoutMs = timeoutMs;
    }
}
