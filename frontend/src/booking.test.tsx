import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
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

function eventFixture(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    eventCode: 'ROCK-FEST',
    name: 'Rock Fest',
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

interface BookRequest {
  eventId: string
  tickets: unknown
}

interface BookingServerOptions {
  /** Force a book response instead of applying it to the server state. */
  forcedBookResult?: { status: number; body: unknown }
}

/**
 * An in-memory stand-in for the booking API: listing/detail reads reflect
 * the mutable server events, and a successful book decrements server-side
 * seats so only a refetch can show the new count.
 */
function bookingServer(events: EventItem[], options: BookingServerOptions = {}) {
  const bookRequests: BookRequest[] = []
  const handler: FetchHandler = (url, init) => {
    if (url.endsWith('/api/auth/me')) return { status: 200, body: regularUser }

    const bookMatch = /\/api\/events\/([^/?]+)\/book$/.exec(url)
    if (bookMatch && init.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { tickets?: unknown }
      const found = events.find((event) => event.id === bookMatch[1])
      bookRequests.push({ eventId: bookMatch[1] as string, tickets: body.tickets })
      if (options.forcedBookResult) return options.forcedBookResult
      if (!found) {
        return { status: 404, body: errorBody('not_found', 'Event not found.') }
      }
      const tickets = body.tickets
      if (typeof tickets !== 'number' || tickets > found.seatsAvailable) {
        return {
          status: 409,
          body: errorBody('insufficient_seats', 'Not enough seats available.'),
        }
      }
      found.seatsAvailable -= tickets
      return {
        status: 201,
        body: {
          id: '33333333-3333-4333-8333-333333333333',
          userId: regularUser.id,
          eventId: found.id,
          tickets,
          totalPricePaise: tickets * found.pricePaise,
          status: 'confirmed',
          createdAt: '2026-12-12T18:00:00.000Z',
          updatedAt: '2026-12-12T18:00:00.000Z',
          event: { id: found.id },
        },
      }
    }

    // Reads return fresh copies, like real JSON parsing: returning the
    // mutable server objects would make refetches look unchanged.
    if (url.includes('/api/events/search?') || url.includes('/api/events?')) {
      return {
        status: 200,
        body: {
          data: events.map((event) => ({ ...event })),
          page: 1,
          limit: 20,
          total: events.length,
        },
      }
    }

    const detail = /\/api\/events\/([^/?]+)$/.exec(url)
    if (detail) {
      const found = events.find((event) => event.id === detail[1])
      if (found) return { status: 200, body: { ...found } }
      return { status: 404, body: errorBody('not_found', 'Event not found.') }
    }

    return { status: 404, body: errorBody('not_found') }
  }
  return { handler, bookRequests }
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

async function dashboardItem(name: string): Promise<HTMLElement> {
  const item = (await screen.findByText(name)).closest('li')
  if (!item) throw new Error(`No list item for ${name}`)
  return item
}

describe('booking flow', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    localStorage.clear()
  })

  it('shows the total in rupees before confirming and refreshes SeatsAvailable from the server after booking', async () => {
    const events = [eventFixture()]
    const { handler, bookRequests } = bookingServer(events)
    renderApp('/', handler)
    const user = userEvent.setup()

    const item = within(await dashboardItem('Rock Fest'))
    const ticketsInput = await item.findByLabelText(/tickets/i)

    await user.clear(ticketsInput)
    await user.type(ticketsInput, '3')
    expect(item.getByText(/total/i)).toHaveTextContent(/4,500\.00/)

    await user.click(item.getByRole('button', { name: /^book$/i }))

    expect(bookRequests).toEqual([{ eventId: events[0]?.id, tickets: 3 }])
    expect(await item.findByText(/booked 3 tickets/i)).toBeInTheDocument()
    expect(await item.findByText(/97 seats available/)).toBeInTheDocument()
  })

  it('disables the booking control for a sold-out event on the dashboard', async () => {
    const events = [eventFixture({ seatsAvailable: 0, capacity: 100 })]
    const { handler } = bookingServer(events)
    renderApp('/', handler)

    const item = within(await dashboardItem('Rock Fest'))
    expect(await item.findByLabelText(/tickets/i)).toBeDisabled()
    expect(item.getByRole('button', { name: /^book$/i })).toBeDisabled()
  })

  it('disables the booking control for a started event on the detail view', async () => {
    const events = [
      eventFixture({ startsAt: '2026-12-01T18:30:00.000Z' }),
    ]
    const { handler } = bookingServer(events)
    renderApp(`/events/${events[0]?.id}`, handler)

    const ticketsInput = await screen.findByLabelText(/tickets/i)
    expect(ticketsInput).toBeDisabled()
    expect(screen.getByRole('button', { name: /^book$/i })).toBeDisabled()
  })

  it('disables the booking control when the event starts while the page is open', async () => {
    const startsAt = new Date(Date.now() + 120_000).toISOString()
    vi.useFakeTimers()
    const events = [eventFixture({ startsAt })]
    const { handler } = bookingServer(events)
    renderApp(`/events/${events[0]?.id}`, handler)
    // Flush the auth restore and detail fetch: fake-timer advances let any
    // timer-scheduled work run alongside the microtask-driven queries.
    for (let attempt = 0; attempt < 5; attempt++) {
      await act(async () => {
        vi.advanceTimersByTime(1_000)
      })
    }

    expect(screen.getByLabelText(/tickets/i)).not.toBeDisabled()

    act(() => {
      vi.advanceTimersByTime(125_000)
    })
    expect(screen.getByLabelText(/tickets/i)).toBeDisabled()
    expect(screen.getByText(/already started/i)).toBeInTheDocument()
  })

  it('books from the detail view and refreshes its SeatsAvailable from the server', async () => {
    const events = [eventFixture()]
    const { handler, bookRequests } = bookingServer(events)
    renderApp(`/events/${events[0]?.id}`, handler)
    const user = userEvent.setup()

    const ticketsInput = await screen.findByLabelText(/tickets/i)
    await user.clear(ticketsInput)
    await user.type(ticketsInput, '2')
    expect(screen.getByText(/total/i)).toHaveTextContent(/3,000\.00/)

    await user.click(screen.getByRole('button', { name: /^book$/i }))

    expect(bookRequests).toEqual([{ eventId: events[0]?.id, tickets: 2 }])
    expect(await screen.findByText(/booked 2 tickets/i)).toBeInTheDocument()
    expect(await screen.findByText(/98 seats available/)).toBeInTheDocument()
  })

  it('displays the server insufficient-seats message and leaves the count unchanged', async () => {
    const events = [eventFixture({ seatsAvailable: 2, capacity: 10 })]
    const { handler } = bookingServer(events)
    renderApp('/', handler)
    const user = userEvent.setup()

    const item = within(await dashboardItem('Rock Fest'))
    const ticketsInput = await item.findByLabelText(/tickets/i)
    await user.clear(ticketsInput)
    await user.type(ticketsInput, '5')
    await user.click(item.getByRole('button', { name: /^book$/i }))

    expect(await item.findByRole('alert')).toHaveTextContent(
      'Not enough seats available.',
    )
    expect(item.getByText(/2 seats available/)).toBeInTheDocument()
  })

  it('displays the server already-started message when the event starts before confirming', async () => {
    const events = [eventFixture()]
    const { handler } = bookingServer(events, {
      forcedBookResult: {
        status: 409,
        body: errorBody(
          'event_already_started',
          'This event has already started.',
        ),
      },
    })
    renderApp('/', handler)
    const user = userEvent.setup()

    const item = within(await dashboardItem('Rock Fest'))
    await item.findByLabelText(/tickets/i)
    await user.click(item.getByRole('button', { name: /^book$/i }))

    expect(await item.findByRole('alert')).toHaveTextContent(
      'This event has already started.',
    )
    expect(item.getByText(/100 seats available/)).toBeInTheDocument()
  })

  it('rejects an invalid ticket count client-side without calling the API', async () => {
    const events = [eventFixture()]
    const { handler, bookRequests } = bookingServer(events)
    renderApp('/', handler)
    const user = userEvent.setup()

    const item = within(await dashboardItem('Rock Fest'))
    const ticketsInput = await item.findByLabelText(/tickets/i)
    await user.clear(ticketsInput)
    await user.type(ticketsInput, '0')

    expect(await item.findByText(/whole number of tickets/i)).toBeInTheDocument()
    expect(item.getByRole('button', { name: /^book$/i })).toBeDisabled()
    expect(bookRequests).toHaveLength(0)
  })

  it('does not optimistically change SeatsAvailable while the booking is in flight', async () => {
    const events = [eventFixture()]
    const base = bookingServer(events).handler
    let releaseBook: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      releaseBook = resolve
    })
    // The server applies the booking only when the gate is released below.
    const gatedRespond = (url: string, init: RequestInit) => base(url, init)
    localStorage.setItem('accessToken', 'stored-token')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const url = String(input)
        const requestInit = init ?? {}
        if (/\/book$/.test(url) && requestInit.method === 'POST') {
          await gate
        }
        const { status, body } = gatedRespond(url, requestInit)
        return {
          ok: status >= 200 && status < 300,
          status,
          json: async () => body,
          text: async () => JSON.stringify(body ?? ''),
        } as Response
      }),
    )
    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>,
    )
    const user = userEvent.setup()

    const item = within(await dashboardItem('Rock Fest'))
    const ticketsInput = await item.findByLabelText(/tickets/i)
    await user.clear(ticketsInput)
    await user.type(ticketsInput, '3')
    await user.click(item.getByRole('button', { name: /^book$/i }))

    // The server has not answered yet: the displayed count is still the old one.
    expect(item.getByText(/100 seats available/)).toBeInTheDocument()
    expect(item.getByRole('button', { name: /^book$/i })).toBeDisabled()

    releaseBook?.()
    expect(await item.findByText(/97 seats available/)).toBeInTheDocument()
    expect(await item.findByText(/booked 3 tickets/i)).toBeInTheDocument()
  })
})
