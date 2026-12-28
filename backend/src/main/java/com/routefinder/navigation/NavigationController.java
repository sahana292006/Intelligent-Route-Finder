package com.routefinder.navigation;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Live navigation routes for the delivery screen.
 *
 * <p>Both endpoints use the same service. The difference is intent, which is
 * shown in the logs and keeps the two calls separate for future limits:
 * {@code /route} starts navigation, {@code /reroute} replaces the route from the
 * driver's current position after they left it.
 */
@RestController
@RequestMapping("/api/navigation")
public class NavigationController {

    private final NavigationService navigationService;

    public NavigationController(NavigationService navigationService) {
        this.navigationService = navigationService;
    }

    /** Start of navigation: current position plus every open stop, in order. */
    @PostMapping("/route")
    public NavigationResponse route(@RequestBody NavigationRequest request) {
        return navigationService.route(request);
    }

    /** A reroute keeps only the stops that are still open, in their optimized order. */
    @PostMapping("/reroute")
    public NavigationResponse reroute(@RequestBody NavigationRequest request) {
        return navigationService.route(request);
    }
}
