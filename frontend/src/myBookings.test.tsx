import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { AuthProvider } from './auth/AuthContext'
import type { Booking, BookingEventSummary, EventItem } from './api/client'
import { formatEventStart } from './format'
import {
  errorBody,
  mockApiFetch,
  regularUser,
  type FetchHandler,
} from './test/mockApi'

const UPCOMING_START = new Date(Date.now() + 7 * 86_400_000).toISOString()
const PAST_START = new Date(Date.now() - 86_400_000).toISOString()

function eventSummary(overrides: Partial<BookingEventSummary> = {}): BookingEventSummary {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    eventCode: 'ROCK-FEST',
    name: 'Rock Fest',
    venue: 'City Arena',
    category: 'concert',
    startsAt: UPCOMING_START,
    pricePaise: 150000,
    ...overrides,
  }
}

function bookingFixture(overrides: Partial<Booking> = {}): Booking {
  return {
    id: '33333333-3333-4333-8333-333333333331',
    userId: regularUser.id,
    eventId: '00000000-0000-4000-8000-000000000001',
    tickets: 3,
    totalPricePaise: 450000,
    status: 'confirmed',
    createdAt: '2026-12-12T10:00:00.000Z',
    updatedAt: '2026-12-12T10:00:00.000Z',
    event: eventSummary(),
    ...overrides,
  }
}

function eventFixture(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    eventCode: 'ROCK-FEST',
    name: 'Rock Fest',
    venue: 'City Arena',
    category: 'concert',
    startsAt: UPCOMING_START,
    pricePaise: 150000,
    capacity: 100,
    seatsAvailable: 97,
    hasBookings: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  }
}

interface BookingsServerOptions {
  /** Force a cancel response instead of applying it to the server state. */
  forcedCancelResult?: { status: number; body: unknown }
}

interface BookingsServerState {
  events: EventItem[]
  bookings: Booking[]
}

/**
 * An in-memory stand-in for the bookings API: reads reflect the mutable
 * server bookings (with status filtering and pagination applied), a
 * successful cancel flips the server booking to cancelled and restores
 * the server event's seats, and a successful book appends a booking and
 * decrements server seats — so only refetches can show the new state.
 */
