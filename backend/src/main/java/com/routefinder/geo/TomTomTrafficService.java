package com.routefinder.geo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Optional live traffic from TomTom's free Flow Segment Data API.
 *
 * <p>No key means no live traffic: the service makes no request and the screen
 * shows simulation only. The free TomTom tier needs no credit card and stops at
 * its monthly limit. To protect that limit, at most {@code maxSamples} points
 * are requested per route and answers are cached for a short time.
 *
 * <p>TomTom road segments and OSRM roads do not share IDs, so samples are
 * matched to the route by location. That is an approximation and is labelled
 * LIVE DATA in the browser only after a real answer arrives.
 */
@Service
public class TomTomTrafficService {

    private static final Logger log = LoggerFactory.getLogger(TomTomTrafficService.class);

    private final TrafficProperties properties;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final Map<String, CacheEntry> cache = new ConcurrentHashMap<>();

    private record CacheEntry(LiveTrafficResponse.Sample sample, long expiresAtMillis) {
    }

    private static final class FetchFailure extends Exception {
        final boolean fatal;

        FetchFailure(String message, boolean fatal) {
            super(message);
            this.fatal = fatal;
        }
    }

    public TomTomTrafficService(TrafficProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.max(1000, properties.getTimeoutMs())))
                .build();
    }

    public boolean configured() {
        return properties.getTomtomApiKey() != null
                && !properties.getTomtomApiKey().trim().isEmpty();
    }

    /** Checks live flow at a few sample points along the route. Never throws. */
    public LiveTrafficResponse check(List<LatLng> geometry) {
        if (!configured()) {
            return new LiveTrafficResponse(
                    false, false, "TomTom", "", "unavailable", notConfiguredMessage(),
                    1.0, 0, 0, false, List.of(), "",
                    "No live traffic is used.",
                    "Simulation is available now. To use live traffic, add a free TomTom API key "
                            + "as TOMTOM_API_KEY in the backend environment and restart the backend.");
        }
        if (geometry == null || geometry.size() < 2) {
            return new LiveTrafficResponse(
                    true, false, "TomTom", "", "unavailable",
                    "There is no route line to check live traffic on.",
                    1.0, 0, 0, false, List.of(), "", "No live traffic is used.", "");
        }

        int maxSamples = Math.max(1, Math.min(12, properties.getMaxSamples()));
        List<LatLng> points = samplePoints(geometry, maxSamples);
        List<LiveTrafficResponse.Sample> samples = new ArrayList<>();
        String lastProblem = "";

        for (LatLng point : points) {
            try {
                samples.add(sampleAt(point));
            } catch (FetchFailure failure) {
                if (failure.fatal) {
                    return new LiveTrafficResponse(
                            true, false, "TomTom", "", "unavailable", failure.getMessage(),
                            1.0, 0, 0, false, List.of(), "",
                            "No live traffic is used.", "The live request was stopped to protect the free limit.");
                }
                lastProblem = failure.getMessage();
            }
        }

        if (samples.isEmpty()) {
            return new LiveTrafficResponse(
                    true, false, "TomTom", "", "unavailable",
                    lastProblem.isEmpty()
                            ? "TomTom live traffic did not answer for this route. Try again in a moment."
                            : lastProblem,
                    1.0, 0, 0, false, List.of(), "",
                    "No live traffic is used.", "");
        }

        double ratioSum = 0;
        int slow = 0;
        boolean closure = false;
        boolean heavy = false;
        boolean moderate = false;
        for (LiveTrafficResponse.Sample sample : samples) {
            ratioSum += sample.ratio();
            // Slower than free flow: TomTom relative speed below 90%.
            if (sample.ratio() >= 1.11) slow += 1;
            if (sample.roadClosure()) closure = true;
            if ("heavy".equals(sample.status())) heavy = true;
            if ("moderate".equals(sample.status())) moderate = true;
        }
        double averageRatio = round(ratioSum / samples.size(), 2);
        // The worst checked point decides, so a delivery user is never told
        // "light" while one stretch on the route is jammed.
        String status = closure || heavy ? "heavy" : moderate ? "moderate" : "light";
        String message = "Live traffic connected (TomTom). Sampled " + samples.size()
                + " point" + (samples.size() == 1 ? "" : "s") + " along this route.";
        if (closure) message += " A road closure was reported near at least one sampled point.";
        else if (slow > 0) message += " " + slow + " sampled point" + (slow == 1 ? " is" : "s are")
                + " slower than normal.";

        return new LiveTrafficResponse(
                true, true, "TomTom", "LIVE DATA", status, message,
                averageRatio, samples.size(), slow, closure, List.copyOf(samples),
                Instant.now().toString(),
                "Live traffic © TomTom. Sampled by location along the OSRM road route; "
                        + "TomTom segments are not an exact match to OSRM roads.",
                "Each check uses at most " + maxSamples + " free TomTom flow requests; "
                        + "answers for the same point are reused for " + properties.getCacheSeconds() + " seconds.");
    }

    /**
     * Turns live samples into local zones for route recalculation. Zones stay
     * small and do not overlap, so a delayed sample is not counted twice.
     */
    public List<RoadCondition.Zone> zonesFor(LiveTrafficResponse live, List<LatLng> geometry) {
        if (live == null || !live.connected() || live.samples().isEmpty()) return List.of();
        double total = GeoMath.polylineLength(geometry);
        int count = Math.max(1, live.samples().size());
        double spacing = total > 0 ? total / count : 200;
        double radius = Math.max(35, Math.min(250, spacing * 0.35));
        List<RoadCondition.Zone> zones = new ArrayList<>();
        for (LiveTrafficResponse.Sample sample : live.samples()) {
            LatLng center = new LatLng(sample.lat(), sample.lon());
            if (sample.roadClosure()) {
                zones.add(new RoadCondition.Zone(center, Math.max(radius, 60), 1.0, true,
                        "Live: road closure reported by TomTom"));
            } else if (sample.ratio() >= 1.12) {
                double factor = Math.max(1.15, Math.min(8.0, sample.ratio()));
                zones.add(new RoadCondition.Zone(center, radius, factor, false,
                        "Live traffic: " + Math.round((sample.ratio() - 1) * 100) + "% slower than free flow"));
            }
        }
        return zones;
    }

    public static String notConfiguredMessage() {
        return "Live traffic is not connected. No TomTom key is set on the server. "
                + "Simulation is available now.";
    }

    /* ---------------- internals ---------------- */

    private List<LatLng> samplePoints(List<LatLng> geometry, int count) {
        double total = GeoMath.polylineLength(geometry);
        List<LatLng> points = new ArrayList<>();
        if (!(total > 0)) {
            points.add(geometry.get(0));
            return points;
        }
        int buckets = Math.max(1, count);
        for (int i = 0; i < buckets; i += 1) {
            double along = total * ((i + 0.5) / buckets);
            GeoMath.Along point = GeoMath.pointAlongPolyline(geometry, along);
            if (point != null) points.add(point.point());
        }
        return points;
    }

    private LiveTrafficResponse.Sample sampleAt(LatLng point) throws FetchFailure {
        String cacheKey = String.format(Locale.ROOT, "%.4f,%.4f", point.lat(), point.lon());
        long now = System.currentTimeMillis();
        CacheEntry cached = cache.get(cacheKey);
        if (cached != null && cached.expiresAtMillis() > now) {
            return cached.sample();
        }

        String key = properties.getTomtomApiKey().trim();
        String url = properties.getTomtomFlowUrl()
                + "?key=" + URLEncoder.encode(key, StandardCharsets.UTF_8)
                + "&point=" + String.format(Locale.ROOT, "%.5f,%.5f", point.lat(), point.lon())
                + "&unit=KMPH";

        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofMillis(Math.max(1000, properties.getTimeoutMs())))
                .header("Accept", "application/json")
                .GET()
                .build();

        HttpResponse<String> response;
        try {
            response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new FetchFailure("The TomTom live traffic request was interrupted.", false);
        } catch (IOException failure) {
            throw new FetchFailure("Could not reach TomTom live traffic. Check the server's internet connection.", false);
        }

        int status = response.statusCode();
        if (status == 401 || status == 403) {
            throw new FetchFailure(
                    "TomTom rejected the API key. Check the TOMTOM_API_KEY value on the server.", true);
        }
        if (status == 429) {
            throw new FetchFailure(
                    "TomTom's free traffic limit is reached or requests arrived too fast. Try again later.", true);
        }
        if (status >= 400) {
            throw new FetchFailure("TomTom live traffic refused the request (HTTP " + status + ").", false);
        }

        JsonNode root;
        try {
            root = objectMapper.readTree(response.body());
        } catch (IOException malformed) {
            throw new FetchFailure("TomTom live traffic returned an unexpected response.", false);
        }
        JsonNode flow = root.path("flowSegmentData");
        if (flow.isMissingNode() || flow.isNull()) {
            throw new FetchFailure("TomTom live traffic returned no flow data for this point.", false);
        }

        double currentSpeed = flow.path("currentSpeed").asDouble(0);
        double freeFlowSpeed = flow.path("freeFlowSpeed").asDouble(0);
        double currentTravel = flow.path("currentTravelTime").asDouble(0);
        double freeFlowTravel = flow.path("freeFlowTravelTime").asDouble(0);
        double confidence = flow.path("confidence").asDouble(0);
        boolean roadClosure = flow.path("roadClosure").asBoolean(false);

        double ratio = 1.0;
        if (freeFlowTravel > 0 && currentTravel > 0) {
            ratio = currentTravel / freeFlowTravel;
        } else if (currentSpeed > 0 && freeFlowSpeed > 0) {
            ratio = freeFlowSpeed / currentSpeed;
        }
        ratio = Math.max(0.3, Math.min(10.0, ratio));

        LiveTrafficResponse.Sample sample = new LiveTrafficResponse.Sample(
                round(point.lat(), 6),
                round(point.lon(), 6),
                round(currentSpeed, 1),
                round(freeFlowSpeed, 1),
                round(currentTravel, 0),
                round(freeFlowTravel, 0),
                round(ratio, 2),
                roadClosure,
                round(confidence, 2),
                roadClosure ? "heavy" : statusForRatio(ratio));

        long ttl = Math.max(0, properties.getCacheSeconds()) * 1000L;
        cache.put(cacheKey, new CacheEntry(sample, now + ttl));
        if (cache.size() > 500) cache.clear();
        log.info("TomTom flow sample at {},{}: {} km/h vs {} km/h free flow (ratio {}, closure {})",
                sample.lat(), sample.lon(), sample.currentSpeedKmph(), sample.freeFlowSpeedKmph(),
                sample.ratio(), sample.roadClosure());
        return sample;
    }

    /**
     * Simple condition from TomTom's documented relative speed bands:
     * ratio 1.0-1.11 is free flow (90-100%), 1.11-1.6 is a moderate
     * reduction (62.5-90%), above 1.6 is slow traffic (below 62.5%).
     */
    static String statusForRatio(double ratio) {
        if (ratio > 1.6) return "heavy";
        if (ratio > 1.11) return "moderate";
        return "light";
    }

    private static double round(double value, int places) {
        double factor = Math.pow(10, places);
        return Math.round(value * factor) / factor;
    }
}
