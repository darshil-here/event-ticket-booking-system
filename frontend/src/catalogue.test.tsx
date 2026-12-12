import { render, screen } from '@testing-library/react'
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

function eventFixture(index: number, overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    code: `event-${index}`,
    name: `Event ${index}`,
    venue: 'City Arena',
    category: 'concert',
    startsAt: '2026-12-20T18:30:00.000Z',
    pricePaise: 150000,
    capacity: 100,
    seatsAvailable: 100,
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    ...overrides,
  }
}

function catalogueHandler(events: EventItem[]): FetchHandler {
  return (url) => {
    if (url.endsWith('/api/auth/me')) return { status: 200, body: regularUser }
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
    expect(screen.getByText(/2,500\.50/)).toBeInTheDocument()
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

  it('opens an event detail view with the same fields plus code and capacity', async () => {
    const events = [eventFixture(1)]
    renderApp('/', catalogueHandler(events))
    const user = userEvent.setup()

    const link = await screen.findByRole('link', { name: 'Event 1' })
    expect(link).toHaveAttribute('href', `/events/${events[0]?.id}`)
    await user.click(link)

    expect(
      await screen.findByRole('heading', { name: 'Event 1' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/event-1/)).toBeInTheDocument()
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
