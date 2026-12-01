package com.routefinder.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.Optional;

/**
 * Issues and validates stateless JWT access tokens.
 * The token subject is the user's email address; the signature uses HMAC-SHA-256.
 */
@Service
public class JwtService {

    private final SecretKey signingKey;
    private final String issuer;
    private final long sessionTtlMs;
    private final long rememberMeTtlMs;

    public JwtService(
            @Value("${app.jwt.secret}") String secret,
            @Value("${app.jwt.issuer}") String issuer,
            @Value("${app.jwt.session-ttl-ms}") long sessionTtlMs,
            @Value("${app.jwt.remember-me-ttl-ms}") long rememberMeTtlMs) {
        if (secret.getBytes(StandardCharsets.UTF_8).length < 32) {
            throw new IllegalStateException("JWT secret must be at least 32 bytes long.");
        }
        this.signingKey = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.issuer = issuer;
        this.sessionTtlMs = sessionTtlMs;
        this.rememberMeTtlMs = rememberMeTtlMs;
    }

    public String issueToken(String email, boolean rememberMe) {
        Instant now = Instant.now();
        long ttl = rememberMe ? rememberMeTtlMs : sessionTtlMs;
        return Jwts.builder()
                .subject(email)
                .issuer(issuer)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusMillis(ttl)))
                .signWith(signingKey, Jwts.SIG.HS256)
                .compact();
    }

    public long ttlSeconds(boolean rememberMe) {
        return (rememberMe ? rememberMeTtlMs : sessionTtlMs) / 1000;
    }

    /** Returns the subject (email) for a valid, unexpired token. */
    public Optional<String> extractSubject(String token) {
        try {
            Claims claims = Jwts.parser()
                    .verifyWith(signingKey)
                    .requireIssuer(issuer)
                    .build()
                    .parseSignedClaims(token)
                    .getPayload();
            return Optional.ofNullable(claims.getSubject());
        } catch (JwtException | IllegalArgumentException ex) {
            return Optional.empty();
        }
    }
}