function bookingsServer(
  state: BookingsServerState,
  options: BookingsServerOptions = {},
) {
  const cancelRequests: string[] = []
  const bookRequests: { eventId: string; tickets: unknown }[] = []
  const handler: FetchHandler = (url, init) => {
    if (url.endsWith('/api/auth/me')) return { status: 200, body: regularUser }

    if (url.includes('/api/bookings/me')) {
      const params = new URL(url).searchParams
      const status = params.get('status')
      const filtered = state.bookings.filter(
        (booking) => status === null || booking.status === status,
      )
      const page = Number(params.get('page') ?? '1')
      const limit = Number(params.get('limit') ?? '20')
      const start = (page - 1) * limit
      return {
        status: 200,
        body: {
          data: filtered
            .slice(start, start + limit)
            .map((booking) => ({ ...booking, event: { ...booking.event } })),
          page,
          limit,
          total: filtered.length,
        },
      }
    }

    const cancelMatch = /\/api\/bookings\/([^/?]+)\/cancel$/.exec(url)
    if (cancelMatch && init.method === 'POST') {
      const bookingId = cancelMatch[1] as string
      cancelRequests.push(bookingId)
      if (options.forcedCancelResult) return options.forcedCancelResult
      const found = state.bookings.find((booking) => booking.id === bookingId)
      if (!found) {
        return { status: 404, body: errorBody('not_found', 'Booking not found.') }
      }
      if (found.eventId) {
        const serverEvent = state.events.find((event) => event.id === found.eventId)
        if (serverEvent) serverEvent.seatsAvailable += found.tickets
      }
      found.status = 'cancelled'
      return { status: 200, body: { ...found, event: { ...found.event } } }
    }

    const bookMatch = /\/api\/events\/([^/?]+)\/book$/.exec(url)
    if (bookMatch && init.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { tickets?: unknown }
      const found = state.events.find((event) => event.id === bookMatch[1])
      bookRequests.push({ eventId: bookMatch[1] as string, tickets: body.tickets })
      if (!found || typeof body.tickets !== 'number') {
        return { status: 404, body: errorBody('not_found', 'Event not found.') }
      }
      found.seatsAvailable -= body.tickets
      const booking: Booking = {
        id: '33333333-3333-4333-8333-333333333339',
        userId: regularUser.id,
        eventId: found.id,
        tickets: body.tickets,
        totalPricePaise: body.tickets * found.pricePaise,
        status: 'confirmed',
        createdAt: '2026-12-12T18:00:00.000Z',
        updatedAt: '2026-12-12T18:00:00.000Z',
        event: {
          id: found.id,
          eventCode: found.eventCode,
          name: found.name,
          venue: found.venue,
          category: found.category,
          startsAt: found.startsAt,
          pricePaise: found.pricePaise,
        },
      }
      state.bookings.unshift(booking)
      return { status: 201, body: { ...booking, event: { ...booking.event } } }
    }

    // Reads return fresh copies, like real JSON parsing: returning the
    // mutable server objects would make refetches look unchanged.
    if (url.includes('/api/events/search?') || url.includes('/api/events?')) {
      return {
        status: 200,
        body: {
          data: state.events.map((event) => ({ ...event })),
          page: 1,
          limit: 20,
          total: state.events.length,
        },
      }
    }

    const detail = /\/api\/events\/([^/?]+)$/.exec(url)
    if (detail) {
      const found = state.events.find((event) => event.id === detail[1])
      if (found) return { status: 200, body: { ...found } }
      return { status: 404, body: errorBody('not_found', 'Event not found.') }
    }

    return { status: 404, body: errorBody('not_found') }
  }
  return { handler, cancelRequests, bookRequests }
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

async function bookingItem(name: string): Promise<HTMLElement> {
  const item = (await screen.findByText(name)).closest('li')
  if (!item) throw new Error(`No list item for ${name}`)
  return item
}

describe('my bookings', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    localStorage.clear()
  })

  it("lists the caller's bookings with status, event details, local start time, and INR total, including cancelled ones", async () => {
    const cancelled = bookingFixture({
      id: '33333333-3333-4333-8333-333333333332',
      tickets: 1,
      totalPricePaise: 90000,
      status: 'cancelled',
      event: eventSummary({
        id: '00000000-0000-4000-8000-000000000002',
        eventCode: 'JAZZ-NIGHT',
        name: 'Jazz Night',
        venue: 'Blue Room',
        category: 'theatre',
        pricePaise: 90000,
      }),
    })
    const { handler } = bookingsServer({ events: [], bookings: [bookingFixture(), cancelled] })
    renderApp('/my-bookings', handler)

    const confirmedItem = within(await bookingItem('Rock Fest'))
    expect(confirmedItem.getByText(/confirmed/i)).toBeInTheDocument()
    expect(confirmedItem.getByText(/city arena/i)).toBeInTheDocument()
    expect(confirmedItem.getByText(/concert/i)).toBeInTheDocument()
    expect(
      confirmedItem.getByText(formatEventStart(UPCOMING_START), { exact: false }),
    ).toBeInTheDocument()
    expect(confirmedItem.getByText(/3 tickets/i)).toBeInTheDocument()
    expect(confirmedItem.getByText(/4,500\.00/)).toBeInTheDocument()

    const cancelledItem = within(await bookingItem('Jazz Night'))
    expect(cancelledItem.getByText(/cancelled/i)).toBeInTheDocument()
    expect(cancelledItem.getByText(/900\.00/)).toBeInTheDocument()
  })

  it('filters bookings by status', async () => {
    const cancelled = bookingFixture({
      id: '33333333-3333-4333-8333-333333333332',
      status: 'cancelled',
      event: eventSummary({
        id: '00000000-0000-4000-8000-000000000002',
        eventCode: 'JAZZ-NIGHT',
        name: 'Jazz Night',
      }),
    })
    const { handler } = bookingsServer({ events: [], bookings: [bookingFixture(), cancelled] })
    renderApp('/my-bookings', handler)
    const user = userEvent.setup()

    await bookingItem('Rock Fest')
    const statusSelect = screen.getByLabelText(/status/i)

    await user.selectOptions(statusSelect, 'cancelled')
    expect(await screen.findByText('Jazz Night')).toBeInTheDocument()
    expect(screen.queryByText('Rock Fest')).not.toBeInTheDocument()

    await user.selectOptions(statusSelect, 'confirmed')
    expect(await screen.findByText('Rock Fest')).toBeInTheDocument()
    expect(screen.queryByText('Jazz Night')).not.toBeInTheDocument()

    await user.selectOptions(statusSelect, '')
    expect(await screen.findByText('Jazz Night')).toBeInTheDocument()
    expect(screen.getByText('Rock Fest')).toBeInTheDocument()
  })

  it('shows an empty state when there are no bookings', async () => {
    const { handler } = bookingsServer({ events: [], bookings: [] })
    renderApp('/my-bookings', handler)

    expect(await screen.findByText(/no bookings/i)).toBeInTheDocument()
  })

  it('shows the cancel action only for confirmed bookings whose event has not started', async () => {
    const started = bookingFixture({
      id: '33333333-3333-4333-8333-333333333333',
      status: 'confirmed',
      event: eventSummary({
        id: '00000000-0000-4000-8000-000000000003',
        eventCode: 'PAST-GIG',
        name: 'Past Gig',
        startsAt: PAST_START,
      }),
    })
    const cancelledUpcoming = bookingFixture({
      id: '33333333-3333-4333-8333-333333333334',
      status: 'cancelled',
      event: eventSummary({
        id: '00000000-0000-4000-8000-000000000004',
        eventCode: 'QUEUED-GIG',
        name: 'Queued Gig',
      }),
    })
    const { handler } = bookingsServer({
      events: [],
      bookings: [bookingFixture(), started, cancelledUpcoming],
    })
    renderApp('/my-bookings', handler)

    const upcoming = within(await bookingItem('Rock Fest'))
    expect(upcoming.getByRole('button', { name: /cancel booking/i })).toBeInTheDocument()

    const startedItem = within(await bookingItem('Past Gig'))
    expect(
      startedItem.queryByRole('button', { name: /cancel booking/i }),
    ).not.toBeInTheDocument()

    const cancelledItem = within(await bookingItem('Queued Gig'))
    expect(
      cancelledItem.queryByRole('button', { name: /cancel booking/i }),
    ).not.toBeInTheDocument()
  })

  it('cancels after confirming, refreshes the booking to cancelled, and refreshes event seat counts', async () => {
    const serverEvent = eventFixture({ seatsAvailable: 97 })
    const booking = bookingFixture()
    const { handler, cancelRequests } = bookingsServer({
      events: [serverEvent],
      bookings: [booking],
    })
    renderApp('/my-bookings', handler)
    const user = userEvent.setup()

    const item = within(await bookingItem('Rock Fest'))
    await user.click(item.getByRole('button', { name: /cancel booking/i }))

    // Backing out of the confirmation changes nothing.
    await user.click(item.getByRole('button', { name: /keep booking/i }))
    expect(cancelRequests).toHaveLength(0)

    await user.click(item.getByRole('button', { name: /cancel booking/i }))
    await user.click(item.getByRole('button', { name: /^confirm cancellation$/i }))

    expect(cancelRequests).toEqual([booking.id])
    expect(await item.findByText(/cancelled/i)).toBeInTheDocument()
    expect(
      item.queryByRole('button', { name: /cancel booking/i }),
    ).not.toBeInTheDocument()
    expect(serverEvent.seatsAvailable).toBe(100)

    // The dashboard seat count comes from a refetch, not local state.
    await user.click(screen.getByRole('link', { name: /^home$/i }))
    expect(await screen.findByText(/100 seats available/)).toBeInTheDocument()
  })

  it('surfaces the server rejection when the event has just started', async () => {
    const booking = bookingFixture()
    const { handler, cancelRequests } = bookingsServer(
      { events: [], bookings: [booking] },
      {
        forcedCancelResult: {
          status: 409,
          body: errorBody('event_already_started', 'This event has already started.'),
        },
      },
    )
    renderApp('/my-bookings', handler)
    const user = userEvent.setup()

    const item = within(await bookingItem('Rock Fest'))
    await user.click(item.getByRole('button', { name: /cancel booking/i }))
    await user.click(item.getByRole('button', { name: /^confirm cancellation$/i }))

    expect(cancelRequests).toEqual([booking.id])
    expect(await item.findByRole('alert')).toHaveTextContent(
      'This event has already started.',
    )
    expect(item.getByText(/confirmed/i)).toBeInTheDocument()
  })

  it('keeps a cancellation rejection visible after the event starts while the page is open', async () => {
    const startsSoon = new Date(Date.now() + 10_000).toISOString()
    vi.useFakeTimers()
    const booking = bookingFixture({
      event: eventSummary({ startsAt: startsSoon }),
    })
    const { handler } = bookingsServer(
      { events: [], bookings: [booking] },
      {
        forcedCancelResult: {
          status: 409,
          body: errorBody('event_already_started', 'This event has already started.'),
        },
      },
    )
    renderApp('/my-bookings', handler)
    // Flush the auth restore and bookings fetch under fake timers.
    for (let attempt = 0; attempt < 5; attempt++) {
      await act(async () => {
        vi.advanceTimersByTime(1_000)
      })
    }
    const item = within(screen.getByText('Rock Fest').closest('li') as HTMLElement)

    // fireEvent (not userEvent): userEvent sleeps on timers that are fake
    // here, while synchronous clicks plus act flushes drive the mutation.
    await act(async () => {
      fireEvent.click(item.getByRole('button', { name: /cancel booking/i }))
    })
    await act(async () => {
      fireEvent.click(item.getByRole('button', { name: /^confirm cancellation$/i }))
    })
    expect(item.getByRole('alert')).toHaveTextContent(
      'This event has already started.',
    )

    // The starting check refreshes every 30s: advancing past the event
    // start flips cancel eligibility off on the rerender, which must not
    // unmount (and thereby swallow) the rejection just shown.
    act(() => {
      vi.advanceTimersByTime(31_000)
    })
    expect(item.getByRole('alert')).toHaveTextContent(
      'This event has already started.',
    )
    expect(item.queryByRole('button', { name: /cancel booking/i })).not.toBeInTheDocument()
  })

  it('shows a booking made on the dashboard in My Bookings without a reload', async () => {
    const serverEvent = eventFixture({ seatsAvailable: 100 })
    const { handler, bookRequests } = bookingsServer({
      events: [serverEvent],
      bookings: [],
    })
    renderApp('/my-bookings', handler)
    const user = userEvent.setup()

    // Visit history first (caching the empty list), then book from Home.
    expect(await screen.findByText(/no bookings/i)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /^home$/i }))

    const dashboardItem = within(
      (await screen.findByText('Rock Fest')).closest('li') as HTMLElement,
    )
    const ticketsInput = await dashboardItem.findByLabelText(/tickets/i)
    await user.clear(ticketsInput)
    await user.type(ticketsInput, '2')
    await user.click(dashboardItem.getByRole('button', { name: /^book$/i }))
    expect(bookRequests).toEqual([{ eventId: serverEvent.id, tickets: 2 }])
    expect(await dashboardItem.findByText(/booked 2 tickets/i)).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: /my bookings/i }))
    const item = within(await bookingItem('Rock Fest'))
    expect(item.getByText(/2 tickets/i)).toBeInTheDocument()
    expect(item.getByText(/confirmed/i)).toBeInTheDocument()
    expect(item.getByText(/3,000\.00/)).toBeInTheDocument()
  })
})
