package com.routefinder.geo;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * Replans a journey that is already running, after the driver left the plan.
 *
 * <p>Only the stops that are still open are sent in, so a completed delivery can
 * never come back into the route. The stop-order search is the existing
 * {@link RouteOptimizer} — this class does not change any algorithm. It adds two
 * journey rules on top:
 *
 * <ol>
 *   <li>a stop the driver is already beside (within {@link #STABLE_METRES}, or the
 *       stop the screen pinned) is kept first, as long as that costs no more than
 *       {@link #STABLE_TOLERANCE} of the best driving time;</li>
 *   <li>the result is measured from the driver's current position, not the
 *       original start, so the remaining time and cost are honest.</li>
 * </ol>
 *
 * <p>Each remaining stop keeps its priority and delivery duration, and the
 * returned duration includes the delivery duration at every remaining stop.
 */
@Service
public class JourneyService {

    private static final Logger log = LoggerFactory.getLogger(JourneyService.class);

    private static final int MAX_STOPS = 24;
    private static final int MAX_DELIVERY_MINUTES = 24 * 60;
    private static final double DEFAULT_THRESHOLD = 80;
    private static final double STABLE_METRES = 150;
    private static final double STABLE_TOLERANCE = 1.15;

    private final RoadMatrixClient matrices;

    public JourneyService(RoadMatrixClient matrices) {
        this.matrices = matrices;
    }

    public JourneyResponse replan(JourneyRequest request) {
        if (request == null || request.current() == null) {
            throw new GeoBadRequestException(
                    "Your current location is needed before the remaining route can be recalculated.");
        }

        List<OptimizeRequest.Stop> stops =
                request.remainingStops() == null ? List.of() : request.remainingStops();
        if (stops.isEmpty()) {
            throw new GeoBadRequestException("No destinations are left to visit.");
        }
        if (stops.size() > MAX_STOPS) {
            throw new GeoBadRequestException(
                    "A replanned route supports up to " + MAX_STOPS + " remaining destinations.");
        }

        LatLng current = request.current();
        requireCoordinates(current.lat(), current.lon());
        for (OptimizeRequest.Stop stop : stops) {
            if (stop == null) throw new GeoBadRequestException("One of the remaining destinations is missing.");
            requireCoordinates(stop.lat(), stop.lon());
        }

        TravelMode mode = TravelMode.from(request.mode())
                .orElseThrow(() -> new GeoBadRequestException("Choose a valid travel mode."));
        EnergyCalculator.Vehicle vehicle = EnergyCalculator.resolve(
                mode, request.fuelType(), request.efficiency(), request.pricePerUnit(), request.currency());

        double threshold = request.thresholdMetres() == null
                ? DEFAULT_THRESHOLD
                : request.thresholdMetres();
        if (!(threshold >= 20) || threshold > 1000) {
            throw new GeoBadRequestException("The deviation distance must be between 20 and 1000 metres.");
        }

        int count = stops.size();
        List<LatLng> points = new ArrayList<>(count + 1);
        points.add(current);
        for (OptimizeRequest.Stop stop : stops) points.add(stop.point());

        RoadMatrixClient.Matrix matrix = matrices.fetch(points, mode);

        int[] priority = new int[count];
        double[] deliverySeconds = new double[count];
        for (int index = 0; index < count; index += 1) {
            OptimizeRequest.Stop stop = stops.get(index);
            priority[index] = rank(stop.priority());
            deliverySeconds[index] = deliverySeconds(stop.deliveryMinutes());
        }

        int[] incoming = new int[count];
        for (int index = 0; index < count; index += 1) incoming[index] = index + 1;

        RouteOptimizer.Result solved = RouteOptimizer.solve(
                matrix.duration(), matrix.distance(), priority, deliverySeconds, vehicle.motorised());
        int[] order = solved.order();

        // Keep the stop the driver is already next to. Move it to the front only
        // when that costs little extra driving time.
        int keep = pinnedIndex(stops, request.pinnedStopId());
        if (keep < 1) {
            for (int node = 1; node <= count; node += 1) {
                if (matrix.distance()[0][node] > STABLE_METRES) continue;
                if (keep < 1 || matrix.distance()[0][node] < matrix.distance()[0][keep]) keep = node;
            }
        }

        String pinnedId = null;
        if (keep > 0) {
            if (order[0] == keep) {
                pinnedId = stops.get(keep - 1).id();
            } else {
                int[] candidate = moveToFront(order, keep);
                double candidateSeconds = pathSeconds(candidate, matrix.duration());
                double bestSeconds = pathSeconds(order, matrix.duration());
                if (candidateSeconds <= bestSeconds * STABLE_TOLERANCE) {
                    order = candidate;
                    pinnedId = stops.get(keep - 1).id();
                }
            }
        }

        double metres = 0;
        double driving = 0;
        double delivery = 0;
        for (double seconds : deliverySeconds) delivery += seconds;
        int previous = 0;
        for (int node : order) {
            metres += matrix.distance()[previous][node];
            driving += matrix.duration()[previous][node];
            previous = node;
        }
        double totalSeconds = driving + delivery;

        boolean changed = !Arrays.equals(incoming, order);
        EnergyEstimate energy = EnergyCalculator.estimate(metres, vehicle);

        log.info("Replanned {} remaining stop(s) for {}: {} m, {} s total",
                count, mode.key(), Math.round(metres), Math.round(totalSeconds));

        return new JourneyResponse(
                ids(stops, order),
                solved.method(),
                reason(count, changed, pinnedId, stops, mode, threshold),
                metres,
                totalSeconds,
                energy,
                changed,
                threshold,
                pinnedId,
                "Only the remaining stops were optimized from your current position. "
                        + "Completed stops are not part of this route and cannot come back. "
                        + "Time includes the delivery duration at every remaining stop and is a "
                        + "free-flow estimate; "
                        + (energy == null && mode.needsFuel()
                                ? "fuel and cost are not calculated because fuel details were not provided."
                                : "fuel and cost are estimates from your own values."));
    }

    private static String reason(
            int count, boolean changed, String pinnedId, List<OptimizeRequest.Stop> stops,
            TravelMode mode, double threshold) {
        StringBuilder text = new StringBuilder();
        text.append("You moved more than ")
                .append(Math.round(threshold))
                .append(" m from the plan, so the next part of the journey was recalculated from your current position. ");

        if (changed) {
            text.append("The ").append(count).append(" remaining stop")
                    .append(count == 1 ? " was" : "s were")
                    .append(" re-ordered using road time, delivery duration and priority on the ")
                    .append(mode.label().toLowerCase(Locale.ROOT))
                    .append(" route.");
        } else {
            text.append("The remaining ").append(count).append(" stop")
                    .append(count == 1 ? " stays" : "s stay")
                    .append(" in the same order; only the road route from your new position changed.");
        }

        if (pinnedId != null) {
            text.append(" Stop “").append(nameOf(stops, pinnedId))
                    .append("” stays first because you are already beside it.");
        }
        return text.toString();
    }

    private static String nameOf(List<OptimizeRequest.Stop> stops, String id) {
        for (OptimizeRequest.Stop stop : stops) {
            if (id.equals(stop.id())) {
                return id == null || id.isBlank() ? "the next stop" : id;
            }
        }
        return "the next stop";
    }

    private static int pinnedIndex(List<OptimizeRequest.Stop> stops, String pinnedStopId) {
        if (pinnedStopId == null || pinnedStopId.isBlank()) return -1;
        for (int index = 0; index < stops.size(); index += 1) {
            if (pinnedStopId.equals(stops.get(index).id())) return index + 1;
        }
        return -1;
    }

    private static int[] moveToFront(int[] order, int node) {
        int[] next = new int[order.length];
        next[0] = node;
        int position = 1;
        for (int value : order) {
            if (value == node) continue;
            next[position] = value;
            position += 1;
        }
        return next;
    }

    private static double pathSeconds(int[] order, double[][] duration) {
        double seconds = 0;
        int previous = 0;
        for (int node : order) {
            seconds += duration[previous][node];
            previous = node;
        }
        return seconds;
    }

    private static List<String> ids(List<OptimizeRequest.Stop> stops, int[] order) {
        List<String> ids = new ArrayList<>(order.length);
        for (int node : order) {
            String id = stops.get(node - 1).id();
            ids.add(id == null || id.isBlank() ? "stop-" + node : id);
        }
        return ids;
    }

    private static int rank(String priority) {
        if (priority == null || priority.isBlank()) return RouteOptimizer.MEDIUM;
        return switch (priority.trim().toLowerCase(Locale.ROOT)) {
            case "high", "urgent" -> RouteOptimizer.HIGH;
            case "low" -> RouteOptimizer.LOW;
            case "medium" -> RouteOptimizer.MEDIUM;
            default -> RouteOptimizer.MEDIUM;
        };
    }

    private static double deliverySeconds(Integer minutes) {
        if (minutes == null || minutes <= 0) return 0;
        int capped = Math.min(minutes, MAX_DELIVERY_MINUTES);
        return capped * 60.0;
    }

    private static void requireCoordinates(double lat, double lon) {
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            throw new GeoBadRequestException("One of the locations has invalid coordinates.");
        }
    }
}
