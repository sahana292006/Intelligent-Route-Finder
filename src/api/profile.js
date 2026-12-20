import { apiRequest } from './client'

export function profileRequest(token) {
  return apiRequest('/profile', { token })
}

/** Name, phone and the optional saved vehicle preference. */
export function updateProfileRequest(token, body) {
  return apiRequest('/profile', {
    method: 'PUT',
    token,
    body,
  })
}
