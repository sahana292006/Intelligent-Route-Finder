package com.routefinder.share;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Lob;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * A read-only copy of one optimized route, reachable by a random token.
 *
 * <p>The stored payload is the sanitised {@link SharedRouteView}: it contains
 * places, the route line, totals and the vehicle choice, and no driver name,
 * phone number, email address or account id.
 */
@Entity
@Table(name = "shared_routes")
public class SharedRoute {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 36)
    private String token;

    @Column(name = "owner_id", nullable = false)
    private Long ownerId;

    @Lob
    @Column(nullable = false)
    private String payload;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected SharedRoute() {
        // Required by JPA.
    }

    public SharedRoute(String token, Long ownerId, String payload) {
        this.token = token;
        this.ownerId = ownerId;
        this.payload = payload;
    }

    @PrePersist
    void onCreate() {
        this.createdAt = Instant.now();
    }

    public String getToken() {
        return token;
    }

    public Long getOwnerId() {
        return ownerId;
    }

    public String getPayload() {
        return payload;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
