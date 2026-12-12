import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError, fetchEvents, type EventsPage } from '../api/client'
import { useAuth } from '../auth/auth-context'
import { AppShell } from '../components/AppShell'
import { EventMeta } from '../components/EventMeta'

const PAGE_SIZE = 20

interface PageState {
  forPage: number
  result: EventsPage
}

interface FailureState {
  forPage: number
  message: string
}

export function HomePage() {
  const { token } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const rawPage = Number(searchParams.get('page'))
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1

  const [pageState, setPageState] = useState<PageState | null>(null)
  const [failureState, setFailureState] = useState<FailureState | null>(null)

  useEffect(() => {
    if (!token) return

    let cancelled = false
    fetchEvents(token, page, PAGE_SIZE)
      .then((result) => {
        if (cancelled) return
        setPageState({ forPage: page, result })
        setFailureState(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setFailureState({
          forPage: page,
          message:
            err instanceof ApiError
              ? err.message
              : 'Something went wrong. Please try again.',
        })
      })

    return () => {
      cancelled = true
    }
  }, [token, page])

  const result = pageState?.forPage === page ? pageState.result : null
  const error = failureState?.forPage === page ? failureState.message : null
  const loading = !result && !error

  const totalPages = result
    ? Math.max(1, Math.ceil(result.total / PAGE_SIZE))
    : 1

  const goToPage = (nextPage: number) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      if (nextPage <= 1) {
        next.delete('page')
      } else {
        next.set('page', String(nextPage))
      }
      return next
    })
  }

  return (
    <AppShell>
      <h1 className="text-2xl font-semibold">Upcoming events</h1>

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
          Loading events…
        </p>
      )}

      {result && result.total === 0 && (
        <p className="mt-4 text-neutral-600">No upcoming events yet.</p>
      )}

      {result && result.data.length > 0 && (
        <ul className="mt-4 space-y-3">
          {result.data.map((event) => (
            <li
              key={event.id}
              className="rounded-xl border border-neutral-200 bg-white p-4"
            >
              <Link
                to={`/events/${event.id}`}
                className="font-medium text-neutral-900 hover:underline"
              >
                {event.name}
              </Link>
              <EventMeta event={event} />
            </li>
          ))}
        </ul>
      )}

      {result && result.total > 0 && (
        <div className="mt-6 flex items-center gap-4">
          <button
            type="button"
            onClick={() => goToPage(page - 1)}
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
            onClick={() => goToPage(page + 1)}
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
