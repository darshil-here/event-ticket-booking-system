import { fireEvent, render, screen, within } from '@testing-library/react'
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

interface CapturedMutation {
  eventId: string
  body: Record<string, unknown>
}

interface AdminServerOptions {
  forcedPutResult?: { status: number; body: unknown }
  forcedAddSeatsResult?: { status: number; body: unknown }
  forcedDeleteResult?: { status: number; body: unknown }
}

/**
 * A stateful stand-in for the admin event API: reads return fresh copies
 * of the mutable server events (honouring search includePast/sort/page),
 * and successful mutations change server state so only a refetch can
 * show the new values, like the real API.
 */
function adminServer(
  events: EventItem[],
  currentUser: typeof adminUser | typeof regularUser,
  options: AdminServerOptions = {},
) {
  const searchUrls: string[] = []
  const puts: CapturedMutation[] = []
  const addSeats: CapturedMutation[] = []
  const deletes: string[] = []

  const handler: FetchHandler = (url, init) => {
    if (url.endsWith('/api/auth/me')) return { status: 200, body: currentUser }

    if (url.includes('/api/events/search?')) {
      searchUrls.push(url)
      const params = new URL(url).searchParams
      const now = Date.now()
      let filtered = [...events]
      if (params.get('includePast') !== 'true') {
        filtered = filtered.filter((event) => Date.parse(event.startsAt) > now)
      }
      filtered.sort((a, b) => {
        const byStart =
          params.get('sort') === 'desc'
            ? Date.parse(b.startsAt) - Date.parse(a.startsAt)
            : Date.parse(a.startsAt) - Date.parse(b.startsAt)
        return byStart !== 0 ? byStart : a.id.localeCompare(b.id)
      })
      const page = Number(params.get('page') ?? '1')
      const start = (page - 1) * 20
      return {
        status: 200,
        body: {
          data: filtered.slice(start, start + 20).map((event) => ({ ...event })),
          page,
          limit: 20,
          total: filtered.length,
        },
      }
    }

    if (url.includes('/api/events?')) {
      const page = Number(new URL(url).searchParams.get('page') ?? '1')
      const upcoming = events
        .filter((event) => Date.parse(event.startsAt) > Date.now())
        .sort(
          (a, b) =>
            Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
            a.id.localeCompare(b.id),
        )
      const start = (page - 1) * 20
      return {
        status: 200,
        body: {
          data: upcoming.slice(start, start + 20).map((event) => ({ ...event })),
          page,
          limit: 20,
          total: upcoming.length,
        },
      }
    }

    const addSeatsMatch = /\/api\/events\/([^/?]+)\/add-seats$/.exec(url)
    if (addSeatsMatch && init.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      addSeats.push({ eventId: addSeatsMatch[1] as string, body })
      if (options.forcedAddSeatsResult) return options.forcedAddSeatsResult
      const found = events.find((event) => event.id === addSeatsMatch[1])
      if (!found) return { status: 404, body: errorBody('not_found', 'Event not found.') }
      const seats = body.seats
      if (typeof seats !== 'number' || !Number.isInteger(seats) || seats < 1) {
        return {
          status: 400,
          body: {
            error: {
              code: 'validation_error',
              message: 'Validation failed.',
              details: [{ field: 'seats', message: 'Seats must be at least 1.' }],
            },
          },
        }
      }
      found.capacity += seats
      found.seatsAvailable += seats
      return { status: 200, body: { ...found } }
    }

    const bookMatch = /\/api\/events\/([^/?]+)\/book$/.exec(url)
    if (bookMatch && init.method === 'POST') {
      return { status: 201, body: { id: '33333333-3333-4333-8333-333333333333' } }
    }

    const detail = /\/api\/events\/([^/?]+)$/.exec(url)
    if (detail && init.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      puts.push({ eventId: detail[1] as string, body })
      if (options.forcedPutResult) return options.forcedPutResult
      const found = events.find((event) => event.id === detail[1])
      if (!found) return { status: 404, body: errorBody('not_found', 'Event not found.') }
      found.eventCode = String(body.eventCode).toUpperCase()
      found.name = String(body.name)
      found.venue = String(body.venue)
      found.category = body.category as EventItem['category']
      found.startsAt = String(body.startsAt)
      found.pricePaise = Number(body.pricePaise)
      return { status: 200, body: { ...found } }
    }
    if (detail && init.method === 'DELETE') {
      deletes.push(detail[1] as string)
      if (options.forcedDeleteResult) return options.forcedDeleteResult
      const index = events.findIndex((event) => event.id === detail[1])
      if (index < 0) return { status: 404, body: errorBody('not_found', 'Event not found.') }
      if (events[index]?.hasBookings) {
        return {
          status: 409,
          body: errorBody(
            'event_has_bookings',
            'This event has bookings and cannot be deleted.',
          ),
        }
      }
      events.splice(index, 1)
      return { status: 204, body: undefined }
    }
    if (detail) {
      const found = events.find((event) => event.id === detail[1])
      if (found) return { status: 200, body: { ...found } }
      return { status: 404, body: errorBody('not_found', 'Event not found.') }
    }

    if (url.endsWith('/api/events') && init.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      const created = eventFixture({
        id: `00000000-0000-4000-8000-${String(events.length + 1).padStart(12, '0')}`,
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
      return { status: 201, body: { ...created } }
    }

    return { status: 404, body: errorBody('not_found') }
  }

  return { handler, searchUrls, puts, addSeats, deletes }
}

function renderApp(
  route: string,
  handler: FetchHandler,
) {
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

async function adminListItem(name: string): Promise<HTMLElement> {
  const item = (await screen.findByText(name)).closest('li')
  if (!item) throw new Error(`No admin list item for ${name}`)
  return item
}

function expectedLocalDateTimeInput(iso: string): string {
  const date = new Date(iso)
  const pad = (value: number) => String(value).padStart(2, '0')
  const seconds = pad(date.getSeconds())
  const local = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${seconds}`
  // A datetime-local input drops a zero seconds component from its value.
  return seconds === '00' ? local.slice(0, -3) : local
}

describe('admin event management list', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('shows past and upcoming events newest-first via search includePast and sort desc, with capacity and seats available', async () => {
    const events = [
      eventFixture({
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Past Show',
        startsAt: '2026-12-01T18:30:00.000Z',
      }),
      eventFixture({
        id: '00000000-0000-4000-8000-000000000002',
        name: 'Soon Show',
        startsAt: '2026-12-20T18:30:00.000Z',
        capacity: 40,
        seatsAvailable: 7,
      }),
      eventFixture({
        id: '00000000-0000-4000-8000-000000000003',
        name: 'Later Show',
        startsAt: '2026-12-25T18:30:00.000Z',
      }),
    ]
    const server = adminServer(events, adminUser)
    renderApp('/admin', server.handler)

    expect(await screen.findByText('Past Show')).toBeInTheDocument()
    expect(screen.getByText('Soon Show')).toBeInTheDocument()
    expect(screen.getByText('Later Show')).toBeInTheDocument()

    const firstSearch = server.searchUrls[0]
    expect(firstSearch).toBeDefined()
    const params = new URL(firstSearch as string).searchParams
    expect(params.get('includePast')).toBe('true')
    expect(params.get('sort')).toBe('desc')
    expect(params.get('limit')).toBe('20')

    const rendered = document.body.textContent ?? ''
    expect(rendered.indexOf('Later Show')).toBeLessThan(rendered.indexOf('Soon Show'))
    expect(rendered.indexOf('Soon Show')).toBeLessThan(rendered.indexOf('Past Show'))

    const soon = within(await adminListItem('Soon Show'))
    expect(soon.getByText(/capacity: 40/i)).toBeInTheDocument()
    expect(soon.getByText(/7 seats available/)).toBeInTheDocument()
  })

  it('disables delete with an explanation when the event has bookings, and enables it otherwise', async () => {
    const events = [
      eventFixture({
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Booked Show',
        hasBookings: true,
      }),
      eventFixture({
        id: '00000000-0000-4000-8000-000000000002',
        name: 'Free Show',
      }),
    ]
    const server = adminServer(events, adminUser)
    renderApp('/admin', server.handler)

    const booked = within(await adminListItem('Booked Show'))
    expect(booked.getByRole('button', { name: /^delete$/i })).toBeDisabled()
    expect(booked.getByText(/cannot delete.*bookings/i)).toBeInTheDocument()

    const free = within(await adminListItem('Free Show'))
    expect(free.getByRole('button', { name: /^delete$/i })).toBeEnabled()
    expect(free.queryByText(/cannot delete.*bookings/i)).not.toBeInTheDocument()
  })

  it('deletes a booking-free event and refreshes the list from the server', async () => {
    const events = [
      eventFixture({
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Free Show',
      }),
    ]
    const server = adminServer(events, adminUser)
    const deletedId = events[0]?.id
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    const item = within(await adminListItem('Free Show'))
    await user.click(item.getByRole('button', { name: /^delete$/i }))

    expect(server.deletes).toEqual([deletedId])
    expect(await screen.findByText(/no events yet/i)).toBeInTheDocument()
    expect(screen.queryByText('Free Show')).not.toBeInTheDocument()
    expect(server.searchUrls.length).toBeGreaterThanOrEqual(2)
  })

  it('surfaces a server delete conflict when a booking wins the race', async () => {
    const events = [
      eventFixture({
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Free Show',
      }),
    ]
    const server = adminServer(events, adminUser, {
      forcedDeleteResult: {
        status: 409,
        body: errorBody(
          'event_has_bookings',
          'This event has bookings and cannot be deleted.',
        ),
      },
    })
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    const item = within(await adminListItem('Free Show'))
    await user.click(item.getByRole('button', { name: /^delete$/i }))

    expect(await item.findByRole('alert')).toHaveTextContent(
      'This event has bookings and cannot be deleted.',
    )
    expect(screen.getByText('Free Show')).toBeInTheDocument()
  })

  it('returns to the previous page when deleting the last event on a page', async () => {
    const events = Array.from({ length: 21 }, (_, index) =>
      eventFixture({
        id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        name: `Event ${index + 1}`,
      }),
    )
    const server = adminServer(events, adminUser)
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    expect(await screen.findByText('Event 1')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    expect(await screen.findByText('Event 21')).toBeInTheDocument()
    expect(screen.getByText(/page 2 of 2/i)).toBeInTheDocument()

    const item = within(await adminListItem('Event 21'))
    await user.click(item.getByRole('button', { name: /^delete$/i }))

    expect(await screen.findByText('Event 1')).toBeInTheDocument()
    expect(await screen.findByText(/page 1 of 1/i)).toBeInTheDocument()
    expect(screen.queryByText('Event 21')).not.toBeInTheDocument()
  })

  it('does not offer edit or add-seats for a started event, while delete still follows hasBookings', async () => {
    const events = [
      eventFixture({
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Past Show',
        startsAt: '2026-12-01T18:30:00.000Z',
      }),
    ]
    const server = adminServer(events, adminUser)
    renderApp('/admin', server.handler)

    const item = within(await adminListItem('Past Show'))
    expect(item.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument()
    expect(item.queryByLabelText(/seats to add/i)).not.toBeInTheDocument()
    expect(item.getByText(/already started/i)).toBeInTheDocument()
    expect(item.getByRole('button', { name: /^delete$/i })).toBeEnabled()
  })
})

describe('admin edit event form', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('prefills the form and sends a full replacement without seat fields, then refreshes from the server', async () => {
    const events = [
      eventFixture({
        pricePaise: 150050,
        capacity: 100,
        seatsAvailable: 90,
      }),
    ]
    const server = adminServer(events, adminUser)
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    const item = within(await adminListItem('Rock Fest'))
    await user.click(item.getByRole('button', { name: /^edit$/i }))

    expect(item.getByLabelText(/event code/i)).toHaveValue('ROCK-FEST')
    expect(item.getByLabelText(/^name$/i)).toHaveValue('Rock Fest')
    expect(item.getByLabelText(/venue/i)).toHaveValue('City Arena')
    expect(item.getByLabelText(/category/i)).toHaveValue('concert')
    expect(item.getByLabelText(/ticket price/i)).toHaveValue('1500.50')
    expect(item.getByLabelText(/start/i)).toHaveValue(
      expectedLocalDateTimeInput('2026-12-20T18:30:00.000Z'),
    )
    expect(item.queryByLabelText(/capacity/i)).not.toBeInTheDocument()

    await user.clear(item.getByLabelText(/^name$/i))
    await user.type(item.getByLabelText(/^name$/i), 'Rock Fest II')
    await user.clear(item.getByLabelText(/ticket price/i))
    await user.type(item.getByLabelText(/ticket price/i), '2000')
    fireEvent.change(item.getByLabelText(/start/i), {
      target: { value: '2026-12-21T19:00' },
    })

    await user.click(item.getByRole('button', { name: /save changes/i }))

    expect(await screen.findByText('Rock Fest II')).toBeInTheDocument()
    expect(server.puts).toHaveLength(1)
    expect(server.puts[0]?.eventId).toBe(events[0]?.id)
    expect(server.puts[0]?.body).toMatchObject({
      eventCode: 'ROCK-FEST',
      name: 'Rock Fest II',
      venue: 'City Arena',
      category: 'concert',
      pricePaise: 200000,
    })
    expect(typeof server.puts[0]?.body.startsAt).toBe('string')
    expect(server.puts[0]?.body).not.toHaveProperty('capacity')
    expect(server.puts[0]?.body).not.toHaveProperty('seatsAvailable')

    const refreshed = within(await adminListItem('Rock Fest II'))
    expect(refreshed.getByText(/90 seats available/)).toBeInTheDocument()
    expect(refreshed.getByText(/capacity: 100/i)).toBeInTheDocument()
    expect(server.searchUrls.length).toBeGreaterThanOrEqual(2)
  })

  it('shows the duplicate EventCode field error from a 409 response', async () => {
    const events = [eventFixture()]
    const server = adminServer(events, adminUser, {
      forcedPutResult: {
        status: 409,
        body: errorBody(
          'event_code_already_exists',
          'An event with this code already exists.',
        ),
      },
    })
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    const item = within(await adminListItem('Rock Fest'))
    await user.click(item.getByRole('button', { name: /^edit$/i }))
    await user.click(item.getByRole('button', { name: /save changes/i }))

    expect(
      await item.findByText('An event with this code already exists.'),
    ).toBeInTheDocument()
    expect(
      item.getByRole('button', { name: /save changes/i }),
    ).toBeInTheDocument()
  })

  it('shows per-field validation errors from a 400 response', async () => {
    const events = [eventFixture()]
    const server = adminServer(events, adminUser, {
      forcedPutResult: {
        status: 400,
        body: {
          error: {
            code: 'validation_error',
            message: 'Validation failed.',
            details: [
              { field: 'startsAt', message: 'Start time must be in the future.' },
            ],
          },
        },
      },
    })
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    const item = within(await adminListItem('Rock Fest'))
    await user.click(item.getByRole('button', { name: /^edit$/i }))
    await user.click(item.getByRole('button', { name: /save changes/i }))

    expect(
      await item.findByText('Start time must be in the future.'),
    ).toBeInTheDocument()
  })

  it('surfaces the already-started conflict from a 409 response', async () => {
    const events = [eventFixture()]
    const server = adminServer(events, adminUser, {
      forcedPutResult: {
        status: 409,
        body: errorBody(
          'event_already_started',
          'This event has already started.',
        ),
      },
    })
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    const item = within(await adminListItem('Rock Fest'))
    await user.click(item.getByRole('button', { name: /^edit$/i }))
    await user.click(item.getByRole('button', { name: /save changes/i }))

    expect(await item.findByRole('alert')).toHaveTextContent(
      'This event has already started.',
    )
  })
})

describe('admin add-seats', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('adds seats from the admin list, reviving a sold-out event and refreshing counts from the server', async () => {
    const events = [
      eventFixture({ capacity: 10, seatsAvailable: 0 }),
    ]
    const server = adminServer(events, adminUser)
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    const item = within(await adminListItem('Rock Fest'))
    const seatsInput = item.getByLabelText(/seats to add/i)
    await user.clear(seatsInput)
    await user.type(seatsInput, '5')
    await user.click(item.getByRole('button', { name: /add seats/i }))

    expect(server.addSeats).toEqual([
      { eventId: events[0]?.id, body: { seats: 5 } },
    ])
    expect(await item.findByText(/5 seats available/)).toBeInTheDocument()
    expect(item.getByText(/capacity: 15/i)).toBeInTheDocument()
    expect(server.searchUrls.length).toBeGreaterThanOrEqual(2)
  })

  it('rejects an invalid seat count client-side without calling the API', async () => {
    const events = [eventFixture()]
    const server = adminServer(events, adminUser)
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    const item = within(await adminListItem('Rock Fest'))
    const seatsInput = item.getByLabelText(/seats to add/i)
    await user.clear(seatsInput)
    await user.type(seatsInput, '0')

    expect(
      await item.findByText(/whole number of seats.*at least 1/i),
    ).toBeInTheDocument()
    expect(item.getByRole('button', { name: /add seats/i })).toBeDisabled()
    expect(server.addSeats).toHaveLength(0)
  })

  it('surfaces the already-started conflict from add-seats', async () => {
    const events = [eventFixture()]
    const server = adminServer(events, adminUser, {
      forcedAddSeatsResult: {
        status: 409,
        body: errorBody(
          'event_already_started',
          'This event has already started.',
        ),
      },
    })
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    const item = within(await adminListItem('Rock Fest'))
    const seatsInput = item.getByLabelText(/seats to add/i)
    await user.clear(seatsInput)
    await user.type(seatsInput, '5')
    await user.click(item.getByRole('button', { name: /add seats/i }))

    expect(await item.findByRole('alert')).toHaveTextContent(
      'This event has already started.',
    )
    expect(item.getByText(/100 seats available/)).toBeInTheDocument()
  })

  it('shows the seats field detail when the server rejects an overflowing addition', async () => {
    const events = [eventFixture()]
    const server = adminServer(events, adminUser, {
      forcedAddSeatsResult: {
        status: 400,
        body: {
          error: {
            code: 'validation_error',
            message: 'Validation failed.',
            details: [
              {
                field: 'seats',
                message: 'Seats would exceed the maximum capacity.',
              },
            ],
          },
        },
      },
    })
    renderApp('/admin', server.handler)
    const user = userEvent.setup()

    const item = within(await adminListItem('Rock Fest'))
    const seatsInput = item.getByLabelText(/seats to add/i)
    await user.clear(seatsInput)
    await user.type(seatsInput, '5')
    await user.click(item.getByRole('button', { name: /add seats/i }))

    expect(
      await item.findByText('Seats would exceed the maximum capacity.'),
    ).toBeInTheDocument()
  })

  it('offers add-seats and edit from the event detail for an admin, and neither for a regular user', async () => {
    const events = [eventFixture({ capacity: 10, seatsAvailable: 0 })]
    const server = adminServer(events, adminUser)
    renderApp(`/events/${events[0]?.id}`, server.handler)
    const user = userEvent.setup()

    const seatsInput = await screen.findByLabelText(/seats to add/i)
    await user.clear(seatsInput)
    await user.type(seatsInput, '4')
    await user.click(screen.getByRole('button', { name: /add seats/i }))

    expect(server.addSeats).toEqual([
      { eventId: events[0]?.id, body: { seats: 4 } },
    ])
    expect(await screen.findByText(/4 seats available/)).toBeInTheDocument()
    expect(screen.getByText(/capacity: 14/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^edit$/i }))
    const nameInput = screen.getByLabelText(/^name$/i)
    await user.clear(nameInput)
    await user.type(nameInput, 'Renamed Fest')
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    expect(
      await screen.findByRole('heading', { name: 'Renamed Fest' }),
    ).toBeInTheDocument()
  })

  it('shows no admin controls on the event detail for a regular user', async () => {
    const events = [eventFixture()]
    const server = adminServer(events, regularUser)
    renderApp(`/events/${events[0]?.id}`, server.handler)

    expect(
      await screen.findByRole('heading', { name: 'Rock Fest' }),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText(/seats to add/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /add seats/i })).not.toBeInTheDocument()
  })
})
