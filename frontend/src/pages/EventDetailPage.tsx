import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ApiError, fetchEvent } from '../api/client'
import { useAuth } from '../auth/auth-context'
import { AdminEventControls } from '../components/AdminEventControls'
import { AppShell } from '../components/AppShell'
import { BookingControl } from '../components/BookingControl'
import { EventMeta } from '../components/EventMeta'

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { token } = useAuth()

  const {
    data: event,
    error: queryError,
    isPending: loading,
  } = useQuery({
    queryKey: ['events', 'detail', id],
    queryFn: () => fetchEvent(token as string, id as string),
    enabled: token !== null && id !== undefined,
  })

  let error: string | null = null
  if (queryError) {
    if (queryError instanceof ApiError && queryError.status === 404) {
      error = 'This event could not be found.'
    } else if (queryError instanceof ApiError) {
      error = queryError.message
    } else {
      error = 'Something went wrong. Please try again.'
    }
  }

  return (
    <AppShell>
      <Link to="/" className="text-sm font-medium text-neutral-900 underline">
        Back to events
      </Link>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      {loading && (
        <p role="status" className="mt-4 text-neutral-600">
          Loading event…
        </p>
      )}

      {event && (
        <div className="mt-4 rounded-xl border border-neutral-200 bg-white p-6">
          <h1 className="text-2xl font-semibold">{event.name}</h1>
          <p className="mt-1 text-sm text-neutral-600">
            EventCode: {event.eventCode}
          </p>
          <EventMeta event={event} />
          <p className="mt-1 text-sm text-neutral-600">
            Capacity: {event.capacity}
          </p>
          <AdminEventControls event={event} />
          <BookingControl event={event} />
        </div>
      )}
    </AppShell>
  )
}
