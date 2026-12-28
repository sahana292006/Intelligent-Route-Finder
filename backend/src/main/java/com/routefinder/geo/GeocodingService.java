package com.routefinder.geo;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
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
 * <p>Coordinates always come from the geocoder — nothing here is a stored or
 * invented position. The planner serves Davanagere, Karnataka first: a search is
 * tried inside a bounding box around the city, and only a place that does not
 * exist there falls back to a country-wide lookup. Those out-of-area results are
 * returned with {@code inArea = false} so the browser can say so plainly instead
 * of pretending they are in Davanagere.
 *
 * <p>Lookups only run when the user pauses typing or submits a field — never per
 * keystroke, which the Nominatim policy forbids. Results, including "nothing
 * here", are cached to keep repeat lookups instant and traffic low.
 */
@Service
public class GeocodingService {

    private static final Logger log = LoggerFactory.getLogger(GeocodingService.class);
    /** Matches offered to the browser. */
    private static final int MAX_RESULTS = 6;
    /** A road farther than this from the device does not name its position. */
    private static final double MAX_NEARBY_ROAD_METRES = 150;
    /** A named place farther than this from the device does not name its position. */
    private static final double MAX_NEARBY_PLACE_METRES = 400;
    /** OSM place kinds that name the area a device is in (never a city or country). */
    private static final Set<String> NEARBY_PLACE_TYPES = Set.of(
            "neighbourhood", "quarter", "hamlet", "locality", "village", "town", "suburb");
    /** Matches asked of Nominatim before ranking, so ranking can see real options. */
    private static final int FETCH_LIMIT = 10;
    private static final int MAX_CACHE_ENTRIES = 400;
    /** Matches the city name in either spelling used by OSM (Davanagere / Davangere). */
    private static final Pattern AREA_WORDS = Pattern.compile("davana?gere|davangere", Pattern.CASE_INSENSITIVE);
    private static final Pattern NAGAR_WORD = Pattern.compile("\\bnagar\\b", Pattern.CASE_INSENSITIVE);
    /** Address parts that are not part of the place name (state, country, PIN). */
    private static final Pattern NON_LOCAL_PART = Pattern.compile(
            "^(india|karnataka|karnataka state|.*\\b\\d{6}\\b.*)$", Pattern.CASE_INSENSITIVE);
    /** A trailing "Davanagere / Karnataka / India" typed without commas. */
    private static final Pattern TRAILING_AREA = Pattern.compile(
            "(?i)[\\s,]+(davana?gere|karnataka|india)\\s*$");

    /**
     * OpenStreetMap spells several Davanagere localities differently from how
     * people type them ("Vinoba Nagar" is "Vinobanagara" in OSM, "KTJ Nagar" is
     * "K.T. Jambanna Nagara", "MCC A Block" is "M.C. Colony \"A\" Block").
     *
     * <p>These are spelling aliases only: every coordinate still comes from a
     * fresh Nominatim lookup of the aliased name, and an alias is used only when
     * the typed name matches it exactly.
     */
    private static final Map<String, String> SPELLING_ALIASES = new LinkedHashMap<>();

