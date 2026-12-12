import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ApiError,
  type EventCategory,
  type EventSearchParams,
} from '../api/client'
import { useEventSearch } from '../api/useEventsPage'
import { useAuth } from '../auth/auth-context'
import { AppShell } from '../components/AppShell'
import { EventMeta } from '../components/EventMeta'
import {
  instantToLocalDayInput,
  localDayEndInstant,
  localDayStartInstant,
  paiseStringToRupeesInput,
  rupeesToPaise,
} from '../format'

const PAGE_SIZE = 20
const TEXT_DEBOUNCE_MS = 300

const CATEGORIES: { value: EventCategory; label: string }[] = [
  { value: 'concert', label: 'concert' },
  { value: 'conference', label: 'conference' },
  { value: 'sports', label: 'sports' },
  { value: 'theatre', label: 'theatre' },
  { value: 'other', label: 'other' },
]

/** Dashboard URL parameters that map onto the search API. */
const SEARCH_PARAM_KEYS: (keyof EventSearchParams)[] = [
  'name',
  'venue',
  'category',
  'from',
  'to',
  'minPricePaise',
  'maxPricePaise',
  'page',
  'sort',
  'includePast',
]

const inputClassName =
  'mt-1 w-full rounded-md border border-neutral-300 px-3 py-2'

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

/** Parse a rupees price draft: blank is unbounded, anything else must convert. */
function parsePriceDraft(input: string): {
  paise: number | null
  invalid: boolean
} {
  if (input.trim() === '') return { paise: null, invalid: false }
  const paise = rupeesToPaise(input)
  return paise === null ? { paise: null, invalid: true } : { paise, invalid: false }
}

const PRICE_FORMAT_ERROR =
  'Enter a non-negative price in rupees with at most two decimal places.'
const PRICE_RANGE_ERROR = 'Minimum price must not exceed maximum price.'

