import { useCallback, useEffect, useMemo, useState } from 'react'
import { AuthContext } from './AuthContext'
import { currentUserRequest, loginRequest, logoutRequest, registerRequest } from '../api/auth'
import { updateProfileRequest } from '../api/profile'

const TOKEN_KEY = 'routefinder.token'

function readStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function persistToken(token, rememberMe) {
  try {
    localStorage.removeItem(TOKEN_KEY)
    sessionStorage.removeItem(TOKEN_KEY)
    const storage = rememberMe ? localStorage : sessionStorage
    storage.setItem(TOKEN_KEY, token)
  } catch {
    // Storage can be blocked (private mode); the in-memory session still works.
  }
}

function forgetToken() {
  try {
    localStorage.removeItem(TOKEN_KEY)
    sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // Nothing to clear.
  }
}

/**
 * Holds the signed-in user and bearer token.
 * "Remember me" decides whether the token survives closing the browser:
 * localStorage when checked, sessionStorage when not.
 */
export function AuthProvider({ children }) {
  const [state, setState] = useState(() => ({
    token: readStoredToken(),
    user: null,
    status: readStoredToken() ? 'loading' : 'anonymous',
  }))

  // Validate a stored token once on startup so a stale session cannot unlock routes.
  useEffect(() => {
    const storedToken = readStoredToken()
    if (!storedToken) return undefined

    let cancelled = false
    currentUserRequest(storedToken)
      .then((user) => {
        if (!cancelled) setState({ token: storedToken, user, status: 'authenticated' })
      })
      .catch(() => {
        if (cancelled) return
        forgetToken()
        setState({ token: null, user: null, status: 'anonymous' })
      })

    return () => {
      cancelled = true
    }
  }, [])

  const signIn = useCallback(async ({ email, password, rememberMe }) => {
    const result = await loginRequest({ email, password, rememberMe })
    persistToken(result.token, rememberMe)
    setState({ token: result.token, user: result.user, status: 'authenticated' })
    return result.user
  }, [])

  const signUp = useCallback((payload) => registerRequest(payload), [])

  /** Saves name/phone for the signed-in account and keeps the session user in sync. */
  const updateProfile = useCallback(
    async ({ fullName, phone }) => {
      const updated = await updateProfileRequest(state.token, { fullName, phone })
      setState((current) => ({ ...current, user: updated }))
      return updated
    },
    [state.token],
  )

  const signOut = useCallback(async () => {
    const token = state.token
    forgetToken()
    setState({ token: null, user: null, status: 'anonymous' })
    if (!token) return
    try {
      await logoutRequest(token)
    } catch {
      // The client token is already discarded; nothing else to do.
    }
  }, [state.token])

  const value = useMemo(
    () => ({
      user: state.user,
      token: state.token,
      status: state.status,
      signIn,
      signUp,
      updateProfile,
      signOut,
    }),
    [state, signIn, signUp, updateProfile, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
