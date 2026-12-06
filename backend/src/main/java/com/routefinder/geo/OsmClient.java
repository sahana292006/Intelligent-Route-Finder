package com.routefinder.geo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

/**
 * Small shared client for the public OpenStreetMap services.
 *
 * <p>Both the Nominatim geocoding policy and the OSRM demo-server policy ask for
 * a valid identifying User-Agent and no more than roughly one request per second
 * per application, so every call goes through {@link #awaitSlot()} which spaces
 * requests at least 1.1 s apart across all users of this server instance.
 * Responses are cached by the callers where that makes sense.
 */
@Component
public class OsmClient {

    private static final long MIN_INTERVAL_MS = 1_100L;

    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final GeoProperties properties;

    private long lastRequestAt = 0L;

    public OsmClient(ObjectMapper objectMapper, GeoProperties properties) {
        this.objectMapper = objectMapper;
        this.properties = properties;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(properties.getTimeoutMs()))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    /** GETs a JSON document, mapping connection and status failures to our own error. */
    public JsonNode getJson(String url, String serviceLabel, Map<String, String> headers) {
        HttpResponse<String> response = send(url, serviceLabel, headers);

        if (response.statusCode() == 429) {
            throw busy(serviceLabel);
        }
        if (response.statusCode() >= 400) {
            throw new GeoServiceException(
                    "The " + serviceLabel + " service refused the request (HTTP " + response.statusCode()
                            + "). Please try again in a moment.");
        }

        return parse(response.body(), serviceLabel);
    }

    /**
     * Like {@link #getJson} but hands back the JSON body for client errors too, so
     * routing can read OSRM's own error code and explain it in plain language.
     */
    public JsonNode getJsonIncludingErrorBody(String url, String serviceLabel) {
        HttpResponse<String> response = send(url, serviceLabel, Map.of());

        if (response.statusCode() == 429) {
            throw busy(serviceLabel);
        }
        if (response.statusCode() >= 500) {
            throw new GeoServiceException(
                    "The " + serviceLabel + " service is unavailable right now. Please try again in a moment.");
        }

        return parse(response.body(), serviceLabel);
    }

    private HttpResponse<String> send(String url, String serviceLabel, Map<String, String> headers) {
        awaitSlot();

        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofMillis(properties.getTimeoutMs()))
                .header("User-Agent", properties.getUserAgent())
                .header("Accept", "application/json")
                .GET();
        headers.forEach(builder::header);

        try {
            return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new GeoServiceException("The " + serviceLabel + " request was interrupted. Please try again.");
        } catch (IOException failure) {
            throw new GeoServiceException(
                    "We couldn't reach the " + serviceLabel + " service. Check the server's internet connection and try again.");
        }
    }

    private JsonNode parse(String body, String serviceLabel) {
        try {
            return objectMapper.readTree(body);
        } catch (IOException malformed) {
            throw new GeoServiceException("The " + serviceLabel + " service returned an unexpected response.");
        }
    }

    private static GeoServiceException busy(String serviceLabel) {
        return new GeoServiceException(
                "The " + serviceLabel + " service is busy right now. Please wait a moment and try again.");
    }

    /** Percent-encodes a query value for use in a URL query string. */
    public static String encode(String value) {
        return java.net.URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    /**
     * Keeps the whole application inside the one-request-per-second courtesy
     * limit shared by the public OSM servers.
     */
    private synchronized void awaitSlot() {
        long waitMs = MIN_INTERVAL_MS - (System.nanoTime() - lastRequestAt) / 1_000_000L;
        if (waitMs > 0) {
            try {
                Thread.sleep(waitMs);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
        }
        lastRequestAt = System.nanoTime();
    }
}
