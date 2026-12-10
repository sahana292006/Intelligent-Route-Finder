package com.routefinder.journey;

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
 * One planned journey, owned by the user who planned it.
 *
 * <p>The summary columns are used by the dashboard and the "My Routes" list, so
 * those screens never have to parse the full plan. The complete plan is kept in
 * {@code payload} so the route can be opened again exactly as it was.
 */
@Entity
@Table(name = "saved_journeys")
public class SavedJourney {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(nullable = false, length = 160)
    private String title;

    @Column(name = "start_name", nullable = false, length = 160)
    private String startName;

    /** Stop names in visit order, joined with " · " for the list. */
    @Column(length = 1500)
    private String destinations;

    @Column(name = "stop_count", nullable = false)
    private int stopCount;

    @Column(name = "distance_meters", nullable = false)
    private double distanceMeters;

    @Column(name = "duration_seconds", nullable = false)
    private double durationSeconds;

    @Column(nullable = false, length = 30)
    private String mode;

    @Column(name = "mode_label", length = 40)
    private String modeLabel;

    @Column(name = "fuel_type", length = 20)
    private String fuelType;

    @Column(name = "fuel_label", length = 30)
    private String fuelLabel;

    @Column(name = "fuel_amount")
    private Double fuelAmount;

    @Column(name = "energy_cost")
    private Double energyCost;

    @Column(length = 3)
    private String currency;

    /** The full frontend plan (route, points, vehicle, driver) as JSON. */
    @Lob
    @Column(name = "plan_payload", nullable = false)
    private String payload;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected SavedJourney() {
        // Required by JPA.
    }

    public SavedJourney(Long userId, String title, String startName, String destinations,
                        int stopCount, double distanceMeters, double durationSeconds,
                        String mode, String modeLabel, String fuelType, String fuelLabel,
                        Double fuelAmount, Double energyCost, String currency, String payload) {
        this.userId = userId;
        this.title = title;
        this.startName = startName;
        this.destinations = destinations;
        this.stopCount = stopCount;
        this.distanceMeters = distanceMeters;
        this.durationSeconds = durationSeconds;
        this.mode = mode;
        this.modeLabel = modeLabel;
        this.fuelType = fuelType;
        this.fuelLabel = fuelLabel;
        this.fuelAmount = fuelAmount;
        this.energyCost = energyCost;
        this.currency = currency;
        this.payload = payload;
    }

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        this.createdAt = now;
        this.updatedAt = now;
    }

    public void update(String title, String startName, String destinations, int stopCount,
                       double distanceMeters, double durationSeconds, String mode, String modeLabel,
                       String fuelType, String fuelLabel, Double fuelAmount, Double energyCost,
                       String currency, String payload) {
        this.title = title;
        this.startName = startName;
        this.destinations = destinations;
        this.stopCount = stopCount;
        this.distanceMeters = distanceMeters;
        this.durationSeconds = durationSeconds;
        this.mode = mode;
        this.modeLabel = modeLabel;
        this.fuelType = fuelType;
        this.fuelLabel = fuelLabel;
        this.fuelAmount = fuelAmount;
        this.energyCost = energyCost;
        this.currency = currency;
        this.payload = payload;
        this.updatedAt = Instant.now();
    }

    public Long getId() {
        return id;
    }

    public Long getUserId() {
        return userId;
    }

    public String getTitle() {
        return title;
    }

    public String getStartName() {
        return startName;
    }

    public String getDestinations() {
        return destinations;
    }

    public int getStopCount() {
        return stopCount;
    }

    public double getDistanceMeters() {
        return distanceMeters;
    }

    public double getDurationSeconds() {
        return durationSeconds;
    }

    public String getMode() {
        return mode;
    }

    public String getModeLabel() {
        return modeLabel;
    }

    public String getFuelType() {
        return fuelType;
    }

    public String getFuelLabel() {
        return fuelLabel;
    }

    public Double getFuelAmount() {
        return fuelAmount;
    }

    public Double getEnergyCost() {
        return energyCost;
    }

    public String getCurrency() {
        return currency;
    }

    public String getPayload() {
        return payload;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
