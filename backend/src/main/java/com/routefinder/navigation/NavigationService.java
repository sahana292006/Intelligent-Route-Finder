package com.routefinder.navigation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.routefinder.geo.GeoBadRequestException;
import com.routefinder.geo.GeoServiceException;
import com.routefinder.geo.LatLng;
import com.routefinder.geo.TravelMode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Builds a live navigation route with Valhalla.
 *
 * <p>Valhalla drives through the locations in the order it receives them. The
 * delivery order therefore comes from the existing optimizer and is passed
 * through unchanged: nothing is re-optimized here.
 *
 * <p>Instructions are English ({@code en-IN}) and units are kilometres, as the
 * Valhalla route API documents. Distances are converted to metres for the screen.
 * The engine's written and spoken instructions are returned as they are; this
 * server never writes its own directions.
 */
@Service
public class NavigationService {

    private static final Logger log = LoggerFactory.getLogger(NavigationService.class);
    private static final int MAX_STOPS = 24;

    /** Valhalla maneuver type numbers, from the route API reference. */
    private static final Map<Integer, String> TYPE_NAMES = Map.ofEntries(
            Map.entry(0, "none"),
            Map.entry(1, "start"),
            Map.entry(2, "start-right"),
            Map.entry(3, "start-left"),
            Map.entry(4, "destination"),
            Map.entry(5, "destination-right"),
            Map.entry(6, "destination-left"),
            Map.entry(7, "becomes"),
            Map.entry(8, "continue"),
            Map.entry(9, "slight-right"),
            Map.entry(10, "right"),
            Map.entry(11, "sharp-right"),
            Map.entry(12, "uturn-right"),
            Map.entry(13, "uturn-left"),
            Map.entry(14, "sharp-left"),
            Map.entry(15, "left"),
            Map.entry(16, "slight-left"),
            Map.entry(17, "ramp-straight"),
            Map.entry(18, "ramp-right"),
            Map.entry(19, "ramp-left"),
            Map.entry(20, "exit-right"),
            Map.entry(21, "exit-left"),
            Map.entry(22, "stay-straight"),
            Map.entry(23, "stay-right"),
            Map.entry(24, "stay-left"),
            Map.entry(25, "merge"),
            Map.entry(26, "roundabout-enter"),
            Map.entry(27, "roundabout-exit"),
            Map.entry(28, "ferry-enter"),
            Map.entry(29, "ferry-exit"),
            Map.entry(37, "merge-right"),
            Map.entry(38, "merge-left"));

    /** Icon kind the navigation banner uses for each type name. */
    private static final Map<String, String> ICONS = Map.ofEntries(
            Map.entry("start", "straight"),
            Map.entry("start-right", "right"),
            Map.entry("start-left", "left"),
            Map.entry("destination", "arrive"),
            Map.entry("destination-right", "arrive"),
            Map.entry("destination-left", "arrive"),
            Map.entry("becomes", "straight"),
            Map.entry("continue", "straight"),
            Map.entry("slight-right", "slight-right"),
            Map.entry("right", "right"),
            Map.entry("sharp-right", "right"),
            Map.entry("uturn-right", "uturn"),
            Map.entry("uturn-left", "uturn"),
            Map.entry("sharp-left", "left"),
            Map.entry("left", "left"),
            Map.entry("slight-left", "slight-left"),
            Map.entry("ramp-straight", "straight"),
            Map.entry("ramp-right", "right"),
            Map.entry("ramp-left", "left"),
            Map.entry("exit-right", "right"),
            Map.entry("exit-left", "left"),
            Map.entry("stay-straight", "straight"),
            Map.entry("stay-right", "slight-right"),
            Map.entry("stay-left", "slight-left"),
            Map.entry("merge", "straight"),
            Map.entry("merge-right", "slight-right"),
            Map.entry("merge-left", "slight-left"),
            Map.entry("roundabout-enter", "roundabout"),
            Map.entry("roundabout-exit", "roundabout"),
            Map.entry("ferry-enter", "straight"),
            Map.entry("ferry-exit", "straight"));

    private final ValhallaClient client;
    private final NavigationProperties navigation;
    private final ObjectMapper objectMapper;

    public NavigationService(
            ValhallaClient client, NavigationProperties navigation, ObjectMapper objectMapper) {
        this.client = client;
        this.navigation = navigation;
        this.objectMapper = objectMapper;
    }

