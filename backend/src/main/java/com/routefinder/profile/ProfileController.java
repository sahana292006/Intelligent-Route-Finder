package com.routefinder.profile;

import com.routefinder.auth.AuthService;
import com.routefinder.auth.dto.UserResponse;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/profile")
public class ProfileController {

    private final ProfileService profileService;
    private final AuthService authService;

    public ProfileController(ProfileService profileService, AuthService authService) {
        this.profileService = profileService;
        this.authService = authService;
    }

    @GetMapping
    public UserResponse profile(@AuthenticationPrincipal UserDetails principal) {
        return authService.currentUser(principal.getUsername());
    }

    @PutMapping
    public UserResponse update(@AuthenticationPrincipal UserDetails principal,
                               @Valid @RequestBody UpdateProfileRequest request) {
        return profileService.update(principal.getUsername(), request);
    }
}
