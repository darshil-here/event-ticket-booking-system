import { useEffect, useState, type FormEvent } from 'react'
import {
  ApiError,
  createEvent,
  fetchEvents,
  type EventCategory,
  type EventsPage,
} from '../api/client'
import { useAuth } from '../auth/auth-context'
import { AppShell } from '../components/AppShell'
import { EventMeta } from '../components/EventMeta'
import { rupeesToPaise } from '../format'

const PAGE_SIZE = 20
const CATEGORIES: { value: EventCategory; label: string }[] = [
  { value: 'concert', label: 'concert' },
  { value: 'conference', label: 'conference' },
  { value: 'sports', label: 'sports' },
  { value: 'theatre', label: 'theatre' },
  { value: 'other', label: 'other' },
]

interface ListState {
  forRequest: string
  result: EventsPage
}

interface ListFailure {
  forRequest: string
  message: string
}

interface FieldIssue {
  field: string
  message: string
}

function fieldIssuesFrom(error: unknown): FieldIssue[] {
  if (!(error instanceof ApiError) || !Array.isArray(error.details)) return []
  return error.details.filter(
    (detail): detail is FieldIssue =>
      typeof detail === 'object' &&
      detail !== null &&
      typeof (detail as { field?: unknown }).field === 'string' &&
      typeof (detail as { message?: unknown }).message === 'string',
  ) as FieldIssue[]
}

const inputClassName =
  'mt-1 w-full rounded-md border border-neutral-300 px-3 py-2'

