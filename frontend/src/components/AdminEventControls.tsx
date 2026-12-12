import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import {
  ApiError,
  addSeats,
  deleteEvent,
  EVENT_CATEGORIES,
  fieldIssuesFrom,
  updateEvent,
  type EventCategory,
  type EventItem,
  type FieldIssue,
} from '../api/client'
import { MY_BOOKINGS_QUERY_KEY } from '../api/useMyBookings'
import { useAuth } from '../auth/auth-context'
import {
  instantToLocalDateTimeInput,
  paiseStringToRupeesInput,
  rupeesToPaise,
} from '../format'
import { ErrorAlert } from './ErrorAlert'

const INT4_MAX = 2147483647

const inputClassName =
  'mt-1 w-full rounded-md border border-neutral-300 px-3 py-2'

/**
 * Admin mutations change both the catalogue and the event summary
 * embedded in booking history, so both server-state prefixes refresh
 * from the server (no optimistic updates).
 */
function useInvalidateEventQueries() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['events'] })
    void queryClient.invalidateQueries({ queryKey: MY_BOOKINGS_QUERY_KEY })
  }
}

function fieldError(errors: Record<string, string>, field: string) {
  return errors[field] ? (
    <p className="mt-1 text-sm text-red-700">{errors[field]}</p>
  ) : null
}

