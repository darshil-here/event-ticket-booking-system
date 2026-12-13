import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ApiError, fetchEvent } from '../api/client'
import { useAuth } from '../auth/auth-context'
import { AdminEventControls } from '../components/AdminEventControls'
import { AppShell } from '../components/AppShell'
import { BookingControl } from '../components/BookingControl'
import { ErrorAlert } from '../components/ErrorAlert'
import { EventMeta } from '../components/EventMeta'
import { ArrowLeftIcon, CheckIcon, ClockIcon, TicketIcon } from '../components/icons'
import { EventDetailSkeleton } from '../components/Skeleton'
import { cardClassName } from '../components/uiClasses'
import { formatCount } from '../format'

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { token, isAdmin } = useAuth()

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
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-marquee transition-[color,opacity] duration-150 ease-out-strong hover:text-marquee-dark active:opacity-70"
      >
        <ArrowLeftIcon className="size-4" strokeWidth={2} />
        Back to events
      </Link>

      {error && <ErrorAlert message={error} />}

      {loading && <EventDetailSkeleton />}

      {event && (
        <div className="mt-5 animate-rise">
          <div className="relative overflow-hidden rounded-3xl border border-ink bg-ink p-6 text-paper shadow-panel sm:p-8">
            <TicketIcon
              className="pointer-events-none absolute -right-8 -bottom-10 size-52 rotate-12 text-white/[0.07]"
              strokeWidth={1}
            />
            <div className="relative">
              <p className="font-mono text-[11px] font-medium tracking-[0.22em] text-gold uppercase">
                Event details
              </p>
              <h1
                dir="auto"
                className="mt-3 max-w-2xl font-display text-4xl leading-[1.08] font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-5xl"
              >
                {event.name}
              </h1>
              <p className="mt-3 text-sm text-paper/70">
                Event code:{' '}
                <span className="font-mono font-medium break-anywhere text-gold [overflow-wrap:anywhere]">
                  {event.eventCode}
                </span>
              </p>
              <EventMeta event={event} tone="dark" />
            </div>
          </div>

          <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <section
              className={`${cardClassName} p-6`}
            >
              <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
                Listing details
              </h2>
              <p className="mt-3 text-sm text-ink-soft tabular-nums">
                Capacity: {formatCount(event.capacity)}
              </p>
              <ul className="mt-5 space-y-3 border-t border-dashed border-line-strong pt-5 text-sm leading-relaxed text-ink-mute">
                <li className="flex gap-2.5">
                  <CheckIcon
                    className="mt-0.5 size-4 shrink-0 text-leaf"
                    strokeWidth={2}
                  />
                  Your booking appears in My Bookings as soon as the server
                  confirms it.
                </li>
                <li className="flex gap-2.5">
                  <ClockIcon
                    className="mt-0.5 size-4 shrink-0 text-marquee"
                    strokeWidth={2}
                  />
                  If the start time passes while this page is open, booking
                  closes automatically.
                </li>
              </ul>
            </section>

            <section
              className={`${cardClassName} p-6 lg:sticky lg:top-24`}
            >
              <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
                Book tickets
              </h2>
              <BookingControl event={event} />
            </section>
          </div>

          {isAdmin && (
            <section
              className={`${cardClassName} mt-6 p-6`}
            >
              <p className="font-mono text-[11px] font-medium tracking-[0.22em] text-marquee uppercase">
                Admin
              </p>
              <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-ink">
                Box office
              </h2>
              <AdminEventControls event={event} />
            </section>
          )}
        </div>
      )}
    </AppShell>
  )
}
