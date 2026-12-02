package com.routefinder.error;

/** Raised when the email exists but the supplied password does not match. */
public class InvalidPasswordException extends RuntimeException {

    public InvalidPasswordException() {
        super("Incorrect password.");
    }
}
