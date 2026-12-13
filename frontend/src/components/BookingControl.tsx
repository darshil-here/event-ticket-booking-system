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
import { CheckIcon, MinusIcon, PlusIcon } from './icons'
import {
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

  const clearMessages = () => {
    setNotice(null)
    setFormError(null)
    setFieldIssues([])
  }

  const stepTickets = (delta: 1 | -1) => {
    const base = tickets ?? 1
    const next = Math.min(INT4_MAX, Math.max(1, base + delta))
    setTicketsText(String(next))
    clearMessages()
  }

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
      <label htmlFor={inputId} className={labelClassName}>
        Tickets
      </label>
      <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
        <div className="flex items-center rounded-lg border border-line-strong bg-white shadow-[inset_0_1px_2px_oklch(0.12_0.02_60/0.05)] transition-[border-color,box-shadow] duration-150 ease-out-strong focus-within:border-ink focus-within:ring-2 focus-within:ring-marquee/40">
          <button
            type="button"
            aria-label="Decrease ticket count"
            onClick={() => stepTickets(-1)}
            disabled={closed || pending || (tickets !== null && tickets <= 1)}
            className="grid size-10 shrink-0 place-items-center rounded-l-lg text-ink-soft transition-[background-color,transform,opacity] duration-150 ease-out-strong hover:bg-paper active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <MinusIcon className="size-4" strokeWidth={2} />
          </button>
          <input
            id={inputId}
            inputMode="numeric"
            value={ticketsText}
            disabled={closed || pending}
            onChange={(changeEvent) => {
              setTicketsText(changeEvent.target.value)
              clearMessages()
            }}
            className="w-14 shrink-0 border-0 bg-transparent py-2.5 text-center text-[15px] font-medium text-ink tabular-nums outline-none disabled:opacity-50"
          />
          <button
            type="button"
            aria-label="Increase ticket count"
            onClick={() => stepTickets(1)}
            disabled={
              closed ||
              pending ||
              (tickets !== null &&
                event.seatsAvailable > 0 &&
                tickets >= event.seatsAvailable)
            }
            className="grid size-10 shrink-0 place-items-center rounded-r-lg text-ink-soft transition-[background-color,transform,opacity] duration-150 ease-out-strong hover:bg-paper active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <PlusIcon className="size-4" strokeWidth={2} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => void handleBook()}
          disabled={closed || pending || tickets === null}
          className={`${primaryButtonClassName} px-6`}
        >
          Book
        </button>
      </div>

      {tickets !== null && (
        <p className="mt-3 border-t border-dashed border-line-strong pt-2.5 text-sm text-ink-mute">
          Total:{' '}
          <span className="font-mono font-semibold text-ink tabular-nums">
            {formatPricePaise(BigInt(tickets) * BigInt(event.pricePaise))}
          </span>
        </p>
      )}
      {showInvalidError && (
        <p className="mt-1.5 text-sm text-marquee-dark">
          Enter a whole number of tickets between 1 and {INT4_MAX}.
        </p>
      )}
      {started && (
        <p className="mt-1.5 text-sm text-ink-mute">
          This event has already started.
        </p>
      )}
      {soldOut && !started && (
        <p className="mt-1.5 text-sm text-ink-mute">
          No seats left for this event.
        </p>
      )}

      {formError && (
        <ErrorAlert message={formError} issues={fieldIssues} className="mt-2" />
      )}
      {notice && (
        <p className="notice-enter mt-2 flex items-center gap-2 rounded-xl border border-leaf/30 border-l-4 border-l-leaf bg-leaf-tint px-3.5 py-2.5 text-sm text-ink">
          <CheckIcon className="size-4 shrink-0 text-leaf" strokeWidth={2} />
          {notice}
        </p>
      )}
    </div>
  )
}
