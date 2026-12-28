package com.routefinder.geo;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.StringJoiner;

/**
 * Road routing with OSRM over a free OpenStreetMap profile server.
 * Distance, duration and geometry are taken verbatim from the engine's response —
 * nothing is estimated locally, and no live traffic is included.
 *
 * <p>Walking uses the foot profile. Two-, three- and four-wheelers use the car
 * profile, because no free public server separates those vehicle classes. A mode
 * is never silently routed on a different profile: if its profile fails, the
 * request fails with an explanation.
 */
@Service
public class RoutingService {

    private static final Logger log = LoggerFactory.getLogger(RoutingService.class);
    private static final int MAX_STOPS = 25;

    private final OsmClient osmClient;
    private final GeoProperties properties;
    private final ProfileHealth profileHealth;

    public RoutingService(OsmClient osmClient, GeoProperties properties, ProfileHealth profileHealth) {
        this.osmClient = osmClient;
        this.properties = properties;
        this.profileHealth = profileHealth;
    }

    public RouteResponse route(List<LatLng> stops, TravelMode mode) {
        TravelMode travelMode = mode == null ? TravelMode.defaultMode() : mode;
        if (stops == null || stops.size() < 2) {
            throw new GeoBadRequestException("A route needs a starting location and at least one destination.");
        }
        if (stops.size() > MAX_STOPS) {
            throw new GeoBadRequestException("That is more than " + MAX_STOPS + " stops. Please shorten the journey.");
        }
        for (LatLng stop : stops) {
            if (stop == null || !validLat(stop.lat()) || !validLon(stop.lon())) {
                throw new GeoBadRequestException("One of the locations has invalid coordinates.");
            }
        }

        // A profile that failed minutes ago is reported straight away instead of
        // making the user wait for the same failure again.
        String knownProblem = profileHealth.reason(travelMode);
        if (knownProblem != null) {
            throw new GeoServiceException(knownProblem);
        }

        StringJoiner coordinates = new StringJoiner(";");
        for (LatLng stop : stops) {
            coordinates.add(stop.lon() + "," + stop.lat());
        }

        String url = properties.routingUrlFor(travelMode)
                + "/route/v1/driving/" + coordinates
                + "?overview=full&geometries=geojson&steps=true&alternatives=false";

        try {
            JsonNode root = osmClient.getJsonIncludingErrorBody(url, "routing");
            String code = root.path("code").asText("");
            JsonNode routes = root.path("routes");

            if (!"Ok".equals(code) || !routes.isArray() || routes.isEmpty()) {
                throw new GeoServiceException(describeFailure(code, travelMode), isProfileCode(code));
            }

            JsonNode route = routes.get(0);
            List<RouteLeg> legs = new ArrayList<>();
            List<RouteStep> steps = new ArrayList<>();
            for (JsonNode leg : route.path("legs")) {
                legs.add(new RouteLeg(leg.path("distance").asDouble(), leg.path("duration").asDouble()));
                // Turn-by-turn steps for the voice guide and the navigation card.
                for (JsonNode step : leg.path("steps")) {
                    JsonNode maneuver = step.path("maneuver");
                    JsonNode point = maneuver.path("location");
                    LatLng location = point.isArray() && point.size() >= 2
                            ? new LatLng(point.get(1).asDouble(), point.get(0).asDouble())
                            : null;
                    Integer exit = maneuver.has("exit") && maneuver.get("exit").isNumber()
                            ? maneuver.get("exit").asInt()
                            : null;
                    steps.add(new RouteStep(
                            maneuver.path("type").asText(""),
                            maneuver.path("modifier").asText(""),
                            step.path("name").asText(""),
                            step.path("ref").asText(""),
                            exit,
                            step.path("distance").asDouble(),
                            step.path("duration").asDouble(),
                            location));
                }
            }

            List<LatLng> geometry = new ArrayList<>();
            for (JsonNode point : route.path("geometry").path("coordinates")) {
                if (!point.isArray() || point.size() < 2) continue;
                geometry.add(new LatLng(point.get(1).asDouble(), point.get(0).asDouble()));
            }

            if (geometry.isEmpty()) {
                throw new GeoServiceException(
                        "The routing service returned no map line for this journey. Please try again.");
            }

            double distance = route.path("distance").asDouble();
            double duration = route.path("duration").asDouble();
            log.info("Routed {} stop(s) by {}: {} m, {} s",
                    stops.size(), travelMode.key(), Math.round(distance), Math.round(duration));

            profileHealth.markOk(travelMode);

            return new RouteResponse(
                    distance,
                    duration,
                    geometry,
                    legs,
                    steps,
                    attribution(travelMode),
                    travelMode.key(),
                    travelMode.label(),
                    travelMode.profileLabel());
        } catch (GeoServiceException failure) {
            // Only a real profile error takes the mode offline; a busy server does not.
            if (failure.isProfileUnavailable()) {
                profileHealth.markFailed(travelMode, failure.getMessage());
            }
            throw failure;
        }
    }

    /** OSRM says the profile does not exist on this server. */
    private static boolean isProfileCode(String code) {
        return "InvalidUrl".equals(code) || "InvalidService".equals(code)
                || "InvalidProfile".equals(code) || "NotImplemented".equals(code);
    }

    private static String attribution(TravelMode mode) {
        String profile = mode == TravelMode.WALKING ? "foot profile" : "car profile";
        return "Routing by OSRM (" + profile + ") · Map data © OpenStreetMap contributors (ODbL). "
                + "Travel time is a free-flow estimate and does not include live traffic.";
    }

    /** Turns OSRM's own error code into something a user can act on. */
    private static String describeFailure(String code, TravelMode mode) {
        return switch (code) {
            case "NoRoute" -> "No drivable route was found between these locations — they may be on different "
                    + "landmasses or separated by water. Check the places you entered and try again.";
            case "NoSegment" -> "One of these locations is not near a road that can be driven. "
                    + "Try a nearby address or landmark instead.";
            case "InvalidUrl", "InvalidService", "InvalidProfile", "NotImplemented" ->
                    mode.label() + " routes are not available from the configured routing server right now. "
                            + "Choose another travel mode.";
            case "InvalidQuery", "InvalidValue" -> "The routing service could not read these coordinates. "
                    + "Please remove the stops and add them again.";
            default -> "We couldn't calculate a road route between these locations. "
                    + "Check the places you entered and try again.";
        };
    }

    private static boolean validLat(double lat) {
        return lat >= -90 && lat <= 90;
    }

    private static boolean validLon(double lon) {
        return lon >= -180 && lon <= 180;
    }
}
