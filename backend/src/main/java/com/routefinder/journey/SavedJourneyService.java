package com.routefinder.journey;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.routefinder.error.AccountNotFoundException;
import com.routefinder.geo.FuelType;
import com.routefinder.geo.GeoBadRequestException;
import com.routefinder.geo.GeoNotFoundException;
import com.routefinder.geo.TravelMode;
import com.routefinder.user.User;
import com.routefinder.user.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Stores the journeys a user plans, so "My Routes" and the dashboard show real
 * history that survives a refresh, a restart or a new sign-in.
 *
 * <p>Every value is validated and rebuilt before it is stored. A journey always
 * belongs to one user, and every read checks that owner.
 */
@Service
public class SavedJourneyService {

    private static final int MAX_PAYLOAD = 1_500_000;
    private static final double MAX_DISTANCE = 2_000_000;
    private static final double MAX_DURATION = 1_000_000;

    private final SavedJourneyRepository repository;
    private final UserRepository userRepository;
    private final ObjectMapper objectMapper;

    public SavedJourneyService(SavedJourneyRepository repository, UserRepository userRepository,
                               ObjectMapper objectMapper) {
        this.repository = repository;
        this.userRepository = userRepository;
        this.objectMapper = objectMapper;
    }

    @Transactional(readOnly = true)
    public List<SavedJourneySummary> list(String email) {
        User owner = requireOwner(email);
        List<SavedJourneySummary> rows = new ArrayList<>();
        for (SavedJourney journey : repository.findByUserIdOrderByCreatedAtDesc(owner.getId())) {
            rows.add(SavedJourneySummary.from(journey));
        }
        return rows;
    }

    @Transactional(readOnly = true)
    public SavedJourneyDetail get(String email, Long id) {
        SavedJourney journey = findOwned(email, id);
        return new SavedJourneyDetail(SavedJourneySummary.from(journey), read(journey.getPayload()));
    }

    @Transactional
    public SavedJourneySummary create(String email, SavedJourneyRequest request) {
        User owner = requireOwner(email);
        Clean clean = sanitise(request);

        SavedJourney saved = repository.save(new SavedJourney(
                owner.getId(),
                clean.title,
                clean.startName,
                clean.destinations,
                clean.stopCount,
                clean.distanceMeters,
                clean.durationSeconds,
                clean.mode,
                clean.modeLabel,
                clean.fuelType,
                clean.fuelLabel,
                clean.fuelAmount,
                clean.energyCost,
                clean.currency,
                clean.payload));
        return SavedJourneySummary.from(saved);
    }

    @Transactional
    public SavedJourneySummary update(String email, Long id, SavedJourneyRequest request) {
        SavedJourney journey = findOwned(email, id);
        Clean clean = sanitise(request);

        journey.update(
                clean.title,
                clean.startName,
                clean.destinations,
                clean.stopCount,
                clean.distanceMeters,
                clean.durationSeconds,
                clean.mode,
                clean.modeLabel,
                clean.fuelType,
                clean.fuelLabel,
                clean.fuelAmount,
                clean.energyCost,
                clean.currency,
                clean.payload);
        return SavedJourneySummary.from(repository.save(journey));
    }

    @Transactional
    public void delete(String email, Long id) {
        repository.delete(findOwned(email, id));
    }

    /* ---------------- helpers ---------------- */

    private User requireOwner(String email) {
        return userRepository.findByEmail(email).orElseThrow(AccountNotFoundException::new);
    }

    private SavedJourney findOwned(String email, Long id) {
        User owner = requireOwner(email);
        return repository.findByIdAndUserId(id, owner.getId())
                .orElseThrow(() -> new GeoNotFoundException(
                        "This saved journey was not found. It may have been deleted."));
    }

