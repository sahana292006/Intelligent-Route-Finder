package com.routefinder.geo;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.StringJoiner;

/**
 * Re-orders delivery stops using real road-network distances.
 *
 * <p>One OSRM table request supplies the driving distance and time between every
 * pair of points, so the optimizer never has to guess. The caller then asks for
 * the actual route in the chosen order, which means the distance and travel time
 * shown to the user still come from the routing engine's own response.
 *
 * <p>Fuel is an estimate: litres = road kilometres ÷ the caller's km-per-litre.
 * No live traffic, fuel-price or road-condition data is used.
 */
@Service
public class OptimizationService {

    private static final Logger log = LoggerFactory.getLogger(OptimizationService.class);

    private static final int MAX_STOPS = 24;
    private static final double DEFAULT_FUEL_KM_PER_LITRE = 15.0;
    private static final String MATRIX_SOURCE = "OSRM road distance matrix";
    private static final String NOTE =
            "Optimised with road distances and free-flow driving times from OSRM. "
                    + "Fuel is an estimate from distance and your km-per-litre value. "
                    + "No live traffic, road works or fuel prices are used.";

    private final OsmClient osmClient;
    private final GeoProperties properties;

    public OptimizationService(OsmClient osmClient, GeoProperties properties) {
        this.osmClient = osmClient;
        this.properties = properties;
    }

    public OptimizeResponse optimize(OptimizeRequest request) {
        if (request == null || request.start() == null) {
            throw new GeoBadRequestException("A starting location is needed before the order can be optimized.");
        }

        List<OptimizeRequest.Stop> stops = request.stops() == null ? List.of() : request.stops();
        if (stops.isEmpty()) {
            throw new GeoBadRequestException("Add at least one destination before optimizing the route.");
        }
        if (stops.size() > MAX_STOPS) {
            throw new GeoBadRequestException(
                    "Optimization supports up to " + MAX_STOPS + " destinations. Please shorten the journey.");
        }

        LatLng start = request.start();
        requireCoordinates(start.lat(), start.lon());
        for (OptimizeRequest.Stop stop : stops) {
            if (stop == null) throw new GeoBadRequestException("One of the destinations is missing.");
            requireCoordinates(stop.lat(), stop.lon());
        }

        double kmPerLitre = request.fuelKmPerLitre() == null
                ? DEFAULT_FUEL_KM_PER_LITRE
                : request.fuelKmPerLitre();
        if (!(kmPerLitre > 0) || kmPerLitre > 100) {
            throw new GeoBadRequestException("Fuel efficiency must be between 1 and 100 km per litre.");
        }

        int count = stops.size();
        List<LatLng> points = new ArrayList<>(count + 1);
        points.add(start);
        for (OptimizeRequest.Stop stop : stops) points.add(stop.point());

        double[][] duration = new double[count + 1][count + 1];
        double[][] distance = new double[count + 1][count + 1];
        fetchMatrix(points, duration, distance);

        int[] priority = new int[count];
        double[] deadlineSeconds = new double[count];
        for (int index = 0; index < count; index += 1) {
            OptimizeRequest.Stop stop = stops.get(index);
            priority[index] = rank(stop.priority());
            Double minutes = stop.deadlineMinutes();
            deadlineSeconds[index] = minutes == null || minutes <= 0 ? 0 : minutes * 60;
        }

        int[] original = new int[count];
        for (int index = 0; index < count; index += 1) original[index] = index + 1;

        RouteOptimizer.Result solved =
                RouteOptimizer.solve(duration, distance, priority, deadlineSeconds);

        OptimizeResponse.Metrics before = measure(original, distance, duration, kmPerLitre);
        OptimizeResponse.Metrics after = measure(solved.order(), distance, duration, kmPerLitre);

        boolean changed = !java.util.Arrays.equals(original, solved.order());
        boolean deadlinesMet = solved.latenessSeconds() <= 0.5;

        log.info("Optimized {} stop(s) with {}: {} m -> {} m, {} s -> {} s",
                count, solved.exact() ? "exact DP" : "2-opt heuristic",
                Math.round(before.distanceMeters()), Math.round(after.distanceMeters()),
                Math.round(before.durationSeconds()), Math.round(after.durationSeconds()));

        return new OptimizeResponse(
                ids(stops, solved.order()),
                before,
                after,
                before.distanceMeters() - after.distanceMeters(),
                before.durationSeconds() - after.durationSeconds(),
                before.fuelLitres() - after.fuelLitres(),
                kmPerLitre,
                MATRIX_SOURCE,
                solved.method(),
                changed,
                deadlinesMet,
                itinerary(stops, solved.order(), duration, deadlineSeconds),
                reasons(stops, priority, deadlineSeconds, solved, before, after, changed),
                NOTE);
    }

    /* ---------------- road distance matrix ---------------- */