/** Full-replacement edit form for one event, prefilled from its current fields. */
function EditEventForm({
  event,
  onClose,
}: {
  event: EventItem
  onClose: () => void
}) {
  const { token } = useAuth()
  const invalidate = useInvalidateEventQueries()

  const [eventCode, setEventCode] = useState(event.eventCode)
  const [name, setName] = useState(event.name)
  const [venue, setVenue] = useState(event.venue)
  const [category, setCategory] = useState<EventCategory>(event.category)
  const [startsAtLocal, setStartsAtLocal] = useState(() =>
    instantToLocalDateTimeInput(event.startsAt),
  )
  const [priceRupees, setPriceRupees] = useState(() =>
    paiseStringToRupeesInput(String(event.pricePaise)),
  )
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)

  const updateMutation = useMutation({
    mutationFn: (input: Parameters<typeof updateEvent>[2]) =>
      updateEvent(token as string, event.id, input),
    onSuccess: () => {
      invalidate()
    },
  })

  const handleSubmit = async (submitEvent: FormEvent) => {
    submitEvent.preventDefault()
    if (!token || updateMutation.isPending) return
    setFieldErrors({})
    setFormError(null)

    const pricePaise = rupeesToPaise(priceRupees)
    if (pricePaise === null) {
      setFieldErrors({
        pricePaise:
          'Enter a price in rupees with at most two decimal places, for example 1500.50.',
      })
      return
    }

    const startsAt = new Date(startsAtLocal)
    if (Number.isNaN(startsAt.getTime())) {
      setFieldErrors({ startsAt: 'Choose a start date and time.' })
      return
    }

    try {
      // Full replacement of the editable fields only: no capacity or
      // seatsAvailable is ever sent, so seats cannot change here.
      await updateMutation.mutateAsync({
        eventCode: eventCode.trim(),
        name: name.trim(),
        venue: venue.trim(),
        category,
        startsAt: startsAt.toISOString(),
        pricePaise,
      })
      onClose()
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.code === 'event_code_already_exists'
      ) {
        setFieldErrors({ eventCode: err.message })
        return
      }
      const issues: FieldIssue[] = fieldIssuesFrom(err)
      if (issues.length > 0) {
        const mapped: Record<string, string> = {}
        for (const issue of issues) mapped[issue.field] = issue.message
        setFieldErrors(mapped)
      } else if (err instanceof ApiError) {
        // Includes the already-started conflict: the form stays open so
        // the server's message remains visible.
        setFormError(err.message)
      } else {
        setFormError('Something went wrong. Please try again.')
      }
    }
  }

  const formId = `edit-event-${event.id}`

  return (
    <form
      onSubmit={(submitEvent) => void handleSubmit(submitEvent)}
      className="mt-3 space-y-3 rounded-md border border-neutral-200 bg-neutral-50 p-4"
    >
      <h3 className="text-sm font-semibold">Edit event</h3>

      {formError && <ErrorAlert message={formError} className="mt-0" />}

      <div>
        <label htmlFor={`${formId}-code`} className="block text-sm font-medium">
          Event code
        </label>
        <input
          id={`${formId}-code`}
          value={eventCode}
          onChange={(changeEvent) => setEventCode(changeEvent.target.value)}
          className={inputClassName}
        />
        {fieldError(fieldErrors, 'eventCode')}
      </div>

      <div>
        <label htmlFor={`${formId}-name`} className="block text-sm font-medium">
          Name
        </label>
        <input
          id={`${formId}-name`}
          value={name}
          onChange={(changeEvent) => setName(changeEvent.target.value)}
          className={inputClassName}
        />
        {fieldError(fieldErrors, 'name')}
      </div>

      <div>
        <label htmlFor={`${formId}-venue`} className="block text-sm font-medium">
          Venue
        </label>
        <input
          id={`${formId}-venue`}
          value={venue}
          onChange={(changeEvent) => setVenue(changeEvent.target.value)}
          className={inputClassName}
        />
        {fieldError(fieldErrors, 'venue')}
      </div>

      <div>
        <label
          htmlFor={`${formId}-category`}
          className="block text-sm font-medium"
        >
          Category
        </label>
        <select
          id={`${formId}-category`}
          value={category}
          onChange={(changeEvent) =>
            setCategory(changeEvent.target.value as EventCategory)
          }
          className={inputClassName}
        >
          {EVENT_CATEGORIES.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        {fieldError(fieldErrors, 'category')}
      </div>

      <div>
        <label htmlFor={`${formId}-start`} className="block text-sm font-medium">
          Start
        </label>
        <input
          id={`${formId}-start`}
          type="datetime-local"
          value={startsAtLocal}
          onChange={(changeEvent) => setStartsAtLocal(changeEvent.target.value)}
          className={inputClassName}
        />
        {fieldError(fieldErrors, 'startsAt')}
      </div>

      <div>
        <label htmlFor={`${formId}-price`} className="block text-sm font-medium">
          Ticket price (INR)
        </label>
        <input
          id={`${formId}-price`}
          inputMode="decimal"
          value={priceRupees}
          onChange={(changeEvent) => setPriceRupees(changeEvent.target.value)}
          className={inputClassName}
        />
        {fieldError(fieldErrors, 'pricePaise')}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={updateMutation.isPending}
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          Save changes
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

/** Edit entry point: available only while the event has not started. */
function EditEventControl({
  event,
  started,
}: {
  event: EventItem
  started: boolean
}) {
  const [editing, setEditing] = useState(false)

  // Once open, the form stays mounted (and submittable) so a server
  // rejection such as already-started remains visible even if the
  // event starts while the form is open; the server stays authoritative.
  if (editing) {
    return <EditEventForm event={event} onClose={() => setEditing(false)} />
  }
  if (started) return null
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
    >
      Edit
    </button>
  )
}

/** Parse a seats-to-add draft: a whole number from 1 up, or null when invalid. */
function parseSeatsInput(text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > INT4_MAX) {
    return null
  }
  return parsed
}

