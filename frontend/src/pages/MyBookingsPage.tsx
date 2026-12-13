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
import { EventDateStub } from '../components/EventMeta'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CalendarIcon,
  MapPinIcon,
  TicketIcon,
} from '../components/icons'
import { BookingListSkeleton } from '../components/Skeleton'
import {
  cardClassName,
  dangerButtonClassName,
  eyebrowClassName,
  inputClassName,
  labelClassName,
  pageTitleClassName,
  secondaryButtonClassName,
} from '../components/uiClasses'
import { formatCount, formatEventStart, formatPricePaise } from '../format'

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
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-marquee/25 bg-marquee-tint/60 px-4 py-3">
          <p className="text-sm font-medium text-ink">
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
    isPlaceholderData: showingPrevious,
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
      <header className="animate-rise">
        <p className={eyebrowClassName}>Your tickets</p>
        <h1 className={`${pageTitleClassName} mt-2`}>My Bookings</h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-mute">
          Every ticket you&rsquo;ve booked, with the price you paid kept on
          the receipt.
        </p>
      </header>

      <div
        className={`mt-6 flex flex-wrap items-end gap-4 ${cardClassName} p-4 sm:p-5`}
      >
        <div>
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
        {result && result.total > 0 && (
          <p className="pb-2.5 font-mono text-xs tracking-[0.18em] text-ink-mute uppercase tabular-nums">
            {formatCount(result.total)}{' '}
            {result.total === 1 ? 'booking' : 'bookings'}
          </p>
        )}
      </div>

      {error && <ErrorAlert message={error} />}

      {loading && <BookingListSkeleton />}

      {result && result.total === 0 && (
        <div className="mt-6 rounded-2xl border-2 border-dashed border-line-strong bg-cream/70 px-6 py-12 text-center">
          <TicketIcon
            className="mx-auto size-10 text-line-strong"
            strokeWidth={1.5}
          />
          <p className="mt-4 font-display text-xl font-semibold tracking-tight text-ink">
            {statusFilter === null
              ? 'No bookings yet.'
              : 'No bookings match this status.'}
          </p>
          {statusFilter === null && (
            <p className="mx-auto mt-2 max-w-sm text-sm text-ink-mute">
              When you book an event, your ticket stub will show up here.
            </p>
          )}
        </div>
      )}

      {result && result.data.length > 0 && (
        <ul
          inert={showingPrevious}
          className={`mt-6 space-y-4 transition-opacity duration-150 ease-out-strong ${
            showingPrevious ? 'pointer-events-none opacity-50' : 'opacity-100'
          }`}
        >
          {result.data.map((booking, index) => (
            <li
              key={booking.id}
              style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
              className="flex animate-rise overflow-hidden rounded-2xl border border-line bg-cream shadow-ticket transition-[transform,box-shadow] duration-200 ease-out-strong hover:-translate-y-0.5 hover:shadow-ticket-hover"
            >
              <div className="hidden shrink-0 border-r border-dashed border-line-strong bg-paper/70 sm:flex">
                <EventDateStub startsAt={booking.event.startsAt} />
              </div>
              <div className="min-w-0 flex-1 p-5">
                <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
                  <Link
                    to={`/events/${booking.eventId}`}
                    dir="auto"
                    className="font-display text-[1.35rem] leading-snug font-semibold tracking-tight text-ink underline-offset-4 [overflow-wrap:anywhere] transition-[color,opacity] duration-150 ease-out-strong hover:text-marquee hover:underline active:opacity-70"
                  >
                    {booking.event.name}
                  </Link>
                  <span
                    className={`inline-flex shrink-0 -rotate-2 items-center rounded-md border-2 px-2.5 py-1 font-mono text-[11px] font-semibold tracking-[0.14em] whitespace-nowrap uppercase ${
                      booking.status === 'confirmed'
                        ? 'border-leaf/50 bg-leaf-tint text-leaf'
                        : 'border-line-strong bg-paper text-ink-mute'
                    }`}
                  >
                    {booking.status}
                  </span>
                </div>
                <ul className="mt-2.5 space-y-1.5 text-sm text-ink-soft">
                  <li className="flex items-start gap-2">
                    <MapPinIcon className="mt-0.5 size-4 shrink-0 text-ink-mute" />
                    <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">
                      {booking.event.venue}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CalendarIcon className="mt-0.5 size-4 shrink-0 text-ink-mute" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {booking.event.category} · Starts{' '}
                      {formatEventStart(booking.event.startsAt)}
                    </span>
                  </li>
                  {/* One text element holding the ticket count, the event's
                      current unit price, and the total snapshotted at booking
                      time, so a later price change is visible at a glance. */}
                  <li className="border-t border-dashed border-line-strong pt-3 font-mono text-[13px] text-ink-soft tabular-nums">
                    {`${formatCount(booking.tickets)} ${booking.tickets === 1 ? 'ticket' : 'tickets'} · ${formatPricePaise(booking.event.pricePaise)} each · Total paid: ${formatPricePaise(booking.totalPricePaise)}`}
                  </li>
                </ul>
                <CancelBookingControl booking={booking} now={now} />
              </div>
            </li>
          ))}
        </ul>
      )}

      {result && result.total > 0 && (
        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setPage((previous) => Math.max(1, previous - 1))}
            disabled={page <= 1}
            className={`${secondaryButtonClassName} inline-flex items-center gap-1.5`}
          >
            <ArrowLeftIcon className="size-4" strokeWidth={2} />
            Previous
          </button>
          <span className="font-mono text-sm text-ink-mute tabular-nums">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() =>
              setPage((previous) => Math.min(totalPages, previous + 1))
            }
            disabled={page >= totalPages}
            className={`${secondaryButtonClassName} inline-flex items-center gap-1.5`}
          >
            Next
            <ArrowRightIcon className="size-4" strokeWidth={2} />
          </button>
        </div>
      )}
    </AppShell>
  )
}
