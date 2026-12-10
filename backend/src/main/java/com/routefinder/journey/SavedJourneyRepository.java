package com.routefinder.journey;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface SavedJourneyRepository extends JpaRepository<SavedJourney, Long> {

    List<SavedJourney> findByUserIdOrderByCreatedAtDesc(Long userId);

    Optional<SavedJourney> findByIdAndUserId(Long id, Long userId);
}
