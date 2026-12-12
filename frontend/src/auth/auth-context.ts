import { createContext, useContext } from 'react'
import type { User } from '../api/client'

export const ACCESS_TOKEN_STORAGE_KEY = 'accessToken'

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated'

export interface AuthContextValue {
  status: AuthStatus
  user: User | null
  token: string | null
  isAdmin: boolean
  /** True after a 401 cleared the session, until the next sign-in or manual logout. */
  sessionExpired: boolean
  login: (email: string, password: string) => Promise<User>
  register: (email: string, password: string) => Promise<User>
  logout: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) {
    throw new Error('useAuth must be used within an AuthProvider.')
  }
  return value
}