/** Add-seats control: the only way capacity grows, including for sold-out events. */
function AddSeatsControl({
  event,
  started,
}: {
  event: EventItem
  started: boolean
}) {
  const { token } = useAuth()
  const invalidate = useInvalidateEventQueries()
  const [seatsText, setSeatsText] = useState('1')
  const [notice, setNotice] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldIssues, setFieldIssues] = useState<FieldIssue[]>([])

  const addSeatsMutation = useMutation({
    mutationFn: (seats: number) => addSeats(token as string, event.id, seats),
    onSuccess: (_data, seats) => {
      invalidate()
      setNotice(seats === 1 ? 'Added 1 seat.' : `Added ${seats} seats.`)
    },
  })

  const seats = parseSeatsInput(seatsText)
  const showInvalidError = seats === null && seatsText.trim() !== ''

  const handleAddSeats = async () => {
    if (!token || seats === null || addSeatsMutation.isPending) return
    setNotice(null)
    setFormError(null)
    setFieldIssues([])
    try {
      await addSeatsMutation.mutateAsync(seats)
    } catch (err) {
      // The control stays mounted to show the rejection (for example the
      // event just started) instead of disappearing with eligibility.
      if (err instanceof ApiError) {
        setFormError(err.message)
        setFieldIssues(fieldIssuesFrom(err))
      } else {
        setFormError('Something went wrong. Please try again.')
      }
    }
  }

  if (started && !formError && !notice) {
    return (
      <p className="mt-1 text-sm text-neutral-600">
        This event has already started, so it cannot be edited or have seats
        added.
      </p>
    )
  }

  const inputId = `add-seats-${event.id}`

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={inputId} className="block text-sm font-medium">
            Seats to add
          </label>
          <input
            id={inputId}
            inputMode="numeric"
            value={seatsText}
            disabled={addSeatsMutation.isPending}
            onChange={(changeEvent) => {
              setSeatsText(changeEvent.target.value)
              setNotice(null)
              setFormError(null)
              setFieldIssues([])
            }}
            className="mt-1 w-24 rounded-md border border-neutral-300 px-3 py-2 disabled:opacity-50"
          />
        </div>
        <button
          type="button"
          onClick={() => void handleAddSeats()}
          disabled={seats === null || addSeatsMutation.isPending}
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          Add seats
        </button>
      </div>
      {showInvalidError && (
        <p className="mt-1 text-sm text-red-700">
          Enter a whole number of seats, at least 1.
        </p>
      )}
      {formError && (
        <ErrorAlert message={formError} issues={fieldIssues} className="mt-2" />
      )}
      {notice && (
        <p className="mt-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </p>
      )}
    </div>
  )
}

/** Delete control: disabled with an explanation whenever any booking exists. */
function DeleteEventControl({ event }: { event: EventItem }) {
  const { token } = useAuth()
  const invalidate = useInvalidateEventQueries()
  const [formError, setFormError] = useState<string | null>(null)

  const deleteMutation = useMutation({
    mutationFn: () => deleteEvent(token as string, event.id),
    onSuccess: () => {
      invalidate()
    },
  })

  const handleDelete = async () => {
    if (!token || deleteMutation.isPending || event.hasBookings) return
    setFormError(null)
    try {
      await deleteMutation.mutateAsync()
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'Something went wrong. Please try again.',
      )
    }
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => void handleDelete()}
        disabled={event.hasBookings || deleteMutation.isPending}
        className="rounded-md border border-red-300 px-3 py-1.5 text-sm text-red-800 hover:bg-red-50 disabled:opacity-50"
      >
        Delete
      </button>
      {event.hasBookings && (
        <p className="mt-1 text-sm text-neutral-600">
          Cannot delete an event with bookings.
        </p>
      )}
      {formError && <ErrorAlert message={formError} className="mt-2" />}
    </div>
  )
}

/**
 * Admin-only controls for one event: inline full-replacement editing and
 * seat addition while the event has not started (the server rejects
 * started events with 409, which these controls surface), plus optional
 * deletion governed by hasBookings. Regular users see nothing; the
 * server remains authoritative behind every control.
 */
export function AdminEventControls({
  event,
  showDelete = false,
}: {
  event: EventItem
  showDelete?: boolean
}) {
  const { isAdmin } = useAuth()

  // Refreshed periodically so the client-side started check catches an
  // event starting while the page stays open; the server remains
  // authoritative in between, and open forms stay mounted after a
  // rejection so its message is never swallowed.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const intervalId = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(intervalId)
  }, [])

  if (!isAdmin) return null

  const started = Date.parse(event.startsAt) <= now

  return (
    <div className="mt-3">
      <EditEventControl event={event} started={started} />
      <AddSeatsControl event={event} started={started} />
      {showDelete && <DeleteEventControl event={event} />}
    </div>
  )
}
