package com.routefinder.navigation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.routefinder.geo.GeoProperties;
import com.routefinder.geo.GeoServiceException;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * Small client for the Valhalla route service.
 *
 * <p>Only what the navigation screen needs is called: {@code POST /route}. The
 * base URL comes from configuration ({@code VALHALLA_BASE_URL}), never from a
 * hardcoded secret. Requests carry the project's identifying User-Agent and are
 * spaced slightly apart, because the public demo server is a shared community
 * service with fair-use expectations.
 */
@Component
public class ValhallaClient {

    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final NavigationProperties navigation;
    private final GeoProperties geo;

    private long lastRequestAt = 0L;

    public ValhallaClient(
            ObjectMapper objectMapper, NavigationProperties navigation, GeoProperties geo) {
        this.objectMapper = objectMapper;
        this.navigation = navigation;
        this.geo = geo;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(navigation.getTimeoutMs()))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    /** Posts the request body and returns Valhalla's JSON, or a plain-language failure. */
    public JsonNode postRoute(JsonNode body) {
        awaitSlot();

        HttpRequest request = HttpRequest.newBuilder(URI.create(navigation.routeUrl()))
                .timeout(Duration.ofMillis(navigation.getTimeoutMs()))
                .header("Content-Type", "application/json")
                .header("Accept", "application/json")
                .header("User-Agent", geo.getUserAgent())
                .POST(HttpRequest.BodyPublishers.ofString(body.toString()))
                .build();

        HttpResponse<String> response;
        try {
            response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new GeoServiceException("The navigation request was interrupted. Please try again.");
        } catch (IOException failure) {
            throw new GeoServiceException(
                    "The navigation service could not be reached. Check the server's internet "
                            + "connection and try again.");
        }

        JsonNode parsed = parse(response.body());

        if (response.statusCode() == 429) {
            throw new GeoServiceException(
                    "The navigation service is busy right now. Please wait a moment and try again.");
        }
        if (response.statusCode() >= 500) {
            throw new GeoServiceException(
                    "The navigation service is unavailable right now. Please try again in a moment.");
        }
        if (response.statusCode() >= 400) {
            // Valhalla explains the problem in its own error fields.
            String detail = parsed == null ? "" : parsed.path("error").asText("");
            throw new GeoServiceException(describe(detail));
        }
        if (parsed == null) {
            throw new GeoServiceException(
                    "The navigation service returned a response that could not be read.");
        }
        return parsed;
    }

    private JsonNode parse(String body) {
        if (body == null || body.isBlank()) return null;
        try {
            return objectMapper.readTree(body);
        } catch (IOException malformed) {
            return null;
        }
    }

    /** Turns Valhalla's own wording into something a delivery partner can act on. */
    private static String describe(String detail) {
        String text = detail == null ? "" : detail.toLowerCase(java.util.Locale.ROOT);
        if (text.contains("path") || text.contains("route")) {
            return "No drivable route was found between your location and the remaining stops. "
                    + "Check the stops and try again.";
        }
        if (text.contains("location") || text.contains("lat") || text.contains("lon")) {
            return "One of the locations could not be used by the navigation service. "
                    + "Please check the stops and try again.";
        }
        return "The navigation service could not calculate this route. Please try again.";
    }

    /** Keeps consecutive calls slightly apart, as the public demo server asks. */
    private synchronized void awaitSlot() {
        long gap = Math.max(0L, navigation.getMinIntervalMs());
        long waitMs = gap - (System.nanoTime() - lastRequestAt) / 1_000_000L;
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
