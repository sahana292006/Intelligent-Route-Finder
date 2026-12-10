package com.routefinder.journey;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Saved journey history for the signed-in user only.
 * Every endpoint is protected by the bearer token and scoped to that account.
 */
@RestController
@RequestMapping("/api/journeys")
public class SavedJourneyController {

    private final SavedJourneyService journeyService;

    public SavedJourneyController(SavedJourneyService journeyService) {
        this.journeyService = journeyService;
    }

    @GetMapping
    public List<SavedJourneySummary> list(@AuthenticationPrincipal UserDetails principal) {
        return journeyService.list(principal.getUsername());
    }

    @GetMapping("/{id}")
    public SavedJourneyDetail get(@AuthenticationPrincipal UserDetails principal,
                                  @PathVariable Long id) {
        return journeyService.get(principal.getUsername(), id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public SavedJourneySummary create(@AuthenticationPrincipal UserDetails principal,
                                      @RequestBody SavedJourneyRequest request) {
        return journeyService.create(principal.getUsername(), request);
    }

    @PutMapping("/{id}")
    public SavedJourneySummary update(@AuthenticationPrincipal UserDetails principal,
                                      @PathVariable Long id,
                                      @RequestBody SavedJourneyRequest request) {
        return journeyService.update(principal.getUsername(), id, request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal UserDetails principal, @PathVariable Long id) {
        journeyService.delete(principal.getUsername(), id);
    }
}
