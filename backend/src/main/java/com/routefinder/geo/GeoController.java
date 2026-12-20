package com.routefinder.geo;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;

/**
 * Map lookups for the route planner. The browser only talks to this API, so the
 * third-party services are called server-side with a proper User-Agent, share
 * one rate limit across all users, and never see the visitor's IP or origin.
 */
@RestController
@RequestMapping("/api/geo")
public class GeoController {

    private final GeocodingService geocodingService;
    private final RoutingService routingService;
    private final OptimizationService optimizationService;
    private final JourneyService journeyService;
    private final ProfileHealth profileHealth;
    private final ConditionsService conditionsService;
    private final TomTomTrafficService tomTomTrafficService;

    public GeoController(
            GeocodingService geocodingService,
            RoutingService routingService,
            OptimizationService optimizationService,
            JourneyService journeyService,
            ProfileHealth profileHealth,
            ConditionsService conditionsService,
            TomTomTrafficService tomTomTrafficService) {
        this.geocodingService = geocodingService;
        this.routingService = routingService;
        this.optimizationService = optimizationService;
        this.journeyService = journeyService;
        this.profileHealth = profileHealth;
        this.conditionsService = conditionsService;
        this.tomTomTrafficService = tomTomTrafficService;
    }

    @GetMapping("/search")
    public List<PlaceSuggestion> search(@RequestParam("q") String query) {
        return geocodingService.search(query);
    }

    @GetMapping("/reverse")
    public PlaceResult reverse(@RequestParam("lat") double lat, @RequestParam("lon") double lon) {
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            throw new GeoBadRequestException("Those coordinates are out of range.");
        }
        return geocodingService.reverse(lat, lon);
    }

    @PostMapping("/route")
    public RouteResponse route(@RequestBody RouteRequest request) {
        if (request == null) throw new GeoBadRequestException("A route needs a starting location.");
        TravelMode mode = TravelMode.from(request.mode())
                .orElseThrow(() -> new GeoBadRequestException("Choose a valid travel mode."));
        return routingService.route(request.stops(), mode);
    }

    /**
     * Suggests a better visit order. The browser then asks {@code /route} for the
     * real road route in that order, so the map line, distance and travel time
     * always come from the routing engine.
     */
    @PostMapping("/optimize")
    public OptimizeResponse optimize(@RequestBody OptimizeRequest request) {
        return optimizationService.optimize(request);
    }

    /** The travel modes this server can route, with any recent profile failure. */
    @GetMapping("/modes")
    public ModeOptions modes() {
        List<ModeOptions.Option> options = new ArrayList<>();
        for (TravelMode mode : TravelMode.values()) {
            String reason = profileHealth.reason(mode);
            List<ModeOptions.Fuel> fuels = mode.fuels().stream()
                    .map(fuel -> new ModeOptions.Fuel(
                            fuel.key(),
                            fuel.label(),
                            fuel.efficiencyUnit(),
                            fuel.priceUnit(),
                            fuel.priceLabel()))
                    .toList();
            options.add(new ModeOptions.Option(
                    mode.key(),
                    mode.label(),
                    mode.profileLabel(),
                    mode.needsFuel(),
                    reason == null,
                    reason,
                    fuels));
        }
        return new ModeOptions(options);
    }

    /**
     * Recomputes the rest of a running journey from the driver's current position.
     * Completed stops are never sent, so they cannot return to the route.
     */
    @PostMapping("/journey/replan")
    public JourneyResponse replan(@RequestBody JourneyRequest request) {
        return journeyService.replan(request);
    }

    /**
     * Applies a simulated (or optional live) road condition, recalculates the
     * road route and, when asked, re-optimizes the remaining stop order.
     */
    @PostMapping("/conditions/apply")
    public ConditionsResponse applyConditions(@RequestBody ConditionsRequest request) {
        return conditionsService.apply(request);
    }

    /**
     * Optional TomTom live traffic check. Without a server-side free API key it
     * returns configured=false and makes no request.
     */
    @PostMapping("/traffic/live")
    public LiveTrafficResponse liveTraffic(@RequestBody LiveTrafficRequest request) {
        return tomTomTrafficService.check(request == null ? null : request.geometry());
    }
}
