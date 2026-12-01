package com.routefinder.error;

/** Raised when email/password do not match a known account. */
public class InvalidCredentialsException extends RuntimeException {

    public InvalidCredentialsException() {
        super("Incorrect email or password.");
    }
}