    static {
        SPELLING_ALIASES.put("vinoba nagar", "Vinobanagara");
        SPELLING_ALIASES.put("vinobha nagar", "Vinobanagara");
        SPELLING_ALIASES.put("vinobanagar", "Vinobanagara");
        SPELLING_ALIASES.put("vinoba nagara", "Vinobanagara");
        SPELLING_ALIASES.put("vinobanagara", "Vinobanagara");
        SPELLING_ALIASES.put("ktj nagar", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("ktj", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("k t j nagar", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("k t jambanna nagar", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("k.t. jambanna nagar", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("gandhi nagar", "K.T. Jambanna Nagara");
        SPELLING_ALIASES.put("nittuvalli", "Nituvalli");
        SPELLING_ALIASES.put("nitthuvalli", "Nituvalli");
        SPELLING_ALIASES.put("nittuvalli road", "Nituvalli Road");
        SPELLING_ALIASES.put("nituvalli", "Nituvalli");
        SPELLING_ALIASES.put("shamanur", "Shamanuru");
        SPELLING_ALIASES.put("shamanuru", "Shamanuru");
        SPELLING_ALIASES.put("mcc a block", "M.C. Colony \"A\" Block");
        SPELLING_ALIASES.put("mcc block a", "M.C. Colony \"A\" Block");
        SPELLING_ALIASES.put("m c c a block", "M.C. Colony \"A\" Block");
        SPELLING_ALIASES.put("mcc b block", "M.C. Colony \"B\" Block");
        SPELLING_ALIASES.put("mcc block b", "M.C. Colony \"B\" Block");
        SPELLING_ALIASES.put("m c c b block", "M.C. Colony \"B\" Block");
        SPELLING_ALIASES.put("k b extension", "K.B. Extension");
        SPELLING_ALIASES.put("kb extension", "K.B. Extension");
    }

    private final OsmClient osmClient;
    private final GeoProperties properties;
    private final LocalPlaceIndex placeIndex;

    /** Small LRU cache: normalised query -> matches (possibly empty). */
    private final Map<String, List<PlaceSuggestion>> cache = Collections.synchronizedMap(
            new LinkedHashMap<>(64, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, List<PlaceSuggestion>> eldest) {
                    return size() > MAX_CACHE_ENTRIES;
                }
            });

    public GeocodingService(OsmClient osmClient, GeoProperties properties, LocalPlaceIndex placeIndex) {
        this.osmClient = osmClient;
        this.properties = properties;
        this.placeIndex = placeIndex;
    }

    /**
     * Ranked matches for a place name or address. Davanagere results come first;
     * a name that only exists elsewhere is still returned, flagged as out of area.
     */
    public List<PlaceSuggestion> search(String rawQuery) {
        String query = clean(rawQuery);
        if (query.isEmpty()) {
            throw new GeoBadRequestException("Type a place name to search.");
        }
        if (query.length() > 160) {
            throw new GeoBadRequestException("That place name is too long. Please shorten it.");
        }

        String key = query.toLowerCase(Locale.ROOT);
        List<PlaceSuggestion> cached = cache.get(key);
        if (cached != null) {
            return cached;
        }

        // Real Davanagere place names that start with what was typed. These carry
        // no coordinates yet: the browser resolves the chosen one with the geocoder.
        List<PlaceSuggestion> prefixMatches = placeIndex.suggest(query);

        // The geocoder matches whole words only, so one or two letters would come
        // back empty. Answer those from the name index instead.
        if (query.length() < 3) {
            if (prefixMatches.isEmpty()) {
                throw new GeoNotFoundException(
                        "No Davanagere place starts with “" + query + "”. "
                                + "Type a couple more letters, or the full locality name.");
            }
            cache.put(key, prefixMatches);
            log.info("Prefix '{}' -> {} name suggestion(s)", query, prefixMatches.size());
            return prefixMatches;
        }

        List<PlaceResult> local = List.of();
        for (String variant : variantsOf(query)) {
            List<PlaceResult> found = boundedSearch(variant);
            if (!found.isEmpty()) {
                local = limit(rank(found, query, variant));
                log.info("Geocoded '{}' as '{}' -> {} match(es) in {}", query, variant, local.size(), areaName());
                break;
            }
        }

        // A Davanagere locality named by the typed letters outranks a bank, shop or
        // road that merely shares the same words, and stops a partial word from
        // falling through to same-named places hundreds of kilometres away.
        List<PlaceSuggestion> merged = merge(prefixMatches, local, query);
        if (!merged.isEmpty()) {
            cache.put(key, merged);
            return merged;
        }

        // Nothing here at all. Look country-wide, but keep the results flagged and
        // clearly labelled so the user chooses a different city knowingly.
        List<PlaceResult> elsewhere = unboundedSearch(query);
        if (!elsewhere.isEmpty()) {
            List<PlaceSuggestion> answer = suggestionsOf(limit(rank(elsewhere, query, query)));
            cache.put(key, answer);
            log.info("Geocoded '{}' outside {}: {}", query, areaName(), answer.get(0).label());
            return answer;
        }

        throw new GeoNotFoundException(
                "We couldn't find “" + query + "” anywhere in India. Check the spelling, or add the city name.");
    }

    /**
     * Combines the name index with geocoder results: one row per place, a geocoded
     * place replacing a same-named suggestion (so real coordinates always win), and
     * names that start with what was typed ahead of places that merely contain it.
     */
    private static List<PlaceSuggestion> merge(
            List<PlaceSuggestion> prefixMatches, List<PlaceResult> local, String typed) {
        Map<String, PlaceSuggestion> byName = new LinkedHashMap<>();
        for (PlaceSuggestion suggestion : prefixMatches) {
            byName.put(compact(suggestion.name()), suggestion);
        }
        for (PlaceResult place : local) {
            byName.put(compact(place.name()), PlaceSuggestion.of(place));
        }

        List<PlaceSuggestion> ordered = new ArrayList<>(byName.values());
        String typedCompact = compact(typed);
        // An exact name match first ("Davanagere" before "Davanagere Industrial
        // Estate"), then names that start with the typed text, then the rest.
        ordered.sort(Comparator.comparingInt(suggestion -> {
            String name = compact(suggestion.name());
            if (name.equals(typedCompact)) return 0;
            return name.startsWith(typedCompact) ? 1 : 2;
        }));

        return List.copyOf(ordered.size() > MAX_RESULTS ? ordered.subList(0, MAX_RESULTS) : ordered);
    }

    private static List<PlaceSuggestion> suggestionsOf(List<PlaceResult> places) {
        List<PlaceSuggestion> suggestions = new ArrayList<>(places.size());
        for (PlaceResult place : places) {
            suggestions.add(PlaceSuggestion.of(place));
        }
        return List.copyOf(suggestions);
    }

    /**
     * Names the place at a coordinate, used by "Use My Current Location".
     *
     * <p>A single Nominatim answer is not trusted for the area name. At road level
     * (zoom 16) Nominatim names the nearest road but fills the suburb from the
     * nearest place=suburb node, which can be almost a kilometre away and hide the
     * layout that actually contains the device (for example "K.T. Jambanna Nagara"
     * instead of "Anjaneya Layout"). So a second lookup (zoom 15) asks for the
     * nearest named place, and both names are accepted only when their own OSM
     * position is close to the device: the road within {@value #MAX_NEARBY_ROAD_METRES}
     * metres and the place within {@value #MAX_NEARBY_PLACE_METRES} metres. The label
     * is then built from the real road, the nearest place, city and state.
     *
     * <p>When no near place is found the structured address from the road lookup is
     * used as before, so a location is never given a guessed or invented name. The
     * returned coordinates are always the caller's own device coordinates, not the
     * nearby OSM object's position, so the route starts exactly where the device is.
     */
    public PlaceResult reverse(double lat, double lon) {
        String baseUrl = properties.getGeocodeUrl()
                + "/reverse?format=jsonv2&addressdetails=1&accept-language=en"
                + "&lat=" + lat + "&lon=" + lon;

        JsonNode root = osmClient.getJson(baseUrl + "&zoom=16", "address lookup", Map.of("Accept-Language", "en"));
        if (root.hasNonNull("error") || !root.hasNonNull("lat")) {
            throw new GeoNotFoundException("We couldn't name this location. You can type the address instead.");
        }

        JsonNode nearestPlace = nearestPlace(baseUrl, lat, lon);
        String label = reverseLabel(root, nearestPlace, lat, lon);
        if (label.isBlank()) {
            throw new GeoNotFoundException("We couldn't name this location. You can type the address instead.");
        }

        // The device position is authoritative for routing, so the address is
        // returned even outside the city — with inArea telling the browser that
        // this is not a Davanagere address.
        boolean inArea = insideAreaBox(lat, lon) || mentionsArea(root);
        String name = reverseName(root, label);
        return new PlaceResult(name, label, lat, lon, inArea);
    }

    /**
     * The nearest named OSM place (locality, neighbourhood, suburb...) that sits
     * close to the device. Returns null when the lookup fails or the nearest place
     * is too far away to name this spot, so the caller can fall back safely.
     */
    private JsonNode nearestPlace(String baseUrl, double lat, double lon) {
        try {
            JsonNode candidate = osmClient.getJson(
                    baseUrl + "&zoom=15", "address lookup", Map.of("Accept-Language", "en"));
            if (candidate.hasNonNull("error") || !candidate.hasNonNull("lat")) {
                return null;
            }
            if (!"place".equals(text(candidate, "category")))
                return null;
            if (!NEARBY_PLACE_TYPES.contains(text(candidate, "type")))
                return null;
            if (text(candidate, "name").isBlank()) {
                return null;
            }
            Double placeLat = number(candidate, "lat");
            Double placeLon = number(candidate, "lon");
            if (placeLat == null || placeLon == null) {
                return null;
            }
            if (metresBetween(lat, lon, placeLat, placeLon) > MAX_NEARBY_PLACE_METRES) {
                return null;
            }
            return candidate;
        } catch (GeoServiceException unavailable) {
            log.warn("Nearest place lookup failed; using the road-level address only");
            return null;
        }
    }

    /**
     * Readable place label: the nearby road (when Nominatim matched one close to
     * the device), the nearest named place, city and state, without duplicates.
     * Without a nearby place the structured address of the road lookup is used.
     */
    private static String reverseLabel(JsonNode root, JsonNode nearestPlace, double lat, double lon) {
        List<String> parts = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();

        addPart(parts, seen, nearbyRoad(root, lat, lon));

        String chosenPlace = nearestPlace == null ? "" : text(nearestPlace, "name").trim();
        addPart(parts, seen, chosenPlace);

        JsonNode address = root.path("address");
        if (address.isObject()) {
            // The nearer place replaces the suburb that Nominatim attached to the
            // road, so a distant suburb is never shown as the device's area.
            if (chosenPlace.isEmpty()) {
                for (String field : List.of(
                        "neighbourhood", "quarter", "suburb", "hamlet", "village", "town", "locality")) {
                    addPart(parts, seen, text(address, field).trim());
                }
            }
            for (String field : List.of("city", "state_district", "state")) {
                addPart(parts, seen, text(address, field).trim());
            }
            if (!parts.isEmpty()) {
                return String.join(", ", parts);
            }
        }

        // Older or unusual responses may carry only display_name. Keep it as-is;
        // it is real OpenStreetMap data, not an invented address.
        return text(root, "display_name").trim();
    }

    /** The road named by the road-level lookup, only when it lies next to the device. */
    private static String nearbyRoad(JsonNode root, double lat, double lon) {
        if (!"highway".equals(text(root, "category"))) return "";
        String road = text(root, "name").trim();
        Double roadLat = number(root, "lat");
        Double roadLon = number(root, "lon");
        if (road.isEmpty() || roadLat == null || roadLon == null) return "";
        return metresBetween(lat, lon, roadLat, roadLon) <= MAX_NEARBY_ROAD_METRES ? road : "";
    }

    private static void addPart(List<String> parts, Set<String> seen, String value) {
        if (!value.isEmpty() && seen.add(compact(value))) {
            parts.add(value);
        }
    }

    /** Great-circle distance in metres between two coordinates. */
    private static double metresBetween(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(a)));
    }

    /** Short name for the place: the first locality part of the label. */
    private static String reverseName(JsonNode root, String label) {
        String first = label.split(",")[0].trim();
        if (!first.isEmpty()) return first;
        String name = text(root, "name").trim();
        return name.isEmpty() ? label : name;
    }

    /* ---------------- lookups ---------------- */

    /** Searches inside the Davanagere bounding box only. */
    private List<PlaceResult> boundedSearch(String query) {
        String url = properties.getGeocodeUrl()
                + "/search?format=jsonv2&limit=" + FETCH_LIMIT
                + "&addressdetails=1&accept-language=en"
                + "&countrycodes=in&viewbox=" + properties.getAreaViewbox() + "&bounded=1"
                + "&q=" + OsmClient.encode(qualify(query));

        return parsePlaces(osmClient.getJson(url, "address lookup", Map.of("Accept-Language", "en")));
    }

    /**
     * Adds the supported city and country to the lookup text unless the caller
     * already typed them. A bare "Vinoba Nagar" then competes with every other
     * Vinoba Nagar in India, and the Davanagere one wins.
     */
    private String qualify(String query) {
        if (AREA_WORDS.matcher(query).find()) {
            return query;
        }
        return query + ", " + areaName() + ", India";
    }

    /**
     * Orders Nominatim's matches so a locality whose own name equals (or starts
     * with) the searched name comes before a street or shop that merely mentions
     * the same words. The order is otherwise kept stable.
     */
    private static List<PlaceResult> rank(List<PlaceResult> places, String typed, String variant) {
        List<PlaceResult> ranked = new ArrayList<>(places);
        ranked.sort(Comparator.comparingInt(place -> relevance(place, typed, variant)));
        return ranked;
    }

    private static List<PlaceResult> limit(List<PlaceResult> places) {
        return List.copyOf(places.size() > MAX_RESULTS ? places.subList(0, MAX_RESULTS) : places);
    }

    private static int relevance(PlaceResult place, String typed, String variant) {
        String placeName = compact(place.name());
        String searchedName = compact(variant);
        String label = place.label().toLowerCase(Locale.ROOT);

        int score = 0;
        if (!searchedName.isEmpty() && placeName.equals(searchedName)) {
            score -= 80;
        } else if (!searchedName.isEmpty()
                && (placeName.startsWith(searchedName) || searchedName.startsWith(placeName))) {
            score -= 55;
        } else if (!searchedName.isEmpty() && compact(label).contains(searchedName)) {
            score -= 25;
        }

        // Every meaningful word the user typed should appear in the match.
        for (String token : typed.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+")) {
            if (token.length() < 3) continue;
            if (label.contains(token)) score -= 8;
            else score += 14;
        }

        // Prefer results the city itself owns.
        if (label.contains("davanagere") || label.contains("davangere")) {
            score -= 12;
        }
        // A named place beats a road or shop when both are equally relevant.
        if (place.name() != null && !place.name().isBlank()) {
            score -= 4;
        }
        return score;
    }

    /** Lowercase letters and digits only, for tolerant name comparisons. */
    private static String compact(String value) {
        return value == null ? "" : value.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]", "");
    }

    /** Same query without the box, used when the place is not in Davanagere. */
    private List<PlaceResult> unboundedSearch(String query) {
        String url = properties.getGeocodeUrl()
                + "/search?format=jsonv2&limit=" + FETCH_LIMIT + "&addressdetails=1&accept-language=en"
                + "&countrycodes=in&q=" + OsmClient.encode(query);

        return parsePlaces(osmClient.getJson(url, "address lookup", Map.of("Accept-Language", "en")));
    }

    private List<PlaceResult> parsePlaces(JsonNode root) {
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

            String dedupeKey = lat + "," + lon;
            if (!seen.add(dedupeKey)) continue;

            String name = text(node, "name");
            results.add(new PlaceResult(
                    name.isBlank() ? label : name,
                    label,
                    lat,
                    lon,
                    insideAreaBox(lat, lon) || mentionsArea(node)));
        }
        return results;
    }

