package com.routefinder.geo;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Turns free-text place names into coordinates with Nominatim (OpenStreetMap).
 *
 * <p>This version of the planner serves Davanagere, Karnataka only, so every
 * lookup is confined to a bounding box around the city and results are checked
 * against the returned address. Places that exist but sit outside the box are
 * reported as out of area instead of being quietly snapped to something else.
 *
 * <p>Lookups only run when the user submits a field (or picks a suggestion) —
 * never per keystroke, which the Nominatim policy forbids. Results, including
 * "nothing here", are cached to keep repeat lookups instant and traffic low.
 */
@Service
public class GeocodingService {

    private static final Logger log = LoggerFactory.getLogger(GeocodingService.class);
    private static final int MAX_RESULTS = 5;
    private static final int MAX_CACHE_ENTRIES = 400;
    /** Matches the city name in either spelling used by OSM (Davanagere / Davangere). */
    private static final Pattern AREA_WORDS = Pattern.compile("davana?gere|davangere", Pattern.CASE_INSENSITIVE);
    private static final Pattern NAGAR_WORD = Pattern.compile("\\bnagar\\b", Pattern.CASE_INSENSITIVE);

    /**
     * OpenStreetMap spells several Davanagere localities differently from how
     * people type them. These are spelling aliases only: every coordinate still
     * comes from a fresh Nominatim lookup of the aliased name.
     */
    private static final Map<String, String> SPELLING_ALIASES = new LinkedHashMap<>();

