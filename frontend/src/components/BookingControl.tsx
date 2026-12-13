import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import {
  ApiError,
  bookEvent,
  fieldIssuesFrom,
  type EventItem,
  type FieldIssue,
} from '../api/client'
import { MY_BOOKINGS_QUERY_KEY } from '../api/useMyBookings'
import { useAuth } from '../auth/auth-context'
import { formatPricePaise } from '../format'
import { ErrorAlert } from './ErrorAlert'
import {
  inputClassName,
  labelClassName,
  primaryButtonClassName,
} from './uiClasses'

const INT4_MAX = 2147483647

/** Parse a tickets draft: a whole number from 1 up, or null when invalid. */
function parseTicketsInput(text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > INT4_MAX) {
    return null
  }
  return parsed
}

/**
 * Ticket-count booking flow for one event. The server is authoritative:
 * the control is disabled client-side for sold-out or started events, the
 * total preview is computed from the displayed price, and SeatsAvailable
 * refreshes from the server after booking (no optimistic updates).
 */
export function BookingControl({ event }: { event: EventItem }) {
  const { token } = useAuth()
  const queryClient = useQueryClient()
  const [ticketsText, setTicketsText] = useState('1')
  const [notice, setNotice] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldIssues, setFieldIssues] = useState<FieldIssue[]>([])

  const bookingMutation = useMutation({
    mutationFn: (tickets: number) => bookEvent(token as string, event.id, tickets),
    onSuccess: () => {
      // A new booking changes both the event's SeatsAvailable and the
      // caller's booking history, so both server-state prefixes refresh
      // from the server (no optimistic updates).
      void queryClient.invalidateQueries({ queryKey: ['events'] })
      void queryClient.invalidateQueries({ queryKey: MY_BOOKINGS_QUERY_KEY })
    },
  })

  // Refreshed periodically so the client-side started check catches an
  // event starting while the page stays open; the server remains
  // authoritative in between.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const intervalId = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(intervalId)
  }, [])
  const started = Date.parse(event.startsAt) <= now
  const soldOut = event.seatsAvailable === 0
  const closed = started || soldOut
  const pending = bookingMutation.isPending
  const tickets = parseTicketsInput(ticketsText)
  const showInvalidError = tickets === null && ticketsText.trim() !== ''

  const handleBook = async () => {
    if (!token || tickets === null || closed || pending) return
    setNotice(null)
    setFormError(null)
    setFieldIssues([])
    try {
      const booking = await bookingMutation.mutateAsync(tickets)
      setNotice(
        booking.tickets === 1
          ? 'Booked 1 ticket.'
          : `Booked ${booking.tickets} tickets.`,
      )
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message)
        setFieldIssues(fieldIssuesFrom(err))
      } else {
        setFormError('Something went wrong. Please try again.')
      }
    }
  }

  const inputId = `book-tickets-${event.id}`

  return (
    <div className="mt-4">
      <div className="flex items-end gap-3">
        <div>
          <label htmlFor={inputId} className={labelClassName}>
            Tickets
          </label>
          <input
            id={inputId}
            inputMode="numeric"
            value={ticketsText}
            disabled={closed || pending}
            onChange={(changeEvent) => {
              setTicketsText(changeEvent.target.value)
              setNotice(null)
              setFormError(null)
              setFieldIssues([])
            }}
            className={`${inputClassName} w-24 max-w-24 tabular-nums`}
          />
        </div>
        <button
          type="button"
          onClick={() => void handleBook()}
          disabled={closed || pending || tickets === null}
          className={primaryButtonClassName}
        >
          Book
        </button>
      </div>

      {tickets !== null && (
        <p className="mt-1.5 text-sm text-stone-600">
          Total:{' '}
          <span className="font-mono font-medium text-stone-900 tabular-nums">
            {formatPricePaise(tickets * event.pricePaise)}
          </span>
        </p>
      )}
      {showInvalidError && (
        <p className="mt-1.5 text-sm text-red-700">
          Enter a whole number of tickets between 1 and {INT4_MAX}.
        </p>
      )}
      {started && (
        <p className="mt-1.5 text-sm text-stone-600">
          This event has already started.
        </p>
      )}

      {formError && (
        <ErrorAlert message={formError} issues={fieldIssues} className="mt-2" />
      )}
      {notice && (
        <p className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
          {notice}
        </p>
      )}
    </div>
  )
}
