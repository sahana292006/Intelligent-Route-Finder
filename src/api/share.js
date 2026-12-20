import { apiRequest } from './client'

/** Stores a sanitised copy of the route and returns its share token. */
export function createShareLink(token, route) {
  return apiRequest('/routes/share', { method: 'POST', token, body: route })
}

/** Reads a shared route. No sign-in is needed, so no token is sent. */
export function readSharedRoute(shareToken) {
  return apiRequest(`/shared/${shareToken}`)
}
