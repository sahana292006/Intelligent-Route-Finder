package com.routefinder.geo;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.StringJoiner;

/**
 * One OSRM table request supplies the real road distance and driving time
 * between every pair of points, using the profile of the chosen travel mode.
 *
 * <p>Shared by the stop-order optimizer and the live journey replanner so both
 * always score orders on the same road network.
 */
@Component
public class RoadMatrixClient {

    static final int MAX_POINTS = 25;

    private final OsmClient osmClient;
    private final GeoProperties properties;
    private final ProfileHealth profileHealth;

    public RoadMatrixClient(OsmClient osmClient, GeoProperties properties, ProfileHealth profileHealth) {
        this.osmClient = osmClient;
        this.properties = properties;
        this.profileHealth = profileHealth;
    }

    record Matrix(double[][] duration, double[][] distance) {
    }

    public Matrix fetch(List<LatLng> points, TravelMode mode) {
        if (points == null || points.size() < 2) {
            throw new GeoBadRequestException("A route needs a starting location and at least one destination.");
        }
        if (points.size() > MAX_POINTS) {
            throw new GeoBadRequestException(
                    "This tool supports up to " + (MAX_POINTS - 1) + " destinations at a time. Please shorten the journey.");
        }

        StringJoiner coordinates = new StringJoiner(";");
        for (LatLng point : points) coordinates.add(point.lon() + "," + point.lat());

        String url = properties.routingUrlFor(mode)
                + "/table/v1/driving/" + coordinates
                + "?annotations=duration,distance";

        try {
            JsonNode root = osmClient.getJsonIncludingErrorBody(url, "routing");
            String code = root.path("code").asText("");
            if (!"Ok".equals(code)) {
                throw new GeoServiceException(unsupportedMessage(mode, code), isProfileCode(code));
            }

            JsonNode durations = root.path("durations");
            JsonNode distances = root.path("distances");
            int count = points.size();

            if (!durations.isArray() || durations.size() != count
                    || !distances.isArray() || distances.size() != count) {
                throw new GeoServiceException(
                        "The routing service returned an incomplete distance table. Please try again.");
            }

            double[][] duration = new double[count][count];
            double[][] distance = new double[count][count];

            for (int from = 0; from < count; from += 1) {
                JsonNode durationRow = durations.get(from);
                JsonNode distanceRow = distances.get(from);
                for (int to = 0; to < count; to += 1) {
                    JsonNode seconds = durationRow.get(to);
                    JsonNode metres = distanceRow.get(to);
                    if (seconds == null || seconds.isNull() || metres == null || metres.isNull()) {
                        throw new GeoBadRequestException(
                                "One of these stops is not connected to the others by road. "
                                        + "Remove it or pick a nearby address.");
                    }
                    duration[from][to] = seconds.asDouble();
                    distance[from][to] = metres.asDouble();
                }
            }

            profileHealth.markOk(mode);
            return new Matrix(duration, distance);
        } catch (GeoServiceException failure) {
            // Only a real profile error takes the mode offline; a busy server does not.
            if (failure.isProfileUnavailable()) {
                profileHealth.markFailed(mode, failure.getMessage());
            }
            throw failure;
        }
    }

    /** OSRM says the profile does not exist on this server. */
    private static boolean isProfileCode(String code) {
        return "InvalidUrl".equals(code) || "InvalidService".equals(code)
                || "InvalidProfile".equals(code) || "NotImplemented".equals(code);
    }

    /** A failed profile must be explained, never replaced by a different one. */
    private static String unsupportedMessage(TravelMode mode, String code) {
        if (isProfileCode(code)) {
            return mode.label() + " routes are not available from the configured routing server right now. "
                    + "Choose another travel mode.";
        }
        return "The routing service could not measure the road distances between these stops ("
                + (code.isEmpty() ? "no code" : code) + "). Check the locations and try again.";
    }
}
