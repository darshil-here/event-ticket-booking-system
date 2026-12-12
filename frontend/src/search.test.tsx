import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { AuthProvider } from './auth/AuthContext'
import type { EventItem } from './api/client'
import {
  errorBody,
  mockApiFetch,
  regularUser,
  type FetchHandler,
} from './test/mockApi'

const CATEGORIES = ['concert', 'conference', 'sports', 'theatre', 'other']

function eventFixture(index: number, overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    eventCode: `EVENT-${index}`,
    name: `Event ${index}`,
    venue: 'City Arena',
    category: 'concert',
    startsAt: '2026-12-20T18:30:00.000Z',
    pricePaise: 150000,
    capacity: 100,
    seatsAvailable: 100,
    hasBookings: false,
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    ...overrides,
  }
}

function validationBody(field: string, message: string) {
  return {
    error: {
      code: 'validation_error',
      message: 'Validation failed.',
      details: [{ field, message }],
    },
  }
}

/**
 * A mock search server: honours the API parameter names, fixed limit 20,
 * and the invalid hand-edited cases the real server rejects with 400.
 */
function searchHandler(
  events: EventItem[],
  requests: string[],
): FetchHandler {
  return (url) => {
    if (url.endsWith('/api/auth/me')) return { status: 200, body: regularUser }
    if (url.includes('/api/events/search?')) {
      requests.push(url)
      const params = new URL(url).searchParams

      for (const key of [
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
      ]) {
        if (params.getAll(key).length > 1) {
          return {
            status: 400,
            body: validationBody(key, `${key} must be a single value.`),
          }
        }
      }

      const pageRaw = params.get('page')
      if (pageRaw !== null && (!/^\d+$/.test(pageRaw) || Number(pageRaw) < 1)) {
        return {
          status: 400,
          body: validationBody('page', 'Page must be a positive whole number.'),
        }
      }
      const category = params.get('category')
      if (category !== null && !CATEGORIES.includes(category)) {
        return {
          status: 400,
          body: validationBody(
            'category',
            `Category must be one of: ${CATEGORIES.join(', ')}.`,
          ),
        }
      }
      const minPrice = params.get('minPricePaise')
      const maxPrice = params.get('maxPricePaise')
      if (
        minPrice !== null &&
        maxPrice !== null &&
        Number(minPrice) > Number(maxPrice)
      ) {
        return {
          status: 400,
          body: validationBody(
            'maxPricePaise',
            'Max price must be on or after min price.',
          ),
        }
      }

      let filtered = [...events]
      const name = params.get('name')?.toLowerCase()
      if (name) {
        filtered = filtered.filter((event) =>
          event.name.toLowerCase().includes(name),
        )
      }
      const venue = params.get('venue')?.toLowerCase()
      if (venue) {
        filtered = filtered.filter((event) =>
          event.venue.toLowerCase().includes(venue),
        )
      }
      if (category !== null) {
        filtered = filtered.filter((event) => event.category === category)
      }
      const from = params.get('from')
      if (from !== null) {
        filtered = filtered.filter(
          (event) => Date.parse(event.startsAt) >= Date.parse(from),
        )
      }
      const to = params.get('to')
      if (to !== null) {
        filtered = filtered.filter(
          (event) => Date.parse(event.startsAt) <= Date.parse(to),
        )
      }
      if (minPrice !== null) {
        filtered = filtered.filter(
          (event) => event.pricePaise >= Number(minPrice),
        )
      }
      if (maxPrice !== null) {
        filtered = filtered.filter(
          (event) => event.pricePaise <= Number(maxPrice),
        )
      }

      const page = pageRaw === null ? 1 : Number(pageRaw)
      const start = (page - 1) * 20
      return {
        status: 200,
        body: {
          data: filtered.slice(start, start + 20),
          page,
          limit: 20,
          total: filtered.length,
        },
      }
    }
    if (url.includes('/api/events?')) {
      const page = Number(new URL(url).searchParams.get('page') ?? '1')
      const start = (page - 1) * 20
      return {
        status: 200,
        body: {
          data: events.slice(start, start + 20),
          page,
          limit: 20,
          total: events.length,
        },
      }
    }
    const detail = /\/api\/events\/([^/?]+)$/.exec(url)
    if (detail) {
      const found = events.find((event) => event.id === detail[1])
      if (found) return { status: 200, body: found }
      return { status: 404, body: errorBody('not_found', 'Event not found.') }
    }
    return { status: 404, body: errorBody('not_found') }
  }
}

