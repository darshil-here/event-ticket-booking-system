import { AppShell } from '../components/AppShell'

export function AdminPage() {
  return (
    <AppShell>
      <h1 className="text-2xl font-semibold">Admin</h1>
      <p className="mt-2 text-neutral-600">
        Event management for admins arrives in a later slice. This page is guarded
        in the client as a convenience; the server remains authoritative.
      </p>
    </AppShell>
  )
}