export function HomePage() {
  const { token } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()

  const rawPage = Number(searchParams.get('page'))
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1

  // The URL is the source of truth: every recognised parameter (including
  // hand-edited ones the API may reject) is forwarded to the search API.
  const searchQuery: EventSearchParams = {}
  for (const key of SEARCH_PARAM_KEYS) {
    const values = searchParams.getAll(key)
    if (values.length === 1) searchQuery[key] = values[0] ?? ''
    else if (values.length > 1) searchQuery[key] = values
  }

  const urlName = searchParams.get('name') ?? ''
  const urlVenue = searchParams.get('venue') ?? ''
  const urlMinPricePaise = searchParams.get('minPricePaise') ?? ''
  const urlMaxPricePaise = searchParams.get('maxPricePaise') ?? ''

  // Text drafts debounce into the URL; external URL changes (reload,
  // back/forward, clear) sync back into the drafts.
  const [nameInput, setNameInput] = useState(urlName)
  const [venueInput, setVenueInput] = useState(urlVenue)
  const [minPriceInput, setMinPriceInput] = useState(() =>
    paiseStringToRupeesInput(urlMinPricePaise),
  )
  const [maxPriceInput, setMaxPriceInput] = useState(() =>
    paiseStringToRupeesInput(urlMaxPricePaise),
  )

  // Adjust drafts during render when the URL changes underneath us
  // (reload, back/forward, clear), keeping the inputs mounted so focus
  // is never lost to a remount.
  const [prevUrlName, setPrevUrlName] = useState(urlName)
  if (urlName !== prevUrlName) {
    setPrevUrlName(urlName)
    setNameInput(urlName)
  }
  const [prevUrlVenue, setPrevUrlVenue] = useState(urlVenue)
  if (urlVenue !== prevUrlVenue) {
    setPrevUrlVenue(urlVenue)
    setVenueInput(urlVenue)
  }
  const [prevUrlMinPrice, setPrevUrlMinPrice] = useState(urlMinPricePaise)
  if (urlMinPricePaise !== prevUrlMinPrice) {
    setPrevUrlMinPrice(urlMinPricePaise)
    setMinPriceInput(paiseStringToRupeesInput(urlMinPricePaise))
  }
  const [prevUrlMaxPrice, setPrevUrlMaxPrice] = useState(urlMaxPricePaise)
  if (urlMaxPricePaise !== prevUrlMaxPrice) {
    setPrevUrlMaxPrice(urlMaxPricePaise)
    setMaxPriceInput(paiseStringToRupeesInput(urlMaxPricePaise))
  }

  const minPrice = parsePriceDraft(minPriceInput)
  const maxPrice = parsePriceDraft(maxPriceInput)
  const priceRangeInvalid =
    minPrice.paise !== null &&
    maxPrice.paise !== null &&
    minPrice.paise > maxPrice.paise
  const pricesInvalid = minPrice.invalid || maxPrice.invalid || priceRangeInvalid
  const minPricePaiseDraft = minPrice.paise
  const maxPricePaiseDraft = maxPrice.paise

  useEffect(() => {
    const timer = setTimeout(() => {
      // Pre-check against the current URL snapshot: React Router pushes a
      // history entry even for a no-change navigation, so never call
      // setSearchParams when nothing would actually change.
      const urlPriceChanged = (urlValue: string, draft: number | null) => {
        if (draft === null) return urlValue.trim() !== ''
        if (!/^-?\d+$/.test(urlValue.trim())) return true
        return Number(urlValue) !== draft
      }
      const textChanged =
        nameInput.trim() !== urlName.trim() ||
        venueInput.trim() !== urlVenue.trim()
      const priceChanged =
        !pricesInvalid &&
        (urlPriceChanged(urlMinPricePaise, minPricePaiseDraft) ||
          urlPriceChanged(urlMaxPricePaise, maxPricePaiseDraft))
      if (!textChanged && !priceChanged) return

      setSearchParams((previous) => {
        const next = new URLSearchParams(previous)
        let changed = false

        const applyText = (key: 'name' | 'venue', draft: string) => {
          const trimmed = draft.trim()
          if (trimmed === (next.get(key) ?? '').trim()) return
          if (trimmed === '') next.delete(key)
          else next.set(key, trimmed)
          changed = true
        }
        applyText('name', nameInput)
        applyText('venue', venueInput)

        // Invalid price drafts never reach the URL: the previous valid
        // query stays in place behind the inline error.
        if (!pricesInvalid) {
          const applyPrice = (
            key: 'minPricePaise' | 'maxPricePaise',
            paise: number | null,
          ) => {
            const desired = paise === null ? null : String(paise)
            if (desired === next.get(key)) return
            if (desired === null) next.delete(key)
            else next.set(key, desired)
            changed = true
          }
          applyPrice('minPricePaise', minPricePaiseDraft)
          applyPrice('maxPricePaise', maxPricePaiseDraft)
        }

        if (!changed) return previous
        next.delete('page')
        return next
      })
    }, TEXT_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [
    nameInput,
    venueInput,
    urlName,
    urlVenue,
    urlMinPricePaise,
    urlMaxPricePaise,
    minPricePaiseDraft,
    maxPricePaiseDraft,
    pricesInvalid,
    setSearchParams,
  ])

  const {
    data: result,
    error: queryError,
    isPending: loading,
  } = useEventSearch(token, searchQuery)
  const error = queryError
    ? queryError instanceof ApiError
      ? queryError.message
      : 'Something went wrong. Please try again.'
    : null
  const fieldIssues = fieldIssuesFrom(queryError)

  const totalPages = result
    ? Math.max(1, Math.ceil(result.total / PAGE_SIZE))
    : 1

  const hasActiveFilters = SEARCH_PARAM_KEYS.some(
    (key) => key !== 'page' && searchParams.has(key),
  )

  const updateParam = (key: keyof EventSearchParams, value: string) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      if (value === '') next.delete(key)
      else next.set(key, value)
      next.delete('page')
      return next
    })
  }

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

  const clearFilters = () => {
    // Reset drafts synchronously too: text typed within the debounce
    // window and invalid price drafts never reached the URL, so URL
    // resync alone would leave (or reinstate) them.
    setNameInput('')
    setVenueInput('')
    setMinPriceInput('')
    setMaxPriceInput('')
    setSearchParams({})
  }

  return (
    <AppShell>
      <h1 className="text-2xl font-semibold">Upcoming events</h1>

      <form
        onSubmit={(submitEvent) => submitEvent.preventDefault()}
        className="mt-4 rounded-xl border border-neutral-200 bg-white p-4"
      >
        <h2 className="text-lg font-semibold">Search and filters</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="search-name" className="block text-sm font-medium">
              Name
            </label>
            <input
              id="search-name"
              value={nameInput}
              onChange={(changeEvent) => setNameInput(changeEvent.target.value)}
              className={inputClassName}
            />
          </div>

          <div>
            <label htmlFor="search-venue" className="block text-sm font-medium">
              Venue
            </label>
            <input
              id="search-venue"
              value={venueInput}
              onChange={(changeEvent) => setVenueInput(changeEvent.target.value)}
              className={inputClassName}
            />
          </div>

          <div>
            <label
              htmlFor="search-category"
              className="block text-sm font-medium"
            >
              Category
            </label>
            <select
              id="search-category"
              value={searchParams.get('category') ?? ''}
              onChange={(changeEvent) =>
                updateParam('category', changeEvent.target.value)
              }
              className={inputClassName}
            >
              <option value="">All categories</option>
              {CATEGORIES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="search-from" className="block text-sm font-medium">
              From
            </label>
            <input
              id="search-from"
              type="date"
              value={instantToLocalDayInput(searchParams.get('from') ?? '')}
              onChange={(changeEvent) =>
                updateParam(
                  'from',
                  localDayStartInstant(changeEvent.target.value) ?? '',
                )
              }
              className={inputClassName}
            />
          </div>

          <div>
            <label htmlFor="search-to" className="block text-sm font-medium">
              To
            </label>
            <input
              id="search-to"
              type="date"
              value={instantToLocalDayInput(searchParams.get('to') ?? '')}
              onChange={(changeEvent) =>
                updateParam(
                  'to',
                  localDayEndInstant(changeEvent.target.value) ?? '',
                )
              }
              className={inputClassName}
            />
          </div>

          <div>
            <label
              htmlFor="search-min-price"
              className="block text-sm font-medium"
            >
              Min price (INR)
            </label>
            <input
              id="search-min-price"
              inputMode="decimal"
              value={minPriceInput}
              onChange={(changeEvent) =>
                setMinPriceInput(changeEvent.target.value)
              }
              className={inputClassName}
            />
            {minPrice.invalid && (
              <p className="mt-1 text-sm text-red-700">{PRICE_FORMAT_ERROR}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="search-max-price"
              className="block text-sm font-medium"
            >
              Max price (INR)
            </label>
            <input
              id="search-max-price"
              inputMode="decimal"
              value={maxPriceInput}
              onChange={(changeEvent) =>
                setMaxPriceInput(changeEvent.target.value)
              }
              className={inputClassName}
            />
            {maxPrice.invalid && (
              <p className="mt-1 text-sm text-red-700">{PRICE_FORMAT_ERROR}</p>
            )}
            {priceRangeInvalid && (
              <p className="mt-1 text-sm text-red-700">{PRICE_RANGE_ERROR}</p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={clearFilters}
          className="mt-4 rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
        >
          Clear filters
        </button>
      </form>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          <span>{error}</span>
          {fieldIssues.map((issue) => (
            <span key={`${issue.field}:${issue.message}`} className="mt-1 block">
              {issue.message}
            </span>
          ))}
        </p>
      )}

      {loading && (
        <p role="status" className="mt-4 text-neutral-600">
          Loading events…
        </p>
      )}

      {result && result.total === 0 && (
        <p className="mt-4 text-neutral-600">
          {hasActiveFilters
            ? 'No events match your filters.'
            : 'No upcoming events yet.'}
        </p>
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
