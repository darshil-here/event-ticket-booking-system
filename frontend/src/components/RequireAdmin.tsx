import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context'
import { RequireAuth } from './RequireAuth'

function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth()
  if (!isAdmin) {
    return <Navigate to="/" replace />
  }
  return <>{children}</>
}

/**
 * Client-side convenience guard for the admin area, layered on RequireAuth
 * so loading and unauthenticated handling live in exactly one place. The
 * server remains authoritative: admin endpoints reject regular users with
 * 403 regardless.
 */
export function RequireAdmin({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <AdminOnly>{children}</AdminOnly>
    </RequireAuth>
  )
}
