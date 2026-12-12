import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ApiError,
  cancelBooking,
  type Booking,
  type BookingStatus,
} from '../api/client'
import { MY_BOOKINGS_QUERY_KEY, useMyBookings } from '../api/useMyBookings'
import { useAuth } from '../auth/auth-context'
import { AppShell } from '../components/AppShell'
import { ErrorAlert } from '../components/ErrorAlert'
import { formatEventStart, formatPricePaise } from '../format'

const PAGE_SIZE = 20

/**
 * Cancellation for one booking, shown only while the booking is confirmed
 * and its event has not started at render time. Confirming calls the API;
 * on success both the bookings history and the event's SeatsAvailable
 * refresh from the server (no optimistic updates), and a server rejection
 * (for example the event just started) surfaces as the server's message.
 */
function CancelBookingControl({ booking, now }: { booking: Booking; now: number }) {
  const { token } = useAuth()
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const cancelMutation = useMutation({
    mutationFn: () => cancelBooking(token as string, booking.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MY_BOOKINGS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: ['events'] })
    },
  })

  const eligible =
    booking.status === 'confirmed' && Date.parse(booking.event.startsAt) > now
  // A rejection already shown stays mounted even when eligibility flips
  // off (the event starts while the page is open): unmounting with the
  // cancel action would swallow the server's message.
  if (!eligible && !formError) return null

  const handleConfirm = async () => {
    if (!token || cancelMutation.isPending) return
    setFormError(null)
    try {
      await cancelMutation.mutateAsync()
      setConfirming(false)
    } catch (err) {
      setConfirming(false)
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'Something went wrong. Please try again.',
      )
    }
  }

  return (
    <div className="mt-3">
      {eligible && !confirming && (
        <button
          type="button"
          onClick={() => {
            setFormError(null)
            setConfirming(true)
          }}
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
        >
          Cancel booking
        </button>
      )}
      {eligible && confirming && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-neutral-700">
            Cancel this booking? Its seats will be released.
          </p>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={cancelMutation.isPending}
            className="rounded-md bg-red-700 px-3 py-1.5 text-sm text-white disabled:opacity-50"
          >
            Confirm cancellation
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
          >
            Keep booking
          </button>
        </div>
      )}
      {formError && <ErrorAlert message={formError} className="mt-2" />}
    </div>
  )
}

export function MyBookingsPage() {
  const { token } = useAuth()
  const [statusFilter, setStatusFilter] = useState<BookingStatus | null>(null)
  const [page, setPage] = useState(1)

  // Refreshed periodically so the client-side started check catches an
  // event starting while the page stays open; the server remains
  // authoritative in between.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const intervalId = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(intervalId)
  }, [])

  const {
    data: result,
    error: queryError,
    isPending: loading,
  } = useMyBookings(token, statusFilter, page, PAGE_SIZE)
  const error = queryError
    ? queryError instanceof ApiError
      ? queryError.message
      : 'Something went wrong. Please try again.'
    : null

  const totalPages = result
    ? Math.max(1, Math.ceil(result.total / PAGE_SIZE))
    : 1

  const handleStatusChange = (value: string) => {
    setStatusFilter(value === '' ? null : (value as BookingStatus))
    setPage(1)
  }

  return (
    <AppShell>
      <h1 className="text-2xl font-semibold">My Bookings</h1>

      <div className="mt-4 rounded-xl border border-neutral-200 bg-white p-4">
        <label htmlFor="my-bookings-status" className="block text-sm font-medium">
          Status
        </label>
        <select
          id="my-bookings-status"
          value={statusFilter ?? ''}
          onChange={(changeEvent) => handleStatusChange(changeEvent.target.value)}
          className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 sm:w-56"
        >
          <option value="">All statuses</option>
          <option value="confirmed">Confirmed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {error && <ErrorAlert message={error} />}

      {loading && (
        <p role="status" className="mt-4 text-neutral-600">
          Loading bookings…
        </p>
      )}

      {result && result.total === 0 && (
        <p className="mt-4 text-neutral-600">
          {statusFilter === null
            ? 'No bookings yet.'
            : 'No bookings match this status.'}
        </p>
      )}

      {result && result.data.length > 0 && (
        <ul className="mt-4 space-y-3">
          {result.data.map((booking) => (
            <li
              key={booking.id}
              className="rounded-xl border border-neutral-200 bg-white p-4"
            >
              <Link
                to={`/events/${booking.eventId}`}
                className="font-medium text-neutral-900 hover:underline"
              >
                {booking.event.name}
              </Link>
              <ul className="mt-1 space-y-0.5 text-sm text-neutral-600">
                <li>{booking.event.venue}</li>
                <li>
                  {booking.event.category} · Starts{' '}
                  {formatEventStart(booking.event.startsAt)}
                </li>
                <li>
                  {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'} ·
                  Total: {formatPricePaise(booking.totalPricePaise)}
                </li>
                <li>
                  Status: <span className="font-medium">{booking.status}</span>
                </li>
              </ul>
              <CancelBookingControl booking={booking} now={now} />
            </li>
          ))}
        </ul>
      )}

      {result && result.total > 0 && (
        <div className="mt-6 flex items-center gap-4">
          <button
            type="button"
            onClick={() => setPage((previous) => Math.max(1, previous - 1))}
            disabled={page <= 1}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-50"
          >
            Previous
          </button>
          <span className="text-sm text-neutral-600">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() =>
              setPage((previous) => Math.min(totalPages, previous + 1))
            }
            disabled={page >= totalPages}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-50"
          >
            Next
          </button>
        </div>
      )}
    </AppShell>
  )
}