    static {
        SPELLING_ALIASES.put("vinoba nagar", "Vinobanagara");
        SPELLING_ALIASES.put("vinobha nagar", "Vinobanagara");
        SPELLING_ALIASES.put("vinobanagar", "Vinobanagara");
        SPELLING_ALIASES.put("vinoba nagara", "Vinobanagara");
        SPELLING_ALIASES.put("ktj nagar", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("k t j nagar", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("ktj", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("k t jambanna nagar", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("k.t. jambanna nagar", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("nittuvalli", "Nituvalli");
        SPELLING_ALIASES.put("nitthuvalli", "Nituvalli");
        SPELLING_ALIASES.put("nittuvalli road", "Nituvalli Road");
        SPELLING_ALIASES.put("k b extension", "K.B. Extension");
        SPELLING_ALIASES.put("kb extension", "K.B. Extension");
    }

    private final OsmClient osmClient;
    private final GeoProperties properties;

    /** Small LRU cache: normalised query -> matches (possibly empty). */
    private final Map<String, List<PlaceResult>> cache = Collections.synchronizedMap(
            new LinkedHashMap<>(64, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, List<PlaceResult>> eldest) {
                    return size() > MAX_CACHE_ENTRIES;
                }
            });

    public GeocodingService(OsmClient osmClient, GeoProperties properties) {
        this.osmClient = osmClient;
        this.properties = properties;
    }

    /** Up to five ranked Davanagere matches for a place name or address. */
    public List<PlaceResult> search(String rawQuery) {
        String query = clean(rawQuery);
        if (query.length() < 2) {
            throw new GeoBadRequestException("Enter at least two characters of a place name.");
        }
        if (query.length() > 160) {
            throw new GeoBadRequestException("That place name is too long. Please shorten it.");
        }

        String key = query.toLowerCase(Locale.ROOT);
        List<PlaceResult> cached = cache.get(key);
        if (cached != null) {
            return cached;
        }

        for (String variant : variantsOf(query)) {
            List<PlaceResult> found = boundedSearch(variant);
            if (!found.isEmpty()) {
                List<PlaceResult> immutable = List.copyOf(found);
                cache.put(key, immutable);
                log.info("Geocoded '{}' as '{}' -> {} Davanagere match(es)", query, variant, immutable.size());
                return immutable;
            }
        }

        // Nothing in Davanagere. Find out whether the place exists elsewhere so
        // the user gets "not supported here" rather than a vague "not found".
        List<PlaceResult> elsewhere = unboundedSearch(query);
        if (!elsewhere.isEmpty()) {
            log.info("Geocoded '{}' outside the supported area: {}", query, elsewhere.get(0).label());
            throw new GeoOutOfAreaException(
                    "“" + shorten(elsewhere.get(0).label()) + "” is outside " + areaName()
                            + ". This version of the planner only supports " + areaName()
                            + " — please enter a place inside the city.");
        }

        throw new GeoNotFoundException(
                "We couldn't find “" + query + "” in " + areaName()
                        + ". Check the spelling, or pick one of the suggested localities.");
    }

    /** Names the place at a coordinate, used by "Use My Current Location". */
    public PlaceResult reverse(double lat, double lon) {
        String url = properties.getGeocodeUrl()
                + "/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=en"
                + "&lat=" + lat + "&lon=" + lon;

        JsonNode root = osmClient.getJson(url, "address lookup", Map.of("Accept-Language", "en"));
        if (root.hasNonNull("error") || !root.hasNonNull("lat")) {
            throw new GeoNotFoundException("We couldn't name this location. You can type the address instead.");
        }

        Double resultLat = number(root, "lat");
        Double resultLon = number(root, "lon");
        String label = text(root, "display_name");
        if (resultLat == null || resultLon == null || label.isBlank()) {
            throw new GeoNotFoundException("We couldn't name this location. You can type the address instead.");
        }

        if (!isInArea(root) || !insideAreaBox(resultLat, resultLon)) {
            throw new GeoOutOfAreaException(
                    "Your device is at “" + shorten(label) + "”, which is outside " + areaName()
                            + ". This version of the planner only supports " + areaName()
                            + " — please type your starting location.");
        }

        String name = text(root, "name");
        return new PlaceResult(name.isBlank() ? label : name, label, resultLat, resultLon);
    }

    /* ---------------- lookups ---------------- */

    /** Searches inside the Davanagere bounding box only. */
    private List<PlaceResult> boundedSearch(String query) {
        String url = properties.getGeocodeUrl()
                + "/search?format=jsonv2&limit=" + MAX_RESULTS
                + "&addressdetails=1&accept-language=en"
                + "&countrycodes=in&viewbox=" + properties.getAreaViewbox() + "&bounded=1"
                + "&q=" + OsmClient.encode(query);

        return parsePlaces(osmClient.getJson(url, "address lookup", Map.of("Accept-Language", "en")), true);
    }

    /** Same query without the box, used only to explain an out-of-area place. */
    private List<PlaceResult> unboundedSearch(String query) {
        String url = properties.getGeocodeUrl()
                + "/search?format=jsonv2&limit=3&addressdetails=1&accept-language=en"
                + "&countrycodes=in&q=" + OsmClient.encode(query);

        return parsePlaces(osmClient.getJson(url, "address lookup", Map.of("Accept-Language", "en")), false);
    }

    private List<PlaceResult> parsePlaces(JsonNode root, boolean requireArea) {
        if (!root.isArray()) {
            return List.of();
        }

        List<PlaceResult> results = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (JsonNode node : root) {
            Double lat = number(node, "lat");
            Double lon = number(node, "lon");
            String label = text(node, "display_name");
            if (lat == null || lon == null || label.isBlank()) continue;
            if (requireArea && (!isInArea(node) || !insideAreaBox(lat, lon))) continue;

            String name = text(node, "name");
            String dedupeKey = lat + "," + lon;
            if (!seen.add(dedupeKey)) continue;

            results.add(new PlaceResult(name.isBlank() ? label : name, label, lat, lon));
        }
        return results;
    }

    /**
     * The typed text plus at most two spelling variants, so a Davanagere
     * locality still resolves when the user writes it the way people say it.
     */
    private static List<String> variantsOf(String query) {
        Set<String> variants = new LinkedHashSet<>();
        variants.add(query);

        String alias = SPELLING_ALIASES.get(query.toLowerCase(Locale.ROOT));
        if (alias != null) {
            variants.add(alias);
        }

        String nagara = NAGAR_WORD.matcher(query).replaceAll("Nagara");
        if (!nagara.equals(query)) {
            variants.add(nagara);
        }

        return variants.stream().limit(3).toList();
    }

    /** True when Nominatim says the place is in Davanagere (city, taluk or district). */
    private static boolean isInArea(JsonNode node) {
        if (AREA_WORDS.matcher(text(node, "display_name")).find()) {
            return true;
        }
        JsonNode address = node.path("address");
        if (!address.isObject()) {
            return false;
        }
        for (JsonNode value : address) {
            if (value.isTextual() && AREA_WORDS.matcher(value.asText()).find()) {
                return true;
            }
        }
        return false;
    }

    private boolean insideAreaBox(double lat, double lon) {
        double[] box = properties.getAreaBounds();
        return lat >= box[0] && lat <= box[1] && lon >= box[2] && lon <= box[3];
    }

    private String areaName() {
        return properties.getAreaName();
    }

    /** First two comma-separated parts of an OSM label: enough to name a place. */
    private static String shorten(String label) {
        String[] parts = label.split(",");
        if (parts.length <= 2) return label;
        return (parts[0].trim() + ", " + parts[1].trim());
    }

    private static String clean(String rawQuery) {
        return rawQuery == null ? "" : rawQuery.trim().replaceAll("\\s+", " ");
    }

    private static Double number(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull()) return null;
        try {
            return Double.parseDouble(value.asText());
        } catch (NumberFormatException invalid) {
            return null;
        }
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? "" : value.asText("");
    }
}