    private void fetchMatrix(List<LatLng> points, double[][] duration, double[][] distance) {
        StringJoiner coordinates = new StringJoiner(";");
        for (LatLng point : points) coordinates.add(point.lon() + "," + point.lat());

        String url = properties.getRoutingUrl()
                + "/table/v1/driving/" + coordinates
                + "?annotations=duration,distance";

        JsonNode root = osmClient.getJsonIncludingErrorBody(url, "routing");
        String code = root.path("code").asText("");
        if (!"Ok".equals(code)) {
            throw new GeoServiceException(
                    "The routing service could not measure the road distances between these stops ("
                            + (code.isEmpty() ? "no code" : code) + "). Check the locations and try again.");
        }

        JsonNode durations = root.path("durations");
        JsonNode distances = root.path("distances");
        int count = points.size();

        if (!durations.isArray() || durations.size() != count
                || !distances.isArray() || distances.size() != count) {
            throw new GeoServiceException(
                    "The routing service returned an incomplete distance table. Please try again.");
        }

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
    }

    /* ---------------- helpers ---------------- */

    private static OptimizeResponse.Metrics measure(
            int[] order, double[][] distance, double[][] duration, double kmPerLitre) {
        double metres = 0;
        double seconds = 0;
        int previous = 0;
        for (int node : order) {
            metres += distance[previous][node];
            seconds += duration[previous][node];
            previous = node;
        }
        return new OptimizeResponse.Metrics(metres, seconds, fuelLitres(metres, kmPerLitre));
    }

    private static double fuelLitres(double metres, double kmPerLitre) {
        return (metres / 1000.0) / kmPerLitre;
    }

    private static List<String> ids(List<OptimizeRequest.Stop> stops, int[] order) {
        List<String> ids = new ArrayList<>(order.length);
        for (int node : order) {
            String id = stops.get(node - 1).id();
            ids.add(id == null || id.isBlank() ? "stop-" + node : id);
        }
        return ids;
    }

    private static List<OptimizeResponse.StopTiming> itinerary(
            List<OptimizeRequest.Stop> stops, int[] order, double[][] duration, double[] deadlineSeconds) {
        List<OptimizeResponse.StopTiming> timings = new ArrayList<>(order.length);
        double seconds = 0;
        int previous = 0;
        for (int node : order) {
            seconds += duration[previous][node];
            previous = node;
            double deadline = deadlineSeconds[node - 1];
            timings.add(new OptimizeResponse.StopTiming(
                    stops.get(node - 1).id(),
                    seconds,
                    deadline > 0 ? deadline : null,
                    deadline > 0 && seconds > deadline));
        }
        return timings;
    }

    private static List<String> reasons(
            List<OptimizeRequest.Stop> stops,
            int[] priority,
            double[] deadlineSeconds,
            RouteOptimizer.Result solved,
            OptimizeResponse.Metrics before,
            OptimizeResponse.Metrics after,
            boolean changed) {

        List<String> reasons = new ArrayList<>();

        if (!changed) {
            reasons.add("Your order is already the best found for these stops, so nothing was moved.");
        } else {
            reasons.add(String.format(
                    "Re-ordering the stops cuts the drive from %.1f km to %.1f km and from %s to %s.",
                    before.distanceMeters() / 1000,
                    after.distanceMeters() / 1000,
                    minutes(before.durationSeconds()),
                    minutes(after.durationSeconds())));
        }

        reasons.add("Method: " + solved.method() + ".");

        boolean hasDeadline = false;
        boolean hasUrgent = false;
        for (int index = 0; index < priority.length; index += 1) {
            if (deadlineSeconds[index] > 0) hasDeadline = true;
            if (priority[index] == RouteOptimizer.URGENT) hasUrgent = true;
        }

        if (hasDeadline) {
            if (solved.latenessSeconds() <= 0.5) {
                reasons.add("Every delivery still arrives inside its time limit, and urgent stops are not "
                        + "pushed behind lower-priority ones when that would make them late.");
            } else {
                reasons.add(String.format(
                        "No order can meet every time limit: the best found is %s late in total. "
                                + "Allow more time or move the affected stops.",
                        minutes(solved.latenessSeconds())));
            }
        } else if (hasUrgent) {
            reasons.add("No time limits were set, so the order minimizes driving time; delivery priority "
                    + "only breaks ties between routes of equal length.");
        } else {
            reasons.add("No deadlines or priorities were set, so the order purely minimizes driving time.");
        }

        reasons.add(String.format(
                "Estimated fuel: %.2f L for the optimized order (%.2f L before), based on road distance and "
                        + "the km-per-litre value you entered.",
                after.fuelLitres(),
                before.fuelLitres()));

        return reasons;
    }

    private static String minutes(double seconds) {
        long total = Math.max(1, Math.round(seconds / 60));
        if (total < 60) return total + " min";
        long hours = total / 60;
        long rest = total % 60;
        return rest == 0 ? hours + " h" : hours + " h " + rest + " min";
    }

    private static int rank(String priority) {
        if (priority == null) return RouteOptimizer.NORMAL;
        return switch (priority.trim().toLowerCase()) {
            case "urgent", "high" -> RouteOptimizer.URGENT;
            case "low" -> RouteOptimizer.LOW;
            default -> RouteOptimizer.NORMAL;
        };
    }

    private static void requireCoordinates(double lat, double lon) {
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            throw new GeoBadRequestException("One of the locations has invalid coordinates.");
        }
    }
}
