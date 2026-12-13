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
import { CalendarIcon, MapPinIcon } from '../components/icons'
import { BookingListSkeleton } from '../components/Skeleton'
import {
  cardClassName,
  dangerButtonClassName,
  inputClassName,
  labelClassName,
  secondaryButtonClassName,
} from '../components/uiClasses'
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
          className={secondaryButtonClassName}
        >
          Cancel booking
        </button>
      )}
      {eligible && confirming && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-stone-700">
            Cancel this booking? Its seats will be released.
          </p>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={cancelMutation.isPending}
            className={dangerButtonClassName}
          >
            Confirm cancellation
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className={secondaryButtonClassName}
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
      <h1 className="text-2xl font-semibold tracking-tight">My Bookings</h1>

      <div className={`mt-5 ${cardClassName} p-4 sm:p-5`}>
        <label htmlFor="my-bookings-status" className={labelClassName}>
          Status
        </label>
        <select
          id="my-bookings-status"
          value={statusFilter ?? ''}
          onChange={(changeEvent) => handleStatusChange(changeEvent.target.value)}
          className={`${inputClassName} sm:w-56`}
        >
          <option value="">All statuses</option>
          <option value="confirmed">Confirmed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {error && <ErrorAlert message={error} />}

      {loading && <BookingListSkeleton />}

      {result && result.total === 0 && (
        <p className="mt-4 text-stone-600">
          {statusFilter === null
            ? 'No bookings yet.'
            : 'No bookings match this status.'}
        </p>
      )}

      {result && result.data.length > 0 && (
        <ul className="mt-5 space-y-4">
          {result.data.map((booking) => (
            <li key={booking.id} className={`${cardClassName} p-5`}>
              <div className="flex items-start justify-between gap-3">
                <Link
                  to={`/events/${booking.eventId}`}
                  className="text-base font-semibold tracking-tight text-stone-900 transition-colors duration-150 ease-out-strong hover:text-brand-700 hover:underline hover:underline-offset-2"
                >
                  {booking.event.name}
                </Link>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${
                    booking.status === 'confirmed'
                      ? 'bg-emerald-100 text-emerald-800 ring-emerald-200'
                      : 'bg-stone-100 text-stone-700 ring-stone-300'
                  }`}
                >
                  {booking.status}
                </span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-sm text-stone-600">
                <li className="flex items-center gap-1.5">
                  <MapPinIcon className="size-4 shrink-0 text-stone-400" />
                  {booking.event.venue}
                </li>
                <li className="flex items-center gap-1.5">
                  <CalendarIcon className="size-4 shrink-0 text-stone-400" />
                  {booking.event.category} · Starts{' '}
                  {formatEventStart(booking.event.startsAt)}
                </li>
                {/* One text element holding the ticket count, the event's
                    current unit price, and the total snapshotted at booking
                    time, so a later price change is visible at a glance. */}
                <li className="pt-0.5 font-mono text-[13px] text-stone-700 tabular-nums">
                  {`${booking.tickets} ${booking.tickets === 1 ? 'ticket' : 'tickets'} · ${formatPricePaise(booking.event.pricePaise)} each · Total paid: ${formatPricePaise(booking.totalPricePaise)}`}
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
            className={secondaryButtonClassName}
          >
            Previous
          </button>
          <span className="text-sm text-stone-600 tabular-nums">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() =>
              setPage((previous) => Math.min(totalPages, previous + 1))
            }
            disabled={page >= totalPages}
            className={secondaryButtonClassName}
          >
            Next
          </button>
        </div>
      )}
    </AppShell>
  )
}
