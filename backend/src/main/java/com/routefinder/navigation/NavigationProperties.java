package com.routefinder.navigation;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Settings for the Valhalla navigation engine.
 *
 * <p>The default points at the public Valhalla demo server. That server is a
 * shared community service: it is fine for development and a college demo, but
 * it must not be used as an unlimited production API. Set
 * {@code VALHALLA_BASE_URL} to a self-hosted Valhalla for real use.
 */
@Component
@ConfigurationProperties(prefix = "app.navigation")
public class NavigationProperties {

    private String baseUrl = "https://valhalla1.openstreetmap.de";

    private int timeoutMs = 9000;

    /** English instructions. Valhalla falls back to en-US when en-IN is missing. */
    private String language = "en-IN";

    /** Kilometres, as the documentation asks for. The API converts to metres. */
    private String units = "kilometers";

    /**
     * Minimum gap between two Valhalla calls, in milliseconds. Rerouting is rare,
     * so a small gap is enough to stay polite to the demo server.
     */
    private long minIntervalMs = 400;

    public String getBaseUrl() {
        return baseUrl;
    }

    public void setBaseUrl(String baseUrl) {
        this.baseUrl = baseUrl;
    }

    public int getTimeoutMs() {
        return timeoutMs;
    }

    public void setTimeoutMs(int timeoutMs) {
        this.timeoutMs = timeoutMs;
    }

    public String getLanguage() {
        return language;
    }

    public void setLanguage(String language) {
        this.language = language;
    }

    public String getUnits() {
        return units;
    }

    public void setUnits(String units) {
        this.units = units;
    }

    public long getMinIntervalMs() {
        return minIntervalMs;
    }

    public void setMinIntervalMs(long minIntervalMs) {
        this.minIntervalMs = minIntervalMs;
    }

    /** The route endpoint, without a trailing slash in the configured URL. */
    public String routeUrl() {
        String base = baseUrl == null ? "" : baseUrl.trim();
        while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
        return base + "/route";
    }
}
