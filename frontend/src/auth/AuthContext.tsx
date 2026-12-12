import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  ApiError,
  fetchCurrentUser,
  login as loginRequest,
  register as registerRequest,
  setUnauthorizedHandler,
  type AuthResponse,
  type User,
} from '../api/client'
import {
  ACCESS_TOKEN_STORAGE_KEY,
  AuthContext,
  type AuthContextValue,
  type AuthStatus,
} from './auth-context'

function storedToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(() => storedToken())
  const [status, setStatus] = useState<AuthStatus>(() =>
    storedToken() ? 'loading' : 'unauthenticated',
  )
  const tokenRef = useRef<string | null>(token)

  /**
   * Clear the session exactly once: repeat calls (e.g. several in-flight
   * requests failing with 401 at the same time) are no-ops, which keeps
   * redirects from looping.
   */
  const clearSession = useCallback(() => {
    if (tokenRef.current === null) {
      setStatus('unauthenticated')
      return
    }
    tokenRef.current = null
    localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY)
    setUser(null)
    setToken(null)
    setStatus('unauthenticated')
  }, [])

  // Authenticated 401s anywhere in the app clear the session here.
  useEffect(() => {
    setUnauthorizedHandler(clearSession)
    return () => setUnauthorizedHandler(null)
  }, [clearSession])

  // Restore the session from the stored token on load (state already holds it).
  useEffect(() => {
    const saved = storedToken()
    if (!saved) return

    let cancelled = false
    fetchCurrentUser(saved)
      .then((currentUser) => {
        if (cancelled) return
        setUser(currentUser)
        setStatus('authenticated')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          // Normally already cleared via the unauthorized handler.
          clearSession()
        } else {
          // Transient failure: keep the stored token so a reload can retry,
          // but treat the session as unauthenticated for routing.
          setStatus('unauthenticated')
        }
      })
    return () => {
      cancelled = true
    }
  }, [clearSession])

  const applyAuthResponse = useCallback((response: AuthResponse): User => {
    tokenRef.current = response.accessToken
    localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, response.accessToken)
    setToken(response.accessToken)
    setUser(response.user)
    setStatus('authenticated')
    return response.user
  }, [])

  const login = useCallback(
    async (email: string, password: string): Promise<User> =>
      applyAuthResponse(await loginRequest(email, password)),
    [applyAuthResponse],
  )

  const register = useCallback(
    async (email: string, password: string): Promise<User> =>
      applyAuthResponse(await registerRequest(email, password)),
    [applyAuthResponse],
  )

  const logout = useCallback(() => {
    // A token kept after a transient restore failure lives only in storage.
    if (tokenRef.current === null) tokenRef.current = storedToken()
    clearSession()
  }, [clearSession])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      token,
      isAdmin: user?.role === 'admin',
      login,
      register,
      logout,
    }),
    [status, user, token, login, register, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
