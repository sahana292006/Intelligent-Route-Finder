package com.routefinder.geo;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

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

    public GeoController(
            GeocodingService geocodingService,
            RoutingService routingService,
            OptimizationService optimizationService) {
        this.geocodingService = geocodingService;
        this.routingService = routingService;
        this.optimizationService = optimizationService;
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
        return routingService.route(request == null ? null : request.stops());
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
}