function renderApp(route: string, handler: FetchHandler) {
  localStorage.setItem('accessToken', 'stored-token')
  mockApiFetch(handler)
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  )
}

function searchRequests(requests: string[]): string[] {
  return requests.filter((url) => url.includes('/api/events/search?'))
}

describe('dashboard search and URL-synced filters', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    localStorage.clear()
  })

  it('debounces name and venue text inputs by 300ms before updating the URL', async () => {
    const events = [
      eventFixture(1, { name: 'Rock Fest', venue: 'City Arena' }),
      eventFixture(2, { name: 'Jazz Night', venue: 'Grand Hall' }),
    ]
    const requests: string[] = []
    renderApp('/', searchHandler(events, requests))

    expect(await screen.findByText('Jazz Night')).toBeInTheDocument()

    // Rapid changes in the same tick coalesce into one debounced update:
    // synchronously after the changes, no name query can have fired yet.
    const nameInput = screen.getByLabelText('Name')
    fireEvent.change(nameInput, { target: { value: 'r' } })
    fireEvent.change(nameInput, { target: { value: 'ro' } })
    fireEvent.change(nameInput, { target: { value: 'rock' } })
    expect(nameInput).toHaveValue('rock')
    expect(
      searchRequests(requests).some((url) =>
        new URL(url).searchParams.has('name'),
      ),
    ).toBe(false)

    await waitFor(() =>
      expect(
        searchRequests(requests)
          .map((url) => new URL(url).searchParams.get('name'))
          .filter((name) => name !== null),
      ).toEqual(['rock']),
    )
    await waitFor(() =>
      expect(screen.queryByText('Jazz Night')).not.toBeInTheDocument(),
    )
    expect(screen.getByText('Rock Fest')).toBeInTheDocument()

    // Venue debounces the same way, preserving the name filter.
    const venueInput = screen.getByLabelText('Venue')
    fireEvent.change(venueInput, { target: { value: 'city' } })
    expect(
      searchRequests(requests).some(
        (url) => new URL(url).searchParams.get('venue') === 'city',
      ),
    ).toBe(false)

    await waitFor(() =>
      expect(
        searchRequests(requests).some((url) => {
          const params = new URL(url).searchParams
          return params.get('name') === 'rock' && params.get('venue') === 'city'
        }),
      ).toBe(true),
    )
  })

  it('restores filter values and page from the URL on load, sending API parameter names with limit 20', async () => {
    const requests: string[] = []
    const events = Array.from({ length: 21 }, (_, index) =>
      eventFixture(index + 1, { name: `Rock Event ${index + 1}` }),
    )

    renderApp(
      '/?name=rock&category=concert&page=2',
      searchHandler(events, requests),
    )

    expect(await screen.findByText('Rock Event 21')).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('rock')
    expect(screen.getByLabelText('Category')).toHaveValue('concert')
    expect(screen.getByText(/page 2 of 2/i)).toBeInTheDocument()
    expect(searchRequests(requests)[0]).toContain(
      '/api/events/search?name=rock&category=concert&page=2&limit=20',
    )
  })

  it('applies category immediately and maps chosen local days to start/end-of-day UTC instants', async () => {
    const requests: string[] = []
    const events = [
      eventFixture(1, {
        name: 'Rock Fest',
        category: 'concert',
        startsAt: '2026-12-20T18:30:00.000Z',
      }),
      eventFixture(2, {
        name: 'Jazz Night',
        category: 'conference',
        startsAt: '2026-12-21T10:00:00.000Z',
      }),
    ]
    renderApp('/', searchHandler(events, requests))
    const user = userEvent.setup()
    expect(await screen.findByText('Rock Fest')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Category'), 'concert')

    await waitFor(() =>
      expect(
        searchRequests(requests).some((url) =>
          url.includes('category=concert'),
        ),
      ).toBe(true),
    )

    fireEvent.change(screen.getByLabelText('From'), {
      target: { value: '2026-12-20' },
    })
    fireEvent.change(screen.getByLabelText('To'), {
      target: { value: '2026-12-21' },
    })

    await waitFor(() => {
      const dated = searchRequests(requests).filter((url) =>
        url.includes('from='),
      )
      expect(dated.length).toBeGreaterThan(0)
      const params = new URL(dated[dated.length - 1] as string).searchParams
      expect(params.get('from')).toBe(new Date(2026, 11, 20).toISOString())
      expect(params.get('to')).toBe(
        new Date(2026, 11, 21, 23, 59, 59, 999).toISOString(),
      )
      expect(params.get('category')).toBe('concert')
    })
  })

  it('converts rupee prices to integer paise, treats blank as unbounded, and resets the page on change', async () => {
    const requests: string[] = []
    const events = Array.from({ length: 21 }, (_, index) =>
      eventFixture(index + 1, { pricePaise: 150050 }),
    )

    renderApp('/?page=2', searchHandler(events, requests))
    const user = userEvent.setup()
    expect(await screen.findByText('Event 21')).toBeInTheDocument()

    await user.type(screen.getByLabelText(/min price/i), '1500.50')

    await waitFor(() => {
      const matching = searchRequests(requests).filter((url) => {
        const params = new URL(url).searchParams
        return params.get('minPricePaise') === '150050'
      })
      expect(matching.length).toBeGreaterThan(0)
      // A filter change reset the page: no page=2 on the new query.
      expect(new URL(matching[matching.length - 1] as string).searchParams.get('page')).toBeNull()
    })

    await user.clear(screen.getByLabelText(/min price/i))
    await user.type(screen.getByLabelText(/max price/i), '2000')

    await waitFor(() => {
      const matching = searchRequests(requests).filter((url) => {
        const params = new URL(url).searchParams
        return (
          params.get('maxPricePaise') === '200000' &&
          params.get('minPricePaise') === null
        )
      })
      expect(matching.length).toBeGreaterThan(0)
    })
  })

  it('shows inline price validation instead of firing an invalid query', async () => {
    const requests: string[] = []
    renderApp('/', searchHandler([eventFixture(1)], requests))
    const user = userEvent.setup()
    expect(await screen.findByText('Event 1')).toBeInTheDocument()
    const initialCount = searchRequests(requests).length

    await user.type(screen.getByLabelText(/min price/i), '-5')
    expect(
      await screen.findByText(/non-negative price in rupees/i),
    ).toBeInTheDocument()

    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(searchRequests(requests)).toHaveLength(initialCount)

    await user.clear(screen.getByLabelText(/min price/i))
    await user.type(screen.getByLabelText(/min price/i), '2000')
    await user.type(screen.getByLabelText(/max price/i), '1000')

    expect(
      await screen.findByText(/minimum price must not exceed maximum price/i),
    ).toBeInTheDocument()

    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(
      searchRequests(requests).some((url) =>
        url.includes('maxPricePaise=100000'),
      ),
    ).toBe(false)
    expect(
      searchRequests(requests).some((url) =>
        url.includes('minPricePaise=200000'),
      ),
    ).toBe(false)
  })

  it('clear-filters removes all parameters and returns to the unfiltered first page', async () => {
    const requests: string[] = []
    const events = [
      ...Array.from({ length: 21 }, (_, index) =>
        eventFixture(index + 1, { name: `Rock Event ${index + 1}` }),
      ),
      eventFixture(22, { name: 'Jazz Night', category: 'conference' }),
    ]

    renderApp(
      '/?name=rock&category=concert&page=2&minPricePaise=100',
      searchHandler(events, requests),
    )
    const user = userEvent.setup()
    expect(await screen.findByText('Rock Event 21')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /clear filters/i }))

    await waitFor(() => {
      const all = searchRequests(requests)
      const latest = new URL(all[all.length - 1] as string).searchParams
      expect(latest.get('name')).toBeNull()
      expect(latest.get('category')).toBeNull()
      expect(latest.get('minPricePaise')).toBeNull()
      expect(latest.get('page')).toBeNull()
    })
    expect(screen.getByLabelText('Name')).toHaveValue('')
    expect(screen.getByLabelText('Category')).toHaveValue('')
    expect(screen.getByText(/page 1 of 2/i)).toBeInTheDocument()
    expect(screen.getByText('Rock Event 1')).toBeInTheDocument()
  })

  it('pages within filtered results without losing the filters', async () => {
    const requests: string[] = []
    const events = [
      ...Array.from({ length: 21 }, (_, index) =>
        eventFixture(index + 1, { name: `Rock Event ${index + 1}` }),
      ),
      eventFixture(22, { name: 'Jazz Night' }),
    ]

    renderApp('/?name=rock', searchHandler(events, requests))
    const user = userEvent.setup()
    expect(await screen.findByText('Rock Event 1')).toBeInTheDocument()
    expect(screen.queryByText('Jazz Night')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /next/i }))

    expect(await screen.findByText('Rock Event 21')).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('rock')
    expect(
      searchRequests(requests).some((url) => {
        const params = new URL(url).searchParams
        return params.get('name') === 'rock' && params.get('page') === '2'
      }),
    ).toBe(true)
  })

  it('surfaces the server error for a hand-edited invalid category without crashing', async () => {
    const requests: string[] = []
    renderApp(
      '/?category=party',
      searchHandler([eventFixture(1)], requests),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Category must be one of: concert, conference, sports, theatre, other.',
    )
    expect(
      screen.getByRole('heading', { name: /upcoming events/i }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toBeInTheDocument()
  })

  it('surfaces the server error for a hand-edited inverted price range without crashing', async () => {
    const requests: string[] = []
    renderApp(
      '/?minPricePaise=200000&maxPricePaise=100000',
      searchHandler([eventFixture(1)], requests),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Max price must be on or after min price.',
    )
    expect(screen.getByLabelText(/min price/i)).toBeInTheDocument()
  })

  it('restores venue, date, and price inputs from the URL on load', async () => {
    const requests: string[] = []
    const events = [
      eventFixture(1, {
        name: 'Rock Fest',
        venue: 'City Arena',
        pricePaise: 150050,
        startsAt: '2026-12-20T18:30:00.000Z',
      }),
    ]
    const query = new URLSearchParams({
      venue: 'City Arena',
      from: new Date(2026, 11, 20).toISOString(),
      to: new Date(2026, 11, 21, 23, 59, 59, 999).toISOString(),
      minPricePaise: '150050',
      maxPricePaise: '200000',
    })

    renderApp(`/?${query.toString()}`, searchHandler(events, requests))

    expect(await screen.findByText('Rock Fest')).toBeInTheDocument()
    expect(screen.getByLabelText('Venue')).toHaveValue('City Arena')
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-20')
    expect(screen.getByLabelText('To')).toHaveValue('2026-12-21')
    expect(screen.getByLabelText(/min price/i)).toHaveValue('1500.50')
    expect(screen.getByLabelText(/max price/i)).toHaveValue('2000')
  })

  it('clear-filters discards typed text and invalid price drafts that never reached the URL', async () => {
    const requests: string[] = []
    const events = [
      eventFixture(1, { name: 'Rock Fest' }),
      eventFixture(2, { name: 'Jazz Night' }),
    ]
    renderApp('/', searchHandler(events, requests))
    const user = userEvent.setup()
    expect(await screen.findByText('Jazz Night')).toBeInTheDocument()

    // Type but do not wait for the debounce, and enter an invalid price
    // that is only ever a local draft.
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'rock' },
    })
    fireEvent.change(screen.getByLabelText(/min price/i), {
      target: { value: '-5' },
    })
    expect(
      screen.getByText(/non-negative price in rupees/i),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /clear filters/i }))

    expect(screen.getByLabelText('Name')).toHaveValue('')
    expect(screen.getByLabelText(/min price/i)).toHaveValue('')
    expect(
      screen.queryByText(/non-negative price in rupees/i),
    ).not.toBeInTheDocument()

    // The pending debounce must not reinstate the cleared drafts.
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(
      searchRequests(requests).some((url) => {
        const params = new URL(url).searchParams
        return params.get('name') === 'rock' || params.has('minPricePaise')
      }),
    ).toBe(false)
    expect(screen.getByText('Jazz Night')).toBeInTheDocument()
  })

  it('surfaces the server error for hand-edited repeated parameters without crashing', async () => {
    const requests: string[] = []
    renderApp(
      '/?name=rock&name=jazz',
      searchHandler([eventFixture(1)], requests),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /name must be a single value/i,
    )
    expect(
      screen.getByRole('heading', { name: /upcoming events/i }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toBeInTheDocument()
  })

  it('surfaces the server error for a hand-edited invalid page without crashing', async () => {
    const requests: string[] = []
    renderApp('/?page=abc', searchHandler([eventFixture(1)], requests))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Page must be a positive whole number.',
    )
    expect(
      screen.getByRole('heading', { name: /upcoming events/i }),
    ).toBeInTheDocument()
  })
})