    public NavigationResponse route(NavigationRequest request) {
        if (request == null || request.start() == null) {
            throw new GeoBadRequestException(
                    "Your current location is needed before navigation can start.");
        }
        List<NavigationStop> stops = request.stops() == null ? List.of() : request.stops();
        if (stops.isEmpty()) {
            throw new GeoBadRequestException("Navigation needs at least one destination.");
        }
        if (stops.size() > MAX_STOPS) {
            throw new GeoBadRequestException(
                    "Navigation supports up to " + MAX_STOPS + " remaining destinations.");
        }
        requireCoordinates(request.start());
        for (NavigationStop stop : stops) {
            if (stop == null) {
                throw new GeoBadRequestException("One of the destinations is missing.");
            }
            requireCoordinates(stop.point());
        }

        TravelMode mode = TravelMode.from(request.mode())
                .orElseThrow(() -> new GeoBadRequestException("Choose a valid travel mode."));
        String costing = costing(mode);

        ObjectNode body = objectMapper.createObjectNode();
        ArrayNode locations = body.putArray("locations");
        addLocation(locations, request.start(), "break");
        for (NavigationStop stop : stops) addLocation(locations, stop.point(), "break");
        body.put("costing", costing);
        ObjectNode directions = body.putObject("directions_options");
        directions.put("units", navigation.getUnits());
        directions.put("language", navigation.getLanguage());
        // Shapes are requested explicitly so the precision can never drift.
        body.put("shape_format", "polyline6");

        JsonNode root = client.postRoute(body);
        JsonNode trip = root.path("trip");
        JsonNode legs = trip.path("legs");
        if (!trip.isObject() || !legs.isArray() || legs.isEmpty()) {
            throw new GeoServiceException(
                    "The navigation service returned no route for these stops. Please try again.");
        }

        List<LatLng> geometry = new ArrayList<>();
        List<NavigationManeuver> maneuvers = new ArrayList<>();
        int globalIndex = 0;

        for (int legIndex = 0; legIndex < legs.size(); legIndex += 1) {
            JsonNode leg = legs.get(legIndex);
            List<LatLng> shape = Polyline6.decode(leg.path("shape").asText(""));
            if (shape.isEmpty()) {
                throw new GeoServiceException(
                        "The navigation service returned a route line that could not be read.");
            }
            // Legs join end to start; the joint point is not repeated.
            int from = geometry.isEmpty() ? 0 : 1;
            for (int index = from; index < shape.size(); index += 1) geometry.add(shape.get(index));

            for (JsonNode maneuver : leg.path("maneuvers")) {
                int type = maneuver.path("type").asInt(0);
                String typeName = TYPE_NAMES.getOrDefault(type, "continue");
                int begin = maneuver.path("begin_shape_index").asInt(0);
                int end = maneuver.path("end_shape_index").asInt(begin);
                LatLng location = begin >= 0 && begin < shape.size() ? shape.get(begin) : null;

                maneuvers.add(new NavigationManeuver(
                        globalIndex,
                        legIndex,
                        type,
                        typeName,
                        ICONS.getOrDefault(typeName, "straight"),
                        maneuver.path("instruction").asText(""),
                        textOrNull(maneuver, "verbal_pre_transition_instruction"),
                        textOrNull(maneuver, "verbal_succinct_transition_instruction"),
                        textOrNull(maneuver, "verbal_post_transition_instruction"),
                        streetNames(maneuver),
                        round(maneuver.path("length").asDouble(0) * 1000),
                        round(maneuver.path("time").asDouble(0)),
                        begin,
                        end,
                        maneuver.has("roundabout_exit_count")
                                ? maneuver.path("roundabout_exit_count").asInt()
                                : null,
                        location));
                globalIndex += 1;
            }
        }

        if (geometry.size() < 2) {
            throw new GeoServiceException(
                    "The navigation service returned a route with no usable map line.");
        }

        double distance = round(trip.path("summary").path("length").asDouble(0) * 1000);
        double duration = round(trip.path("summary").path("time").asDouble(0));

        List<String> stopIds = new ArrayList<>(stops.size());
        for (NavigationStop stop : stops) {
            stopIds.add(stop.id() == null || stop.id().isBlank() ? "stop" : stop.id());
        }

        log.info("Valhalla {} route: {} stop(s), {} m, {} s, {} maneuver(s)",
                mode.key(), stops.size(), Math.round(distance), Math.round(duration),
                maneuvers.size());

        return new NavigationResponse(
                distance,
                duration,
                geometry,
                maneuvers,
                stopIds,
                "Valhalla (" + costing + " costing)",
                mode.key(),
                mode.label(),
                "Navigation by Valhalla using OpenStreetMap data (© OpenStreetMap contributors, "
                        + "ODbL). Travel time is Valhalla's own free-flow estimate.");
    }

    /** The costing profile for a travel mode, never a silently different one. */
    private static String costing(TravelMode mode) {
        return mode == TravelMode.WALKING ? "pedestrian" : "auto";
    }

    private static void addLocation(ArrayNode locations, LatLng point, String type) {
        ObjectNode node = locations.addObject();
        node.put("lat", point.lat());
        node.put("lon", point.lon());
        node.put("type", type);
    }

    private static List<String> streetNames(JsonNode maneuver) {
        List<String> names = new ArrayList<>();
        for (JsonNode name : maneuver.path("street_names")) {
            String text = name.asText("");
            if (!text.isBlank()) names.add(text);
        }
        return names;
    }

    private static String textOrNull(JsonNode node, String field) {
        if (!node.hasNonNull(field)) return null;
        String text = node.path(field).asText("");
        return text.isBlank() ? null : text;
    }

    private static double round(double value) {
        return Math.round(value * 10.0) / 10.0;
    }

    private static void requireCoordinates(LatLng point) {
        if (point == null || point.lat() < -90 || point.lat() > 90
                || point.lon() < -180 || point.lon() > 180) {
            throw new GeoBadRequestException("One of the locations has invalid coordinates.");
        }
    }

    /** The costing profile name for logging, without the fare options. */
    public String profileLabel(String mode) {
        TravelMode travelMode = TravelMode.from(mode).orElse(TravelMode.defaultMode());
        return travelMode.key().toLowerCase(Locale.ROOT) + " → " + costing(travelMode);
    }
}
