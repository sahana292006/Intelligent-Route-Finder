import { apiRequest } from './client'

export function loginRequest({ email, password, rememberMe }) {
  return apiRequest('/auth/login', {
    method: 'POST',
    body: { email, password, rememberMe },
  })
}

export function registerRequest({ fullName, email, password }) {
  return apiRequest('/auth/register', {
    method: 'POST',
    body: { fullName, email, password },
  })
}

export function currentUserRequest(token) {
  return apiRequest('/auth/me', { token })
}

export function logoutRequest(token) {
  return apiRequest('/auth/logout', { method: 'POST', token })
}
