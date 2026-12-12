import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { AuthProvider } from './auth/AuthContext'
import type { EventItem } from './api/client'
import {
  adminUser,
  errorBody,
  mockApiFetch,
  regularUser,
  type FetchHandler,
} from './test/mockApi'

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

function catalogueHandler(events: EventItem[]): FetchHandler {
  return (url) => {
    if (url.endsWith('/api/auth/me')) return { status: 200, body: regularUser }
    if (url.includes('/api/events/search?') || url.includes('/api/events?')) {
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

describe('event catalogue dashboard and detail', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('lists upcoming events with venue, category, start, INR price, and seats available', async () => {
    const events = [
      eventFixture(1, { pricePaise: 250050 }),
      eventFixture(2, { seatsAvailable: 0 }),
    ]
    renderApp('/', catalogueHandler(events))

    expect(await screen.findByText('Event 1')).toBeInTheDocument()
    expect(screen.getByText('Event 2')).toBeInTheDocument()
    expect(screen.getAllByText(/City Arena/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/concert/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/2026/).length).toBeGreaterThan(0)
    // The unit price appears in the event meta and again in the booking
    // total preview for the default one ticket.
    expect(screen.getAllByText(/2,500\.50/).length).toBeGreaterThan(0)
    expect(screen.getByText(/100 seats available/)).toBeInTheDocument()
    expect(screen.getByText(/\b0 seats available/)).toBeInTheDocument()
    expect(screen.getByText(/sold out/i)).toBeInTheDocument()
  })

  it('pages through the catalogue with the dashboard pager', async () => {
    const events = Array.from({ length: 21 }, (_, index) =>
      eventFixture(index + 1),
    )
    renderApp('/', catalogueHandler(events))
    const user = userEvent.setup()

    expect(await screen.findByText('Event 1')).toBeInTheDocument()
    expect(screen.queryByText('Event 21')).not.toBeInTheDocument()
    expect(screen.getByText(/page 1 of 2/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /next/i }))

    expect(await screen.findByText('Event 21')).toBeInTheDocument()
    expect(screen.queryByText('Event 1')).not.toBeInTheDocument()
    expect(screen.getByText(/page 2 of 2/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /previous/i }))
    expect(await screen.findByText('Event 1')).toBeInTheDocument()
  })

  it('shows an empty state when there are no upcoming events', async () => {
    renderApp('/', catalogueHandler([]))

    expect(await screen.findByText(/no upcoming events/i)).toBeInTheDocument()
  })

  it('shows a server error without crashing the dashboard', async () => {
    const handler: FetchHandler = (url) => {
      if (url.endsWith('/api/auth/me')) return { status: 200, body: regularUser }
      return { status: 500, body: errorBody('internal_error', 'Internal server error.') }
    }
    renderApp('/', handler)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Internal server error.',
    )
    expect(screen.getByRole('heading', { name: /upcoming events/i })).toBeInTheDocument()
  })

  it('opens an event detail view with the same fields plus eventCode and capacity', async () => {
    const events = [eventFixture(1)]
    renderApp('/', catalogueHandler(events))
    const user = userEvent.setup()

    const link = await screen.findByRole('link', { name: 'Event 1' })
    expect(link).toHaveAttribute('href', `/events/${events[0]?.id}`)
    await user.click(link)

    expect(
      await screen.findByRole('heading', { name: 'Event 1' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/EVENT-1/)).toBeInTheDocument()
    expect(screen.getByText(/City Arena/)).toBeInTheDocument()
    expect(screen.getByText(/capacity/i)).toBeInTheDocument()
    expect(screen.getByText(/100 seats available/)).toBeInTheDocument()
  })

  it('explains an unknown event id on the detail view', async () => {
    renderApp(
      '/events/11111111-1111-4111-8111-111111111111',
      catalogueHandler([]),
    )

    expect(await screen.findByText(/could not be found/i)).toBeInTheDocument()
  })
})

interface CapturedPost {
  body: Record<string, unknown> | null
}