    /**
     * The place name (without the trailing city/state/country) plus its spelling
     * variants, so a Davanagere locality resolves whether the user types
     * "Vinoba Nagar" or "Vinoba Nagar, Davanagere, Karnataka, India".
     */
    private static List<String> variantsOf(String query) {
        String core = coreOf(query);
        Set<String> variants = new LinkedHashSet<>();

        // The alias is OpenStreetMap's own spelling of the locality, so it is
        // tried before the literal text, which may also name a shop or street.
        String alias = SPELLING_ALIASES.get(core.toLowerCase(Locale.ROOT));
        if (alias != null) {
            variants.add(alias);
        }
        variants.add(core);

        String nagara = NAGAR_WORD.matcher(core).replaceAll("Nagara");
        if (!nagara.equals(core)) {
            variants.add(nagara);
        }

        // Keep the full address as a last resort for house-number lookups.
        variants.add(query);
        return variants.stream().limit(4).toList();
    }

    /**
     * Drops the trailing "Davanagere / Karnataka / India / PIN" parts people paste
     * into a search box, leaving the actual place name to look up.
     */
    private static String coreOf(String query) {
        String trimmedQuery = query;
        while (true) {
            String next = TRAILING_AREA.matcher(trimmedQuery).replaceFirst("").trim();
            if (next.equals(trimmedQuery) || next.isEmpty()) break;
            trimmedQuery = next;
        }

        String[] parts = trimmedQuery.split(",");
        if (parts.length == 1) {
            return trimmedQuery;
        }

        List<String> kept = new ArrayList<>();
        for (String part : parts) {
            String trimmed = part.trim();
            if (trimmed.isEmpty()) continue;
            if (AREA_WORDS.matcher(trimmed).find() || NON_LOCAL_PART.matcher(trimmed).matches()) {
                break;
            }
            kept.add(trimmed);
        }
        return kept.isEmpty() ? query : String.join(", ", kept);
    }

    /** True when Nominatim's address mentions Davanagere (city, taluk or district). */
    private static boolean mentionsArea(JsonNode node) {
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
