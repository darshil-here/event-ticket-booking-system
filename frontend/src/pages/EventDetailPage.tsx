import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError, fetchEvent, type EventItem } from '../api/client'
import { useAuth } from '../auth/auth-context'
import { AppShell } from '../components/AppShell'
import { EventMeta } from '../components/EventMeta'

interface EventState {
  forId: string
  event: EventItem
}

interface FailureState {
  forId: string
  message: string
}

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { token } = useAuth()
  const [eventState, setEventState] = useState<EventState | null>(null)
  const [failureState, setFailureState] = useState<FailureState | null>(null)

  useEffect(() => {
    if (!token || !id) return

    let cancelled = false
    fetchEvent(token, id)
      .then((event) => {
        if (cancelled) return
        setEventState({ forId: id, event })
        setFailureState(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        let message: string
        if (err instanceof ApiError && err.status === 404) {
          message = 'This event could not be found.'
        } else if (err instanceof ApiError) {
          message = err.message
        } else {
          message = 'Something went wrong. Please try again.'
        }
        setFailureState({ forId: id, message })
      })

    return () => {
      cancelled = true
    }
  }, [token, id])

  const event =
    eventState && eventState.forId === id ? eventState.event : null
  const error =
    failureState && failureState.forId === id ? failureState.message : null
  const loading = !event && !error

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
        </div>
      )}
    </AppShell>
  )
}
