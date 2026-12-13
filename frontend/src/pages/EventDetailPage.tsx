import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ApiError, fetchEvent } from '../api/client'
import { useAuth } from '../auth/auth-context'
import { AdminEventControls } from '../components/AdminEventControls'
import { AppShell } from '../components/AppShell'
import { BookingControl } from '../components/BookingControl'
import { EventMeta } from '../components/EventMeta'
import { EventDetailSkeleton } from '../components/Skeleton'
import { cardClassName } from '../components/uiClasses'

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
      <Link
        to="/"
        className="text-sm font-medium text-brand-700 underline-offset-2 transition-colors duration-150 ease-out-strong hover:text-brand-800 hover:underline"
      >
        Back to events
      </Link>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
        >
          {error}
        </p>
      )}

      {loading && <EventDetailSkeleton />}

      {event && (
        <div className={`mt-4 ${cardClassName} p-6`}>
          <h1 className="text-2xl font-semibold tracking-tight">{event.name}</h1>
          <p className="mt-1.5 text-sm text-stone-600">
            Event code:{' '}
            <span className="font-mono font-medium text-stone-800">
              {event.eventCode}
            </span>
          </p>
          <EventMeta event={event} />
          <p className="mt-2.5 text-sm text-stone-600 tabular-nums">
            Capacity: {event.capacity}
          </p>
          <AdminEventControls event={event} />
          <BookingControl event={event} />
        </div>
      )}
    </AppShell>
  )
}