function adminHandler(
  events: EventItem[],
  onPost: (body: Record<string, unknown>) => { status: number; body: unknown },
  captured: CapturedPost,
): FetchHandler {
  return (url, init) => {
    if (url.endsWith('/api/auth/me')) return { status: 200, body: adminUser }
    if (url.includes('/api/events?') || url.includes('/api/events/search?')) {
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
    if (url.endsWith('/api/events') && init.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      captured.body = body
      return onPost(body)
    }
    return { status: 404, body: errorBody('not_found') }
  }
}

async function fillValidEventForm() {
  const user = userEvent.setup()
  await user.type(
    await screen.findByLabelText(/event code/i),
    'rock-fest-2026',
  )
  await user.type(screen.getByLabelText(/^name$/i), 'Rock Fest')
  await user.type(screen.getByLabelText(/venue/i), 'City Arena')
  fireEvent.change(screen.getByLabelText(/start/i), {
    target: { value: '2026-12-20T18:30' },
  })
  await user.type(screen.getByLabelText(/ticket price/i), '1500')
  await user.type(screen.getByLabelText(/capacity/i), '100')
  return user
}

describe('admin event creation', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('creates an event from the form and shows it in the admin list with capacity and seats available', async () => {
    const events: EventItem[] = []
    const captured: CapturedPost = { body: null }
    renderApp(
      '/admin',
      adminHandler(
        events,
        (body) => {
          const created = eventFixture(1, {
            eventCode: String(body.eventCode),
            name: String(body.name),
            venue: String(body.venue),
            category: body.category as EventItem['category'],
            startsAt: String(body.startsAt),
            pricePaise: Number(body.pricePaise),
            capacity: Number(body.capacity),
            seatsAvailable: Number(body.capacity),
          })
          events.push(created)
          return { status: 201, body: created }
        },
        captured,
      ),
    )

    const user = await fillValidEventForm()
    await user.click(screen.getByRole('button', { name: /create event/i }))

    expect(await screen.findByText(/event created/i)).toBeInTheDocument()
    expect(captured.body).toMatchObject({
      eventCode: 'rock-fest-2026',
      name: 'Rock Fest',
      venue: 'City Arena',
      category: 'concert',
      pricePaise: 150000,
      capacity: 100,
    })
    expect(typeof captured.body?.startsAt).toBe('string')

    expect(await screen.findByText('Rock Fest')).toBeInTheDocument()
    expect(screen.getByText(/capacity: 100/i)).toBeInTheDocument()
    expect(screen.getByText(/100 seats available/)).toBeInTheDocument()
  })

  it('shows a field error for a duplicate EventCode (409)', async () => {
    const captured: CapturedPost = { body: null }
    renderApp(
      '/admin',
      adminHandler(
        [],
        () => ({
          status: 409,
          body: errorBody(
            'event_code_already_exists',
            'An event with this code already exists.',
          ),
        }),
        captured,
      ),
    )

    const user = await fillValidEventForm()
    await user.click(screen.getByRole('button', { name: /create event/i }))

    expect(
      await screen.findByText('An event with this code already exists.'),
    ).toBeInTheDocument()
  })

  it('shows per-field validation errors from a 400 response', async () => {
    const captured: CapturedPost = { body: null }
    renderApp(
      '/admin',
      adminHandler(
        [],
        () => ({
          status: 400,
          body: {
            error: {
              code: 'validation_error',
              message: 'Validation failed.',
              details: [
                { field: 'startsAt', message: 'Start time must be in the future.' },
                {
                  field: 'pricePaise',
                  message: 'Price must be a whole number of paise.',
                },
              ],
            },
          },
        }),
        captured,
      ),
    )

    const user = await fillValidEventForm()
    await user.click(screen.getByRole('button', { name: /create event/i }))

    expect(
      await screen.findByText('Start time must be in the future.'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Price must be a whole number of paise.'),
    ).toBeInTheDocument()
  })

  it('rejects an invalid rupee price in the form without calling the API', async () => {
    const captured: CapturedPost = { body: null }
    renderApp(
      '/admin',
      adminHandler(
        [],
        () => ({ status: 201, body: eventFixture(1) }),
        captured,
      ),
    )
    const user = await fillValidEventForm()
    await user.clear(screen.getByLabelText(/ticket price/i))
    await user.type(screen.getByLabelText(/ticket price/i), '1.234')
    await user.click(screen.getByRole('button', { name: /create event/i }))

    expect(await screen.findByText(/rupees/i)).toBeInTheDocument()
    expect(captured.body).toBeNull()
  })
})

describe('events query cache', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  function countingCatalogueHandler(
    events: EventItem[],
    requests: string[],
  ): FetchHandler {
    const handler = catalogueHandler(events)
    return (url, init) => {
      requests.push(url)
      return handler(url, init)
    }
  }

  it('serves the dashboard list from cache when navigating back from detail', async () => {
    const requests: string[] = []
    const events = [eventFixture(1)]
    renderApp('/', countingCatalogueHandler(events, requests))
    const user = userEvent.setup()

    const link = await screen.findByRole('link', { name: 'Event 1' })
    await user.click(link)
    expect(
      await screen.findByRole('heading', { name: 'Event 1' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: /back to events/i }))
    expect(await screen.findByText('Event 1')).toBeInTheDocument()

    const listRequests = requests.filter(
      (url) =>
        url.includes('/api/events?') || url.includes('/api/events/search?'),
    )
    expect(listRequests).toHaveLength(1)
  })

  it('refetches the admin list after creating an event', async () => {
    const requests: string[] = []
    const events: EventItem[] = []
    const captured: CapturedPost = { body: null }
    const inner = adminHandler(
      events,
      (body) => {
        const created = eventFixture(1, {
          eventCode: String(body.eventCode),
          name: String(body.name),
          venue: String(body.venue),
          category: body.category as EventItem['category'],
          startsAt: String(body.startsAt),
          pricePaise: Number(body.pricePaise),
          capacity: Number(body.capacity),
          seatsAvailable: Number(body.capacity),
        })
        events.push(created)
        return { status: 201, body: created }
      },
      captured,
    )
    const counting: FetchHandler = (url, init) => {
      requests.push(url)
      return inner(url, init)
    }
    renderApp('/admin', counting)

    const user = await fillValidEventForm()
    await user.click(screen.getByRole('button', { name: /create event/i }))

    expect(await screen.findByText('Rock Fest')).toBeInTheDocument()
    const listRequests = requests.filter(
      (url) =>
        url.includes('/api/events?') || url.includes('/api/events/search?'),
    )
    expect(listRequests.length).toBeGreaterThanOrEqual(2) // the admin list refetched after creating
  })
})
