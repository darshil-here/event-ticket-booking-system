import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import {
  ApiError,
  createEvent,
  EVENT_CATEGORIES,
  fieldIssuesFrom,
  type CreateEventInput,
  type EventCategory,
} from '../api/client'
import { useEventSearch } from '../api/useEventsPage'
import { MY_BOOKINGS_QUERY_KEY } from '../api/useMyBookings'
import { useAuth } from '../auth/auth-context'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { AdminEventControls } from '../components/AdminEventControls'
import { AppShell } from '../components/AppShell'
import { EventMeta } from '../components/EventMeta'
import { ChevronDownIcon } from '../components/icons'
import { EventListSkeleton } from '../components/Skeleton'
import {
  cardClassName,
  fieldErrorClassName,
  inputClassName,
  labelClassName,
  primaryButtonClassName,
  secondaryButtonClassName,
} from '../components/uiClasses'
import { rupeesToPaise } from '../format'

const PAGE_SIZE = 20

const BELOW_DESKTOP_QUERY = '(max-width: 1023px)'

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

  // Below desktop the create form starts collapsed so the events list is
  // visible right away; at lg+ the two-column layout always shows it.
  const [createOpen, setCreateOpen] = useState(false)
  const isBelowDesktop = useMediaQuery(BELOW_DESKTOP_QUERY)

  const [listPage, setListPage] = useState(1)
  // The admin list shows past and upcoming events newest-first through
  // the search endpoint (admin-only includePast), not the upcoming list.
  const {
    data: listResult,
    error: listQueryError,
    isPending: listLoading,
  } = useEventSearch(token, {
    includePast: 'true',
    sort: 'desc',
    page: String(listPage),
  })
  const listError = listQueryError
    ? listQueryError instanceof ApiError
      ? listQueryError.message
      : 'Something went wrong. Please try again.'
    : null
  const totalPages = listResult
    ? Math.max(1, Math.ceil(listResult.total / PAGE_SIZE))
    : 1

  // Deleting the last row of a page shrinks the total: fall back to the
  // new last page instead of stranding on an out-of-range empty page.
  // Adjusted during render (like the dashboard URL sync) so the corrected
  // page queries before anything commits.
  if (listResult && listPage > totalPages) {
    setListPage(totalPages)
  }

  const queryClient = useQueryClient()
  const createMutation = useMutation({
    mutationFn: (input: CreateEventInput) =>
      createEvent(token as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['events'] })
      void queryClient.invalidateQueries({ queryKey: MY_BOOKINGS_QUERY_KEY })
    },
  })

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

    try {
      await createMutation.mutateAsync({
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
    }
  }

  const fieldError = (field: string) =>
    fieldErrors[field] ? (
      <p className={fieldErrorClassName}>{fieldErrors[field]}</p>
    ) : null

  return (
    <AppShell>
      <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
      <p className="mt-2 text-stone-600">
        Create events for the catalogue. The server remains authoritative: only
        admins can create events.
      </p>

      {notice && (
        <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
          {notice}
        </p>
      )}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
      <form
        onSubmit={(submitEvent) => void handleSubmit(submitEvent)}
        className={`${cardClassName} p-5 lg:sticky lg:top-24`}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">Create event</h2>
          <button
            type="button"
            onClick={() => setCreateOpen((open) => !open)}
            aria-expanded={createOpen}
            aria-controls="create-event-panel"
            className={`${secondaryButtonClassName} inline-flex items-center gap-1.5 lg:hidden`}
          >
            {createOpen ? 'Hide form' : 'Show form'}
            <ChevronDownIcon
              className={`size-4 transition-transform duration-150 ease-out-strong ${
                createOpen ? 'rotate-180' : ''
              }`}
              strokeWidth={2}
            />
          </button>
        </div>

        {formError && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
          >
            {formError}
          </p>
        )}

        <div
          id="create-event-panel"
          inert={!createOpen && isBelowDesktop}
          className={`grid transition-[grid-template-rows,opacity] duration-[250ms] ease-out-strong ${
            createOpen
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0'
          } lg:grid-rows-[1fr] lg:opacity-100`}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="space-y-4 pt-4">

        <div>
          <label htmlFor="event-code" className={labelClassName}>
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
          <label htmlFor="event-name" className={labelClassName}>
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
          <label htmlFor="event-venue" className={labelClassName}>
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
            className={labelClassName}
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
            {EVENT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
          {fieldError('category')}
        </div>

        <div>
          <label htmlFor="event-start" className={labelClassName}>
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
          <label htmlFor="event-price" className={labelClassName}>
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
            className={labelClassName}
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
          disabled={createMutation.isPending}
          className={`${primaryButtonClassName} w-full`}
        >
          Create event
        </button>
            </div>
          </div>
        </div>
      </form>

      <section aria-label="All events" className="min-w-0">
      <h2 className="text-lg font-semibold tracking-tight">All events</h2>

      {listError && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
        >
          {listError}
        </p>
      )}

      {listLoading && <EventListSkeleton label="Loading events…" />}

      {listResult && listResult.total === 0 && (
        <p className="mt-4 text-stone-600">
          No events yet. Create the first one above.
        </p>
      )}

      {listResult && listResult.data.length > 0 && (
        <ul className="mt-4 space-y-4">
          {listResult.data.map((event) => (
            <li key={event.id} className={`${cardClassName} p-5`}>
              <p className="font-semibold tracking-tight">{event.name}</p>
              <p className="mt-0.5 text-sm text-stone-600">
                Event code:{' '}
                <span className="font-mono font-medium text-stone-800">
                  {event.eventCode}
                </span>
              </p>
              <EventMeta event={event} />
              <p className="mt-2.5 text-sm text-stone-600 tabular-nums">
                Capacity: {event.capacity}
              </p>
              <AdminEventControls event={event} showDelete />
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
            className={secondaryButtonClassName}
          >
            Previous
          </button>
          <span className="text-sm text-stone-600 tabular-nums">
            Page {listPage} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() =>
              setListPage((previous) => Math.min(totalPages, previous + 1))
            }
            disabled={listPage >= totalPages}
            className={secondaryButtonClassName}
          >
            Next
          </button>
        </div>
      )}
      </section>
      </div>
    </AppShell>
  )
}
