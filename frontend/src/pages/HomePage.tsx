import { useAuth } from '../auth/auth-context'
import { AppShell } from '../components/AppShell'

export function HomePage() {
  const { user } = useAuth()

  return (
    <AppShell>
      <h1 className="text-2xl font-semibold">Upcoming events</h1>
      <p className="mt-2 text-neutral-600">
        Signed in as {user?.email}. Event browsing and booking arrive in the next
        slices; this protected shell proves the signed-in session end to end.
      </p>
    </AppShell>
  )
}
