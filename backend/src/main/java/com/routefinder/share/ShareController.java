package com.routefinder.share;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Read-only route sharing.
 *
 * <p>Creating a link needs a signed-in user; reading one does not, so a friend can
 * open it. The read endpoint only returns the sanitised view.
 */
@RestController
public class ShareController {

    private final ShareService shareService;

    public ShareController(ShareService shareService) {
        this.shareService = shareService;
    }

    @PostMapping("/api/routes/share")
    public SharedRouteResponse create(@AuthenticationPrincipal UserDetails principal,
                                      @RequestBody SharedRouteView route) {
        return shareService.create(principal.getUsername(), route);
    }

    @GetMapping("/api/shared/{token}")
    public SharedRouteResponse read(@PathVariable String token) {
        return shareService.read(token);
    }
}
