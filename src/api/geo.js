import { apiRequest } from './client'

/** Place-name / address search, proxied by our API to Nominatim. */
export function geocodeRequest(token, query) {
  return apiRequest(`/geo/search?q=${encodeURIComponent(query)}`, { token })
}

/** Names the place at a coordinate (used for the GPS "my location" button). */
export function reverseGeocodeRequest(token, { lat, lon }) {
  return apiRequest(`/geo/reverse?lat=${lat}&lon=${lon}`, { token })
}

/** Real road route between ordered stops, proxied to OSRM's selected profile. */
export function routeRequest(token, stops, mode) {
  return apiRequest('/geo/route', { method: 'POST', token, body: { stops, mode } })
}

/** Travel modes this server can route, and any recent profile failure. */
export function modesRequest(token) {
  return apiRequest('/geo/modes', { token })
}

/**
 * Suggests a better visit order using road-network distances from OSRM's table
 * service, on the profile of the chosen travel mode.
 * The route itself must still be recalculated with routeRequest.
 */
export function optimizeRouteRequest(token, { start, stops, vehicle }) {
  return apiRequest('/geo/optimize', {
    method: 'POST',
    token,
    body: {
      start,
      stops,
      mode: vehicle.mode,
      fuelType: vehicle.fuel,
      efficiency: vehicle.efficiency === '' ? null : Number(vehicle.efficiency),
      pricePerUnit: vehicle.price === '' ? null : Number(vehicle.price),
      currency: 'INR',
    },
  })
}

/** Replans only the remaining stops from the driver's current position. */
export function journeyReplanRequest(token, body) {
  return apiRequest('/geo/journey/replan', { method: 'POST', token, body })
}

/**
 * Applies a simulated (or optional live) road condition, recalculates the road
 * route and, when `optimize` is true, re-optimizes the remaining stop order.
 */
export function applyConditionsRequest(token, body) {
  return apiRequest('/geo/conditions/apply', { method: 'POST', token, body })
}

/** Optional TomTom live traffic check along the current route line. */
export function liveTrafficRequest(token, geometry) {
  return apiRequest('/geo/traffic/live', { method: 'POST', token, body: { geometry } })
}