    private Clean sanitise(SavedJourneyRequest request) {
        if (request == null) throw new GeoBadRequestException("There is no journey to save.");
        if (request.plan() == null || request.plan().isNull()) {
            throw new GeoBadRequestException("The journey has no route to save.");
        }

        double distance = value(request.distanceMeters(), "distance");
        if (distance <= 0 || distance > MAX_DISTANCE) {
            throw new GeoBadRequestException("The journey distance is not valid.");
        }
        double duration = value(request.durationSeconds(), "time");
        if (duration < 0 || duration > MAX_DURATION) {
            throw new GeoBadRequestException("The journey time is not valid.");
        }

        TravelMode mode = TravelMode.from(request.mode())
                .orElseThrow(() -> new GeoBadRequestException("The journey has an unknown travel mode."));

        int stopCount = request.stopCount() == null ? 0 : Math.max(0, Math.min(99, request.stopCount()));

        String fuelType = null;
        String fuelLabel = null;
        Double fuelAmount = null;
        Double energyCost = null;
        String currency = null;

        if (mode.needsFuel() && request.fuelType() != null && !request.fuelType().isBlank()) {
            FuelType fuel = FuelType.from(request.fuelType())
                    .orElseThrow(() -> new GeoBadRequestException("The journey has an unknown fuel type."));
            fuelType = fuel.key();
            fuelLabel = fuel.label();
            fuelAmount = optional(request.fuelAmount(), "fuel use");
            energyCost = optional(request.energyCost(), "cost");
            currency = request.currency() == null || request.currency().isBlank()
                    ? "INR"
                    : request.currency().trim().toUpperCase(Locale.ROOT);
            if (!currency.matches("[A-Z]{3}")) {
                throw new GeoBadRequestException("The journey currency is not valid.");
            }
        }

        String startName = text(request.startName(), 160);
        if (startName.isEmpty()) startName = "Starting location";

        String payload = write(request.plan());
        if (payload.length() > MAX_PAYLOAD) {
            throw new GeoBadRequestException("This journey is too long to save. Use fewer stops and try again.");
        }

        return new Clean(
                text(request.title(), 160).isEmpty() ? startName + " → " + stopCount + " stops" : text(request.title(), 160),
                startName,
                text(request.destinations(), 1500),
                stopCount,
                round(distance, 1),
                round(duration, 1),
                mode.key(),
                mode.label(),
                fuelType,
                fuelLabel,
                fuelAmount,
                energyCost,
                currency,
                payload);
    }

    private static double value(Double value, String label) {
        if (value == null || value.isNaN() || value.isInfinite()) {
            throw new GeoBadRequestException("The journey " + label + " is missing.");
        }
        return value;
    }

    private static Double optional(Double value, String label) {
        if (value == null) return null;
        if (value.isNaN() || value.isInfinite() || value < 0 || value > 10_000_000) {
            throw new GeoBadRequestException("The journey " + label + " value is not valid.");
        }
        return round(value, 3);
    }

    private static String text(String value, int max) {
        if (value == null) return "";
        String trimmed = value.trim();
        return trimmed.length() <= max ? trimmed : trimmed.substring(0, max);
    }

    private static double round(double value, int places) {
        double factor = Math.pow(10, places);
        return Math.round(value * factor) / factor;
    }

    private String write(JsonNode plan) {
        try {
            return objectMapper.writeValueAsString(plan);
        } catch (JsonProcessingException failure) {
            throw new GeoBadRequestException("The journey could not be saved.");
        }
    }

    private JsonNode read(String payload) {
        try {
            return objectMapper.readTree(payload);
        } catch (JsonProcessingException failure) {
            throw new GeoNotFoundException("This saved journey could not be read.");
        }
    }

    /** Validated values, ready for the entity. */
    private record Clean(
            String title,
            String startName,
            String destinations,
            int stopCount,
            double distanceMeters,
            double durationSeconds,
            String mode,
            String modeLabel,
            String fuelType,
            String fuelLabel,
            Double fuelAmount,
            Double energyCost,
            String currency,
            String payload) {
    }
}
