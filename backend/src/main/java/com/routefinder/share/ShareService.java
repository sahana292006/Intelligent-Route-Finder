package com.routefinder.share;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.routefinder.error.AccountNotFoundException;
import com.routefinder.geo.FuelType;
import com.routefinder.geo.GeoBadRequestException;
import com.routefinder.geo.GeoNotFoundException;
import com.routefinder.geo.TravelMode;
import com.routefinder.user.User;
import com.routefinder.user.UserRepository;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Stores and serves read-only route copies.
 *
 * <p>Every field is validated and rebuilt before it is stored, so only the values
 * declared in {@link SharedRouteView} ever reach the database or the public
 * endpoint. No account data is copied.
 */
@Service
public class ShareService {

    private static final int MAX_POINTS = 25;
    private static final int MAX_GEOMETRY = 20_000;
    private static final int MAX_PAYLOAD = 1_500_000;

    private final SharedRouteRepository repository;
    private final UserRepository userRepository;
    private final ObjectMapper objectMapper;

    public ShareService(SharedRouteRepository repository, UserRepository userRepository,
                        ObjectMapper objectMapper) {
        this.repository = repository;
        this.userRepository = userRepository;
        this.objectMapper = objectMapper;
    }

    public SharedRouteResponse create(String email, SharedRouteView incoming) {
        User owner = userRepository.findByEmail(email)
                .orElseThrow(AccountNotFoundException::new);

        SharedRouteView clean = sanitise(incoming);
        String payload = write(clean);
        if (payload.length() > MAX_PAYLOAD) {
            throw new GeoBadRequestException("This route is too long to share. Use fewer stops and try again.");
        }

        SharedRoute saved = repository.save(
                new SharedRoute(UUID.randomUUID().toString(), owner.getId(), payload));
        return new SharedRouteResponse(saved.getToken(), "/shared/" + saved.getToken(), clean);
    }

    public SharedRouteResponse read(String token) {
        if (token == null || !token.matches("[0-9a-fA-F-]{36}")) {
            throw new GeoNotFoundException("This shared route link is not valid.");
        }
        SharedRoute shared = repository.findByToken(token)
                .orElseThrow(() -> new GeoNotFoundException(
                        "This shared route was not found. The link may be wrong or the route was removed."));
        return new SharedRouteResponse(shared.getToken(), "/shared/" + shared.getToken(), parse(shared.getPayload()));
    }

    /* ---------------- validation ---------------- */

