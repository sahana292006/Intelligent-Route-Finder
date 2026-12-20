import { apiRequest } from './client'

/** Saved journey history of the signed-in user, newest first. */
export function listJourneysRequest(token) {
  return apiRequest('/journeys', { token })
}

/** One saved journey with its full plan, used to open the route again. */
export function getJourneyRequest(token, id) {
  return apiRequest(`/journeys/${id}`, { token })
}

export function createJourneyRequest(token, body) {
  return apiRequest('/journeys', { method: 'POST', token, body })
}

export function updateJourneyRequest(token, id, body) {
  return apiRequest(`/journeys/${id}`, { method: 'PUT', token, body })
}

export function deleteJourneyRequest(token, id) {
  return apiRequest(`/journeys/${id}`, { method: 'DELETE', token })
}
