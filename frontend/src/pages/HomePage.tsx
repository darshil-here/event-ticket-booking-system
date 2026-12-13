import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ApiError,
  EVENT_CATEGORIES,
  EVENT_SEARCH_PARAM_KEYS,
  fieldIssuesFrom,
  type EventSearchParams,
} from '../api/client'
import { useEventSearch } from '../api/useEventsPage'
import { useAuth } from '../auth/auth-context'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { AppShell } from '../components/AppShell'
import { BookingControl } from '../components/BookingControl'
import { ErrorAlert } from '../components/ErrorAlert'
import { EventDateStub, EventMeta } from '../components/EventMeta'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  SearchIcon,
  SlidersIcon,
  TicketIcon,
} from '../components/icons'
import { EventListSkeleton } from '../components/Skeleton'
import {
  cardClassName,
  eyebrowClassName,
  fieldErrorClassName,
  inputClassName,
  labelClassName,
  pageTitleClassName,
  secondaryButtonClassName,
} from '../components/uiClasses'
import {
  formatCount,
  instantToLocalDayInput,
  localDayEndInstant,
  localDayStartInstant,
  paiseStringToRupeesInput,
  rupeesToPaise,
} from '../format'

const PAGE_SIZE = 20
const TEXT_DEBOUNCE_MS = 300

const BELOW_DESKTOP_QUERY = '(max-width: 1023px)'

