import { apiRequest } from './client'

/**
 * Asks the backend for a Valhalla navigation route.
 *
 * The stop order is the optimized delivery order; the server never re-orders it.
 * `signal` lets a stale reroute be cancelled.
 */
export function navigationRouteRequest(token, { start, stops, mode, signal }) {
  return apiRequest('/navigation/route', {
    method: 'POST',
    token,
    body: { start, stops, mode },
    signal,
  })
}

/** Replaces the route from the driver's current position through the open stops. */
export function navigationRerouteRequest(token, { start, stops, mode, signal }) {
  return apiRequest('/navigation/reroute', {
    method: 'POST',
    token,
    body: { start, stops, mode },
    signal,
  })
}
