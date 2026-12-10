package com.routefinder.auth.dto;

import com.routefinder.user.User;

/**
 * The account as the client may see it. The saved vehicle preference is
 * included so the planner can prefill the user's own values.
 */
public record UserResponse(
        Long id,
        String fullName,
        String email,
        String phone,
        String defaultMode,
        String defaultFuel,
        Double defaultEfficiency,
        Double defaultPrice) {

    public static UserResponse from(User user) {
        return new UserResponse(
                user.getId(),
                user.getFullName(),
                user.getEmail(),
                user.getPhone(),
                user.getDefaultMode(),
                user.getDefaultFuel(),
                user.getDefaultEfficiency(),
                user.getDefaultPrice());
    }
}
