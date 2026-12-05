import { apiRequest } from './client'

export function profileRequest(token) {
  return apiRequest('/profile', { token })
}

export function updateProfileRequest(token, { fullName, phone }) {
  return apiRequest('/profile', {
    method: 'PUT',
    token,
    body: { fullName, phone },
  })
}
