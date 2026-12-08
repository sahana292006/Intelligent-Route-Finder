package com.routefinder.geo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * Prefix suggestions for Davanagere place names.
 *
 * <p>Why this exists: the geocoder behind this app (Nominatim) only matches whole
 * words. Measured directly, "V", "Vi", "Vin", "Vino" and "Vinob" all return zero
 * results in Davanagere — there is no prefix search at all. Typing the first few
 * letters of a locality is exactly how people search, so the app keeps a list of
 * the real locality names to offer while typing.
 *
 * <p>That list ({@code davanagere-places.json}) is generated from OpenStreetMap's
 * official map API by {@code backend/scripts/fetch-davanagere-places.mjs}. It holds
 * <em>names only</em>. A suggestion therefore has no coordinates: when the user
 * picks one, the geocoder resolves that name and its coordinates are used. That is
 * deliberate — OSM contains a "K.T. Jambanna Nagara" node about 10 km from the real
 * area, and a stored coordinate would put a marker in the wrong place.
 */
@Component
public class LocalPlaceIndex {

    private static final Logger log = LoggerFactory.getLogger(LocalPlaceIndex.class);
    private static final int MAX_SUGGESTIONS = 6;
    private static final String AREA_SUFFIX = ", Davanagere, Karnataka";

    record Entry(String name, String place) {
    }

    private final ObjectMapper objectMapper;
    private final List<Entry> entries = new ArrayList<>();

    public LocalPlaceIndex(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @PostConstruct
    void load() {
        try (InputStream stream = new ClassPathResource("davanagere-places.json").getInputStream()) {
            JsonNode root = objectMapper.readTree(stream);
            for (JsonNode node : root.path("places")) {
                String name = node.path("name").asText("").trim();
                if (name.isEmpty()) continue;
                entries.add(new Entry(name, node.path("place").asText("place")));
            }
            log.info("Loaded {} Davanagere place names for prefix suggestions", entries.size());
        } catch (IOException missing) {
            // Without the index only the geocoder runs, which is still correct —
            // just without suggestions for the first letters of a name.
            log.warn("Place-name index unavailable: {}", missing.getMessage());
        }
    }

    /**
     * Names starting with the typed letters. Neighbourhoods come before villages
     * so a city locality outranks a same-named village on the outskirts.
     */
    public List<PlaceSuggestion> suggest(String rawPrefix) {
        String prefix = compact(rawPrefix);
        if (prefix.isEmpty() || prefix.length() > 40) return List.of();

        List<Entry> matched = new ArrayList<>();
        for (Entry entry : entries) {
            // Compared without spaces or punctuation, so "k t jambanna" matches
            // OSM's "K.T. Jambanna Nagara" and "vinoba nagar" matches "Vinobanagara".
            if (compact(entry.name()).startsWith(prefix)) matched.add(entry);
        }
        matched.sort(Comparator.comparingInt((Entry entry) -> rank(entry.place()))
                .thenComparing(Entry::name));

        List<PlaceSuggestion> suggestions = new ArrayList<>();
        for (Entry entry : matched) {
            if (suggestions.size() >= MAX_SUGGESTIONS) break;
            suggestions.add(PlaceSuggestion.unresolved(entry.name(), entry.name() + AREA_SUFFIX));
        }
        return suggestions;
    }

    /** Lowercase letters and digits only, for tolerant name comparisons. */
    private static String compact(String value) {
        return value == null ? "" : value.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]", "");
    }

    /** Suburbs and neighbourhoods first, then localities, then villages. */
    private static int rank(String place) {
        return switch (place) {
            case "suburb", "quarter", "city_district", "neighbourhood" -> 0;
            case "locality", "district" -> 1;
            case "town", "city" -> 2;
            default -> 3;
        };
    }
}
