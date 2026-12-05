package com.routefinder.profile;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Editable profile fields. The email is the account identifier and stays read-only,
 * and no other account detail is accepted here.
 */
public record UpdateProfileRequest(

        @NotBlank(message = "Full name is required.")
        @Size(min = 2, max = 80, message = "Full name must be between 2 and 80 characters.")
        String fullName,

        @Size(max = 32, message = "Phone number must be 32 characters or fewer.")
        @Pattern(regexp = "^$|^[+()\\-\\s0-9]{6,32}$", message = "Enter a valid phone number.")
        String phone) {
}
