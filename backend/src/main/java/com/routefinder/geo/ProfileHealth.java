package com.routefinder.geo;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Remembers which routing profiles recently failed, so the UI can say a mode is
 * unavailable instead of offering it and failing after the user typed a journey.
 *
 * <p>Only a real request updates this. Nothing is assumed: a profile counts as
 * available until the routing server actually refuses it, and it is retried
 * after {@link #RETRY_AFTER}.
 */
@Component
public class ProfileHealth {

    private static final Duration RETRY_AFTER = Duration.ofMinutes(5);

    private record Failure(Instant at, String reason) {
    }

    private final Map<TravelMode, Failure> failures = new ConcurrentHashMap<>();

    public void markOk(TravelMode mode) {
        if (mode != null) failures.remove(mode);
    }

    public void markFailed(TravelMode mode, String reason) {
        if (mode != null) failures.put(mode, new Failure(Instant.now(), reason));
    }

    public boolean isAvailable(TravelMode mode) {
        return reason(mode) == null;
    }

    /** Null when the mode is usable, otherwise the message to show the user. */
    public String reason(TravelMode mode) {
        Failure failure = failures.get(mode);
        if (failure == null) return null;
        if (Duration.between(failure.at(), Instant.now()).compareTo(RETRY_AFTER) > 0) {
            failures.remove(mode);
            return null;
        }
        return failure.reason();
    }
}
