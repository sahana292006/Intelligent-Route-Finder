package com.routefinder.geo;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Optional TomTom live traffic settings. The free tier does not need a credit
 * card, but it stops at its monthly request limit. No request is made when the
 * key is empty, and the key is never sent to the browser.
 */
@Component
@ConfigurationProperties(prefix = "app.traffic")
public class TrafficProperties {

    /** Free TomTom API key. Leave empty to use simulation only. */
    private String tomtomApiKey = "";

    private String tomtomFlowUrl = "https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json";

    private int timeoutMs = 6000;

    /** Flow data for the same rounded point is reused for this many seconds. */
    private int cacheSeconds = 120;

    /** Maximum flow requests for one route check, to protect the free quota. */
    private int maxSamples = 6;

    public String getTomtomApiKey() {
        return tomtomApiKey;
    }

    public void setTomtomApiKey(String tomtomApiKey) {
        this.tomtomApiKey = tomtomApiKey;
    }

    public String getTomtomFlowUrl() {
        return tomtomFlowUrl;
    }

    public void setTomtomFlowUrl(String tomtomFlowUrl) {
        this.tomtomFlowUrl = tomtomFlowUrl;
    }

    public int getTimeoutMs() {
        return timeoutMs;
    }

    public void setTimeoutMs(int timeoutMs) {
        this.timeoutMs = timeoutMs;
    }

    public int getCacheSeconds() {
        return cacheSeconds;
    }

    public void setCacheSeconds(int cacheSeconds) {
        this.cacheSeconds = cacheSeconds;
    }

    public int getMaxSamples() {
        return maxSamples;
    }

    public void setMaxSamples(int maxSamples) {
        this.maxSamples = maxSamples;
    }
}
