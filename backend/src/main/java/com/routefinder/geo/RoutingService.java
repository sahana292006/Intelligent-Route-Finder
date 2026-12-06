package com.routefinder.geo;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.StringJoiner;

/**
 * Road routing with OSRM (OpenStreetMap routing machine) over the public demo
 * server. Distance, duration and geometry are taken verbatim from the engine's
 * response — nothing is estimated locally, and no live traffic is included.
 */
@Service
public class RoutingService {

    private static final Logger log = LoggerFactory.getLogger(RoutingService.class);
    private static final int MAX_STOPS = 25;
    private static final String ATTRIBUTION =
            "Routing by OSRM · Map data © OpenStreetMap contributors (ODbL). "
                    + "Travel time is a free-flow estimate and does not include live traffic.";

    private final OsmClient osmClient;
    private final GeoProperties properties;

    public RoutingService(OsmClient osmClient, GeoProperties properties) {
        this.osmClient = osmClient;
        this.properties = properties;
    }

    public RouteResponse route(List<LatLng> stops) {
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

        StringJoiner coordinates = new StringJoiner(";");
        for (LatLng stop : stops) {
            coordinates.add(stop.lon() + "," + stop.lat());
        }

        String url = properties.getRoutingUrl()
                + "/route/v1/driving/" + coordinates
                + "?overview=full&geometries=geojson&steps=false&alternatives=false";

        JsonNode root = osmClient.getJsonIncludingErrorBody(url, "routing");
        String code = root.path("code").asText("");
        JsonNode routes = root.path("routes");

        if (!"Ok".equals(code) || !routes.isArray() || routes.isEmpty()) {
            throw new GeoServiceException(describeFailure(code));
        }

        JsonNode route = routes.get(0);
        List<RouteLeg> legs = new ArrayList<>();
        for (JsonNode leg : route.path("legs")) {
            legs.add(new RouteLeg(leg.path("distance").asDouble(), leg.path("duration").asDouble()));
        }

        List<LatLng> geometry = new ArrayList<>();
        for (JsonNode point : route.path("geometry").path("coordinates")) {
            if (!point.isArray() || point.size() < 2) continue;
            geometry.add(new LatLng(point.get(1).asDouble(), point.get(0).asDouble()));
        }

        if (geometry.isEmpty()) {
            throw new GeoServiceException("The routing service returned no map line for this journey. Please try again.");
        }

        double distance = route.path("distance").asDouble();
        double duration = route.path("duration").asDouble();
        log.info("Routed {} stop(s): {} m, {} s", stops.size(), Math.round(distance), Math.round(duration));

        return new RouteResponse(distance, duration, geometry, legs, ATTRIBUTION);
    }

    /** Turns OSRM's own error code into something a user can act on. */
    private static String describeFailure(String code) {
        return switch (code) {
            case "NoRoute" -> "No drivable route was found between these locations — they may be on different "
                    + "landmasses or separated by water. Check the places you entered and try again.";
            case "NoSegment" -> "One of these locations is not near a road that can be driven. "
                    + "Try a nearby address or landmark instead.";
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
