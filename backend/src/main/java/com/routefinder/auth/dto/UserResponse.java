package com.routefinder.auth.dto;

import com.routefinder.user.User;

public record UserResponse(Long id, String fullName, String email, String phone) {

    public static UserResponse from(User user) {
        return new UserResponse(user.getId(), user.getFullName(), user.getEmail(), user.getPhone());
    }
}
