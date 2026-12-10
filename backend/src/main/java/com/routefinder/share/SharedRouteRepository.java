package com.routefinder.share;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface SharedRouteRepository extends JpaRepository<SharedRoute, Long> {

    Optional<SharedRoute> findByToken(String token);
}