    private SharedRouteView sanitise(SharedRouteView incoming) {
        if (incoming == null) throw new GeoBadRequestException("There is no route to share.");
        if (incoming.points() == null || incoming.points().size() < 2) {
            throw new GeoBadRequestException("A shared route needs a start and at least one destination.");
        }
        if (incoming.points().size() > MAX_POINTS) {
            throw new GeoBadRequestException("A shared route can show up to " + MAX_POINTS + " places.");
        }
        if (incoming.geometry() == null || incoming.geometry().size() < 2) {
            throw new GeoBadRequestException("The shared route has no map line.");
        }
        if (incoming.geometry().size() > MAX_GEOMETRY) {
            throw new GeoBadRequestException("This route line is too long to share.");
        }

        List<SharedRouteView.Point> points = new ArrayList<>();
        boolean hasStart = false;
        for (SharedRouteView.Point point : incoming.points()) {
            if (point == null) throw new GeoBadRequestException("One of the shared places is missing.");
            requireCoordinates(point.lat(), point.lon());
            String kind = "start".equalsIgnoreCase(point.kind()) ? "start" : "stop";
            if ("start".equals(kind)) {
                if (hasStart) throw new GeoBadRequestException("A shared route can have only one start.");
                hasStart = true;
            }
            points.add(new SharedRouteView.Point(
                    kind,
                    Math.max(0, Math.min(99, point.order())),
                    text(point.name(), 120),
                    text(point.label(), 160),
                    round(point.lat(), 6),
                    round(point.lon(), 6)));
        }
        if (!hasStart) throw new GeoBadRequestException("A shared route needs a starting point.");

        List<SharedRouteView.Coord> geometry = new ArrayList<>(incoming.geometry().size());
        for (SharedRouteView.Coord coordinate : incoming.geometry()) {
            if (coordinate == null) throw new GeoBadRequestException("The shared route line is incomplete.");
            requireCoordinates(coordinate.lat(), coordinate.lon());
            geometry.add(new SharedRouteView.Coord(round(coordinate.lat(), 6), round(coordinate.lon(), 6)));
        }

        if (!(incoming.distanceMeters() > 0) || incoming.distanceMeters() > 2_000_000) {
            throw new GeoBadRequestException("The shared route distance is not valid.");
        }
        if (!(incoming.durationSeconds() >= 0) || incoming.durationSeconds() > 1_000_000) {
            throw new GeoBadRequestException("The shared route time is not valid.");
        }

        TravelMode mode = TravelMode.from(incoming.mode())
                .orElseThrow(() -> new GeoBadRequestException("The shared route has an unknown travel mode."));

        String fuelType = null;
        String fuelLabel = null;
        Double efficiency = null;
        String efficiencyUnit = null;
        Double consumption = null;
        String consumptionUnit = null;
        Double cost = null;
        String currency = null;

        if (mode.needsFuel() && incoming.fuelType() != null) {
            FuelType fuel = FuelType.from(incoming.fuelType())
                    .orElseThrow(() -> new GeoBadRequestException("The shared route has an unknown fuel type."));
            fuelType = fuel.key();
            fuelLabel = fuel.label();
            efficiencyUnit = fuel.efficiencyUnit();
            consumptionUnit = fuel.consumptionUnit();
            efficiency = nonNegative(incoming.efficiency(), "efficiency");
            consumption = nonNegative(incoming.consumption(), "fuel use");
            cost = nonNegative(incoming.cost(), "cost");
            currency = incoming.currency() == null || incoming.currency().isBlank()
                    ? "INR"
                    : incoming.currency().trim().toUpperCase(Locale.ROOT);
            if (!currency.matches("[A-Z]{3}")) {
                throw new GeoBadRequestException("The shared route currency is not valid.");
            }
        }

        return new SharedRouteView(
                text(incoming.title(), 80).isEmpty() ? "Shared route" : text(incoming.title(), 80),
                points,
                geometry,
                round(incoming.distanceMeters(), 1),
                round(incoming.durationSeconds(), 1),
                mode.key(),
                mode.label(),
                mode.profileLabel(),
                fuelType,
                fuelLabel,
                efficiency,
                efficiencyUnit,
                consumption,
                consumptionUnit,
                cost,
                currency,
                Instant.now().toEpochMilli());
    }

    private static Double nonNegative(Double value, String label) {
        if (value == null) return null;
        if (value < 0 || value > 10_000_000) {
            throw new GeoBadRequestException("The shared route " + label + " value is not valid.");
        }
        return round(value, 3);
    }

    private static String text(String value, int max) {
        if (value == null) return "";
        String trimmed = value.trim();
        return trimmed.length() <= max ? trimmed : trimmed.substring(0, max);
    }

    private static void requireCoordinates(double lat, double lon) {
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            throw new GeoBadRequestException("The shared route has coordinates outside the valid range.");
        }
    }

    private static double round(double value, int places) {
        double factor = Math.pow(10, places);
        return Math.round(value * factor) / factor;
    }

    private String write(SharedRouteView view) {
        try {
            return objectMapper.writeValueAsString(view);
        } catch (JsonProcessingException failure) {
            throw new GeoBadRequestException("The route could not be prepared for sharing.");
        }
    }

    private SharedRouteView parse(String payload) {
        try {
            return objectMapper.readValue(payload, SharedRouteView.class);
        } catch (JsonProcessingException failure) {
            throw new GeoNotFoundException("This shared route could not be read.");
        }
    }
}