const categoryBarClassName: Record<string, string> = {
  concert: 'bg-cat-concert',
  conference: 'bg-cat-conference',
  sports: 'bg-cat-sports',
  theatre: 'bg-cat-theatre',
  other: 'bg-cat-other',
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
  for (const key of EVENT_SEARCH_PARAM_KEYS) {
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
  // Filters start collapsed below desktop so events are visible
  // immediately; at lg+ the sidebar panel is always shown.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const isBelowDesktop = useMediaQuery(BELOW_DESKTOP_QUERY)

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
    isPlaceholderData: showingPrevious,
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

  const hasActiveFilters = EVENT_SEARCH_PARAM_KEYS.some(
    (key) => key !== 'page' && searchParams.has(key),
  )
  const activeFilterCount = EVENT_SEARCH_PARAM_KEYS.filter(
    (key) => key !== 'page' && searchParams.has(key),
  ).length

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
      <header className="animate-rise">
        <p className={eyebrowClassName}>Box office — what&rsquo;s on</p>
        <h1 className={`${pageTitleClassName} mt-2`}>Upcoming events</h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-mute">
          Browse what&rsquo;s on, check the seats left and the price, then
          book in a few taps.
        </p>
      </header>

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[290px_minmax(0,1fr)] lg:gap-8">
        <form
          onSubmit={(submitEvent) => submitEvent.preventDefault()}
          className={`${cardClassName} p-5 lg:sticky lg:top-24`}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-ink">
              <SearchIcon className="size-4.5 text-marquee" strokeWidth={2} />
              Search and filters
            </h2>
            <button
              type="button"
              onClick={() => setFiltersOpen((open) => !open)}
              aria-expanded={filtersOpen}
              aria-controls="home-filters-panel"
              className={`${secondaryButtonClassName} inline-flex items-center gap-1.5 lg:hidden`}
            >
              <SlidersIcon className="size-4" strokeWidth={2} />
              Filters
              {activeFilterCount > 0 && (
                <>
                  <span
                    aria-hidden="true"
                    className="grid min-w-5 place-items-center rounded-full bg-marquee px-1 text-xs font-semibold text-white tabular-nums"
                  >
                    {activeFilterCount}
                  </span>
                  <span className="sr-only">
                    ({activeFilterCount} active)
                  </span>
                </>
              )}
              <ChevronDownIcon
                className={`size-4 transition-transform duration-150 ease-out-strong ${
                  filtersOpen ? 'rotate-180' : ''
                }`}
                strokeWidth={2}
              />
            </button>
          </div>

          <div
            id="home-filters-panel"
            inert={!filtersOpen && isBelowDesktop}
            className={`grid transition-[grid-template-rows,opacity] duration-[250ms] ease-out-strong ${
              filtersOpen
                ? 'grid-rows-[1fr] opacity-100'
                : 'grid-rows-[0fr] opacity-0'
            } lg:grid-rows-[1fr] lg:opacity-100`}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="space-y-4 pt-4">
                <div>
                  <label htmlFor="search-name" className={labelClassName}>
                    Name
                  </label>
                  <input
                    id="search-name"
                    enterKeyHint="search"
                    placeholder="Search by name"
                    value={nameInput}
                    onChange={(changeEvent) =>
                      setNameInput(changeEvent.target.value)
                    }
                    className={inputClassName}
                  />
                </div>

                <div>
                  <label htmlFor="search-venue" className={labelClassName}>
                    Venue
                  </label>
                  <input
                    id="search-venue"
                    enterKeyHint="search"
                    placeholder="Search by venue"
                    value={venueInput}
                    onChange={(changeEvent) =>
                      setVenueInput(changeEvent.target.value)
                    }
                    className={inputClassName}
                  />
                </div>

                <div>
                  <label htmlFor="search-category" className={labelClassName}>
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
                    {EVENT_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="search-from" className={labelClassName}>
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
                    <label htmlFor="search-to" className={labelClassName}>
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
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="search-min-price" className={labelClassName}>
                      Min price (INR)
                    </label>
                    <input
                      id="search-min-price"
                      inputMode="decimal"
                      placeholder="Min"
                      value={minPriceInput}
                      onChange={(changeEvent) =>
                        setMinPriceInput(changeEvent.target.value)
                      }
                      className={`${inputClassName} tabular-nums`}
                    />
                    {minPrice.invalid && (
                      <p className={fieldErrorClassName}>{PRICE_FORMAT_ERROR}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="search-max-price" className={labelClassName}>
                      Max price (INR)
                    </label>
                    <input
                      id="search-max-price"
                      inputMode="decimal"
                      placeholder="Max"
                      value={maxPriceInput}
                      onChange={(changeEvent) =>
                        setMaxPriceInput(changeEvent.target.value)
                      }
                      className={`${inputClassName} tabular-nums`}
                    />
                    {maxPrice.invalid && (
                      <p className={fieldErrorClassName}>{PRICE_FORMAT_ERROR}</p>
                    )}
                    {priceRangeInvalid && (
                      <p className={fieldErrorClassName}>{PRICE_RANGE_ERROR}</p>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={clearFilters}
                className={`${secondaryButtonClassName} mt-5 w-full`}
              >
                Clear filters
              </button>
            </div>
          </div>
        </form>

        <section aria-label="Events" className="min-w-0">
          {error && <ErrorAlert message={error} issues={fieldIssues} />}

          {loading && <EventListSkeleton label="Loading events…" />}

          {result && result.total > 0 && (
            <p className="font-mono text-xs tracking-[0.18em] text-ink-mute uppercase">
              {formatCount(result.total)}{' '}
              {result.total === 1 ? 'event' : 'events'}
              {hasActiveFilters ? ' found' : ' on the programme'}
            </p>
          )}

          {result && result.total === 0 && (
            <div className="mt-1 rounded-2xl border-2 border-dashed border-line-strong bg-cream/70 px-6 py-12 text-center">
              <TicketIcon
                className="mx-auto size-10 text-line-strong"
                strokeWidth={1.5}
              />
              <p className="mt-4 font-display text-xl font-semibold tracking-tight text-ink">
                {hasActiveFilters
                  ? 'No events match your filters.'
                  : 'No upcoming events yet.'}
              </p>
              {hasActiveFilters && (
                <p className="mx-auto mt-2 max-w-sm text-sm text-ink-mute">
                  Try a different name, venue, date range, or price — or
                  clear the filters to see the whole programme.
                </p>
              )}
            </div>
          )}

          {/* While a price draft is invalid the URL (and therefore the results
              below) still holds the previous valid query; likewise while the
              next filtered page is still loading (keepPreviousData): dim and
              inert those stale results so they cannot be mistaken for current. */}
          <div
            inert={pricesInvalid || showingPrevious}
            className={`transition-opacity duration-150 ease-out-strong ${
              pricesInvalid || showingPrevious
                ? 'pointer-events-none opacity-40'
                : 'opacity-100'
            }`}
          >
            {result && result.data.length > 0 && (
              <ul className="mt-4 space-y-4">
                {result.data.map((event, index) => (
                  <li
                    key={event.id}
                    style={{
                      animationDelay: `${Math.min(index, 8) * 45}ms`,
                    }}
                    className="flex animate-rise overflow-hidden rounded-2xl border border-line bg-cream shadow-ticket transition-[transform,box-shadow] duration-200 ease-out-strong hover:-translate-y-0.5 hover:shadow-ticket-hover"
                  >
                    <span
                      aria-hidden="true"
                      className={`w-1.5 shrink-0 ${categoryBarClassName[event.category] ?? categoryBarClassName.other}`}
                    />
                    <div className="hidden shrink-0 border-r border-dashed border-line-strong bg-paper/70 sm:flex">
                      <EventDateStub startsAt={event.startsAt} />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col lg:flex-row">
                      <div className="min-w-0 flex-1 p-5">
                        <Link
                          to={`/events/${event.id}`}
                          dir="auto"
                          className="font-display text-[1.4rem] leading-snug font-semibold tracking-tight text-ink underline-offset-4 [overflow-wrap:anywhere] transition-[color,opacity] duration-150 ease-out-strong hover:text-marquee hover:underline active:opacity-70"
                        >
                          {event.name}
                        </Link>
                        <EventMeta event={event} />
                      </div>
                      <div className="shrink-0 border-t border-dashed border-line-strong bg-white/60 px-5 pb-5 lg:flex lg:w-64 lg:items-center lg:justify-center lg:border-t-0 lg:border-l lg:px-0 lg:py-2">
                        <div className="lg:px-2">
                          <BookingControl event={event} />
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {result && result.total > 0 && (
              <div className="mt-6 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => goToPage(page - 1)}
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
                  onClick={() => goToPage(page + 1)}
                  disabled={page >= totalPages}
                  className={`${secondaryButtonClassName} inline-flex items-center gap-1.5`}
                >
                  Next
                  <ArrowRightIcon className="size-4" strokeWidth={2} />
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  )
}