export function AdminPage() {
  const { token } = useAuth()

  const [eventCode, setEventCode] = useState('')
  const [name, setName] = useState('')
  const [venue, setVenue] = useState('')
  const [category, setCategory] = useState<EventCategory>('concert')
  const [startsAtLocal, setStartsAtLocal] = useState('')
  const [priceRupees, setPriceRupees] = useState('')
  const [capacityText, setCapacityText] = useState('')

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [listPage, setListPage] = useState(1)
  const [refreshKey, setRefreshKey] = useState(0)
  const [listState, setListState] = useState<ListState | null>(null)
  const [listFailure, setListFailure] = useState<ListFailure | null>(null)

  const requestKey = `${listPage}:${refreshKey}`

  useEffect(() => {
    if (!token) return

    let cancelled = false
    fetchEvents(token, listPage, PAGE_SIZE)
      .then((result) => {
        if (cancelled) return
        setListState({ forRequest: requestKey, result })
        setListFailure(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setListFailure({
          forRequest: requestKey,
          message:
            err instanceof ApiError
              ? err.message
              : 'Something went wrong. Please try again.',
        })
      })

    return () => {
      cancelled = true
    }
  }, [token, listPage, requestKey])

  const listResult =
    listState?.forRequest === requestKey ? listState.result : null
  const listError =
    listFailure?.forRequest === requestKey ? listFailure.message : null
  const listLoading = !listResult && !listError
  const totalPages = listResult
    ? Math.max(1, Math.ceil(listResult.total / PAGE_SIZE))
    : 1

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!token) return

    setFieldErrors({})
    setFormError(null)
    setNotice(null)

    const pricePaise = rupeesToPaise(priceRupees)
    if (pricePaise === null) {
      setFieldErrors({
        pricePaise:
          'Enter a price in rupees with at most two decimal places, for example 1500.50.',
      })
      return
    }

    const capacity = /^\d+$/.test(capacityText.trim())
      ? Number(capacityText.trim())
      : Number.NaN
    if (!Number.isSafeInteger(capacity) || capacity < 0) {
      setFieldErrors({
        capacity: 'Enter a whole-number capacity of 0 or more.',
      })
      return
    }

    const startsAt = new Date(startsAtLocal)
    if (Number.isNaN(startsAt.getTime())) {
      setFieldErrors({ startsAt: 'Choose a start date and time.' })
      return
    }

    setSubmitting(true)
    try {
      await createEvent(token, {
        eventCode: eventCode.trim(),
        name: name.trim(),
        venue: venue.trim(),
        category,
        startsAt: startsAt.toISOString(),
        pricePaise,
        capacity,
      })
      setNotice('Event created.')
      setEventCode('')
      setName('')
      setVenue('')
      setCategory('concert')
      setStartsAtLocal('')
      setPriceRupees('')
      setCapacityText('')
      setListPage(1)
      setRefreshKey((previous) => previous + 1)
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.code === 'event_code_already_exists'
      ) {
        setFieldErrors({ eventCode: err.message })
      } else {
        const issues = fieldIssuesFrom(err)
        if (issues.length > 0) {
          const mapped: Record<string, string> = {}
          for (const issue of issues) mapped[issue.field] = issue.message
          setFieldErrors(mapped)
        } else if (err instanceof ApiError) {
          setFormError(err.message)
        } else {
          setFormError('Something went wrong. Please try again.')
        }
      }
    } finally {
      setSubmitting(false)
    }
  }

  const fieldError = (field: string) =>
    fieldErrors[field] ? (
      <p className="mt-1 text-sm text-red-700">{fieldErrors[field]}</p>
    ) : null

  return (
    <AppShell>
      <h1 className="text-2xl font-semibold">Admin</h1>
      <p className="mt-2 text-neutral-600">
        Create events for the catalogue. The server remains authoritative: only
        admins can create events.
      </p>

      {notice && (
        <p className="mt-4 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </p>
      )}

      <form
        onSubmit={(submitEvent) => void handleSubmit(submitEvent)}
        className="mt-6 space-y-4 rounded-xl bg-white p-6 shadow"
      >
        <h2 className="text-lg font-semibold">Create event</h2>

        {formError && (
          <p
            role="alert"
            className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {formError}
          </p>
        )}

        <div>
          <label htmlFor="event-code" className="block text-sm font-medium">
            Event code
          </label>
          <input
            id="event-code"
            value={eventCode}
            onChange={(changeEvent) => setEventCode(changeEvent.target.value)}
            className={inputClassName}
          />
          {fieldError('eventCode')}
        </div>

        <div>
          <label htmlFor="event-name" className="block text-sm font-medium">
            Name
          </label>
          <input
            id="event-name"
            value={name}
            onChange={(changeEvent) => setName(changeEvent.target.value)}
            className={inputClassName}
          />
          {fieldError('name')}
        </div>

        <div>
          <label htmlFor="event-venue" className="block text-sm font-medium">
            Venue
          </label>
          <input
            id="event-venue"
            value={venue}
            onChange={(changeEvent) => setVenue(changeEvent.target.value)}
            className={inputClassName}
          />
          {fieldError('venue')}
        </div>

        <div>
          <label
            htmlFor="event-category"
            className="block text-sm font-medium"
          >
            Category
          </label>
          <select
            id="event-category"
            value={category}
            onChange={(changeEvent) =>
              setCategory(changeEvent.target.value as EventCategory)
            }
            className={inputClassName}
          >
            {CATEGORIES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {fieldError('category')}
        </div>

        <div>
          <label htmlFor="event-start" className="block text-sm font-medium">
            Start
          </label>
          <input
            id="event-start"
            type="datetime-local"
            value={startsAtLocal}
            onChange={(changeEvent) =>
              setStartsAtLocal(changeEvent.target.value)
            }
            className={inputClassName}
          />
          {fieldError('startsAt')}
        </div>

        <div>
          <label htmlFor="event-price" className="block text-sm font-medium">
            Ticket price (INR)
          </label>
          <input
            id="event-price"
            inputMode="decimal"
            value={priceRupees}
            onChange={(changeEvent) => setPriceRupees(changeEvent.target.value)}
            className={inputClassName}
          />
          {fieldError('pricePaise')}
        </div>

        <div>
          <label
            htmlFor="event-capacity"
            className="block text-sm font-medium"
          >
            Capacity
          </label>
          <input
            id="event-capacity"
            inputMode="numeric"
            value={capacityText}
            onChange={(changeEvent) =>
              setCapacityText(changeEvent.target.value)
            }
            className={inputClassName}
          />
          {fieldError('capacity')}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-neutral-900 px-4 py-2 text-white disabled:opacity-50"
        >
          Create event
        </button>
      </form>

      <h2 className="mt-10 text-lg font-semibold">Upcoming events</h2>

      {listError && (
        <p
          role="alert"
          className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {listError}
        </p>
      )}

      {listLoading && (
        <p role="status" className="mt-4 text-neutral-600">
          Loading events…
        </p>
      )}

      {listResult && listResult.total === 0 && (
        <p className="mt-4 text-neutral-600">
          No events yet. Create the first one above.
        </p>
      )}

      {listResult && listResult.data.length > 0 && (
        <ul className="mt-4 space-y-3">
          {listResult.data.map((event) => (
            <li
              key={event.id}
              className="rounded-xl border border-neutral-200 bg-white p-4"
            >
              <p className="font-medium">{event.name}</p>
              <p className="text-sm text-neutral-600">{event.eventCode}</p>
              <EventMeta event={event} />
              <p className="mt-1 text-sm text-neutral-600">
                Capacity: {event.capacity}
              </p>
            </li>
          ))}
        </ul>
      )}

      {listResult && listResult.total > 0 && (
        <div className="mt-6 flex items-center gap-4">
          <button
            type="button"
            onClick={() => setListPage((previous) => Math.max(1, previous - 1))}
            disabled={listPage <= 1}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-50"
          >
            Previous
          </button>
          <span className="text-sm text-neutral-600">
            Page {listPage} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() =>
              setListPage((previous) => Math.min(totalPages, previous + 1))
            }
            disabled={listPage >= totalPages}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-50"
          >
            Next
          </button>
        </div>
      )}
    </AppShell>
  )
}
