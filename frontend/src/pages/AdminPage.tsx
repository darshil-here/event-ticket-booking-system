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
import { ErrorAlert } from '../components/ErrorAlert'
import { EventDateStub, EventMeta } from '../components/EventMeta'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  TicketIcon,
} from '../components/icons'
import { EventListSkeleton } from '../components/Skeleton'
import {
  cardClassName,
  eyebrowClassName,
  fieldErrorClassName,
  inkButtonClassName,
  inputClassName,
  labelClassName,
  pageTitleClassName,
  secondaryButtonClassName,
} from '../components/uiClasses'
import { formatCount, rupeesToPaise } from '../format'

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
      <header className="animate-rise">
        <p className={eyebrowClassName}>Box office console</p>
        <h1 className={`${pageTitleClassName} mt-2`}>Admin</h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-mute">
          Create events for the catalogue and keep seats topped up. The
          server remains authoritative: only admins can create events.
        </p>
      </header>

      {notice && (
        <p className="mt-5 flex items-center gap-2 rounded-xl border border-leaf/30 border-l-4 border-l-leaf bg-leaf-tint px-4 py-3 text-sm text-ink">
          <CheckIcon className="size-4 shrink-0 text-leaf" strokeWidth={2} />
          {notice}
        </p>
      )}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <form
          onSubmit={(submitEvent) => void handleSubmit(submitEvent)}
          className={`${cardClassName} p-5 lg:sticky lg:top-24`}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold tracking-tight text-ink">
              Create event
            </h2>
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

          {formError && <ErrorAlert message={formError} />}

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
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="e.g. ROCK-FEST"
                    value={eventCode}
                    onChange={(changeEvent) => setEventCode(changeEvent.target.value)}
                    className={`${inputClassName} font-mono`}
                  />
                  {fieldError('eventCode')}
                </div>

                <div>
                  <label htmlFor="event-name" className={labelClassName}>
                    Name
                  </label>
                  <input
                    id="event-name"
                    placeholder="e.g. Rock Fest"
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
                    placeholder="e.g. City Arena"
                    value={venue}
                    onChange={(changeEvent) => setVenue(changeEvent.target.value)}
                    className={inputClassName}
                  />
                  {fieldError('venue')}
                </div>

                <div>
                  <label htmlFor="event-category" className={labelClassName}>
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

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="event-price" className={labelClassName}>
                      Ticket price (INR)
                    </label>
                    <input
                      id="event-price"
                      inputMode="decimal"
                      placeholder="1500.50"
                      value={priceRupees}
                      onChange={(changeEvent) => setPriceRupees(changeEvent.target.value)}
                      className={`${inputClassName} tabular-nums`}
                    />
                    {fieldError('pricePaise')}
                  </div>

                  <div>
                    <label htmlFor="event-capacity" className={labelClassName}>
                      Capacity
                    </label>
                    <input
                      id="event-capacity"
                      inputMode="numeric"
                      placeholder="100"
                      value={capacityText}
                      onChange={(changeEvent) =>
                        setCapacityText(changeEvent.target.value)
                      }
                      className={`${inputClassName} tabular-nums`}
                    />
                    {fieldError('capacity')}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className={`${inkButtonClassName} w-full`}
                >
                  Create event
                </button>
              </div>
            </div>
          </div>
        </form>

        <section aria-label="All events" className="min-w-0">
          <h2 className="font-display text-lg font-semibold tracking-tight text-ink">
            All events
          </h2>

          {listError && <ErrorAlert message={listError} />}

          {listLoading && <EventListSkeleton label="Loading events…" />}

          {listResult && listResult.total === 0 && (
            <div className="mt-4 rounded-2xl border-2 border-dashed border-line-strong bg-cream/70 px-6 py-12 text-center">
              <TicketIcon
                className="mx-auto size-10 text-line-strong"
                strokeWidth={1.5}
              />
              <p className="mt-4 font-display text-xl font-semibold tracking-tight text-ink">
                No events yet. Create the first one above.
              </p>
            </div>
          )}

          {listResult && listResult.data.length > 0 && (
            <ul className="mt-4 space-y-4">
              {listResult.data.map((event, index) => {
                const fillPercent =
                  event.capacity > 0
                    ? Math.min(
                        100,
                        Math.round((event.seatsAvailable / event.capacity) * 100),
                      )
                    : 0
                return (
                  <li
                    key={event.id}
                    style={{
                      animationDelay: `${Math.min(index, 8) * 45}ms`,
                    }}
                    className="flex animate-rise overflow-hidden rounded-2xl border border-line bg-cream shadow-ticket transition-[transform,box-shadow] duration-200 ease-out-strong hover:-translate-y-0.5 hover:shadow-ticket-hover"
                  >
                    <div className="hidden shrink-0 border-r border-dashed border-line-strong bg-paper/70 sm:flex">
                      <EventDateStub startsAt={event.startsAt} />
                    </div>
                    <div className="min-w-0 flex-1 p-5">
                      <p
                        dir="auto"
                        className="font-display text-xl font-semibold tracking-tight text-ink [overflow-wrap:anywhere]"
                      >
                        {event.name}
                      </p>
                      <p className="mt-1 text-sm text-ink-mute">
                        Event code:{' '}
                        <span className="font-mono font-medium text-ink-soft [overflow-wrap:anywhere]">
                          {event.eventCode}
                        </span>
                      </p>
                      <EventMeta event={event} />
                      <div className="mt-3.5 max-w-xs">
                        <p className="text-sm text-ink-soft tabular-nums">
                          Capacity: {formatCount(event.capacity)}
                        </p>
                        <div
                          aria-hidden="true"
                          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/10"
                        >
                          <div
                            className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-out-strong ${
                              event.seatsAvailable === 0
                                ? 'bg-marquee'
                                : 'bg-leaf'
                            }`}
                            style={{ transform: `scaleX(${fillPercent / 100})` }}
                          />
                        </div>
                      </div>
                      <AdminEventControls event={event} showDelete />
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

          {listResult && listResult.total > 0 && (
            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setListPage((previous) => Math.max(1, previous - 1))}
                disabled={listPage <= 1}
                className={`${secondaryButtonClassName} inline-flex items-center gap-1.5`}
              >
                <ArrowLeftIcon className="size-4" strokeWidth={2} />
                Previous
              </button>
              <span className="font-mono text-sm text-ink-mute tabular-nums">
                Page {listPage} of {totalPages}
              </span>
              <button
                type="button"
                onClick={() =>
                  setListPage((previous) => Math.min(totalPages, previous + 1))
                }
                disabled={listPage >= totalPages}
                className={`${secondaryButtonClassName} inline-flex items-center gap-1.5`}
              >
                Next
                <ArrowRightIcon className="size-4" strokeWidth={2} />
              </button>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  )
}
