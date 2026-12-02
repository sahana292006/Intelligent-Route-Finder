package com.routefinder.error;

/**
 * Raised when sign-in uses an email address that has no registered account.
 * Kept separate from a wrong password so the client can show the right message.
 */
public class AccountNotFoundException extends RuntimeException {

    public AccountNotFoundException() {
        super("Account not found. Please register.");
    }
}
