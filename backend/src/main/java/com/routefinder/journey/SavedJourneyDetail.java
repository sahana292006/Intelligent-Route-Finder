package com.routefinder.journey;

import com.fasterxml.jackson.databind.JsonNode;

/** A saved journey plus its full plan, used when the route is opened again. */
public record SavedJourneyDetail(SavedJourneySummary summary, JsonNode plan) {
}