function HistoryProbe() {
  const navigate = useNavigate()
  return (
    <div>
      <button type="button" onClick={() => navigate(-1)}>
        Probe back
      </button>
      <button type="button" onClick={() => navigate(1)}>
        Probe forward
      </button>
    </div>
  )
}

describe('dashboard filter history navigation', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('restores the filtered view on browser back and forward', async () => {
    const events = [
      eventFixture(1, { name: 'Rock Fest' }),
      eventFixture(2, { name: 'Jazz Night' }),
    ]
    const requests: string[] = []
    localStorage.setItem('accessToken', 'stored-token')
    mockApiFetch(searchHandler(events, requests))
    render(
      <MemoryRouter initialEntries={['/', '/?name=rock']} initialIndex={1}>
        <AuthProvider>
          <App />
        </AuthProvider>
        <HistoryProbe />
      </MemoryRouter>,
    )
    const user = userEvent.setup()

    expect(await screen.findByText('Rock Fest')).toBeInTheDocument()
    expect(screen.queryByText('Jazz Night')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('rock')

    await user.click(screen.getByRole('button', { name: /probe back/i }))

    expect(await screen.findByText('Jazz Night')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByLabelText('Name')).toHaveValue(''),
    )

    await user.click(screen.getByRole('button', { name: /probe forward/i }))

    await waitFor(() =>
      expect(screen.getByLabelText('Name')).toHaveValue('rock'),
    )
    await waitFor(() =>
      expect(screen.queryByText('Jazz Night')).not.toBeInTheDocument(),
    )
  })

  it('does not push a duplicate history entry when text filters settle unchanged', async () => {
    const events = [
      eventFixture(1, { name: 'Rock Fest' }),
      eventFixture(2, { name: 'Jazz Night' }),
    ]
    const requests: string[] = []
    localStorage.setItem('accessToken', 'stored-token')
    mockApiFetch(searchHandler(events, requests))
    render(
      <MemoryRouter initialEntries={['/', '/?name=rock']} initialIndex={1}>
        <AuthProvider>
          <App />
        </AuthProvider>
        <HistoryProbe />
      </MemoryRouter>,
    )
    const user = userEvent.setup()

    expect(await screen.findByText('Rock Fest')).toBeInTheDocument()

    // Let the debounce settle at idle: it must not navigate.
    await new Promise((resolve) => setTimeout(resolve, 400))

    await user.click(screen.getByRole('button', { name: /probe back/i }))

    // One back press reaches the unfiltered entry directly.
    expect(await screen.findByText('Jazz Night')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByLabelText('Name')).toHaveValue(''),
    )
  })
})
