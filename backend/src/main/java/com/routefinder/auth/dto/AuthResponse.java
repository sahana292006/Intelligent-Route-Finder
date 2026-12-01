package com.routefinder.auth.dto;

public record AuthResponse(String token, String tokenType, long expiresIn, UserResponse user) {
}
