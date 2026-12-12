import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  apiRequest,
  buildEventSearchQuery,
  createEvent,
  fetchEvent,
  fetchEvents,
  login,
  register,
  searchEvents,
  setUnauthorizedHandler,
} from './client'
import { errorBody, mockApiFetch, regularUser } from '../test/mockApi'

describe('api client', () => {
  afterEach(() => {
    setUnauthorizedHandler(null)
    vi.unstubAllGlobals()
  })

  it('maps the error envelope onto ApiError with details preserved', async () => {
    mockApiFetch(() => ({
      status: 400,
      body: {
        error: {
          code: 'validation_error',
          message: 'Validation failed.',
          details: [{ field: 'email', message: 'Email is required.' }],
        },
      },
    }))

    await expect(login('ada@example.com', 'password-123')).rejects.toMatchObject({
      status: 400,
      code: 'validation_error',
      details: [{ field: 'email', message: 'Email is required.' }],
    })
  })

  it('a 401 from login never triggers the unauthorized handler', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    mockApiFetch(() => ({
      status: 401,
      body: errorBody('invalid_credentials', 'Invalid email or password.'),
    }))

    await expect(login('ada@example.com', 'wrong-password')).rejects.toBeInstanceOf(
      ApiError,
    )
    expect(handler).not.toHaveBeenCalled()
  })

  it('a 401 from registration never triggers the unauthorized handler', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    mockApiFetch(() => ({
      status: 409,
      body: errorBody('email_already_registered', 'An account with this email already exists.'),
    }))

    await expect(register('ada@example.com', 'password-123')).rejects.toMatchObject({
      status: 409,
      code: 'email_already_registered',
    })
    expect(handler).not.toHaveBeenCalled()
  })

  it('a 401 from a token-bearing call triggers the handler exactly once, without an opt-in flag', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    mockApiFetch(() => ({
      status: 401,
      body: errorBody('unauthorized', 'Invalid or expired access token.'),
    }))

    await expect(
      apiRequest('/api/auth/me', { token: 'expired-token' }),
    ).rejects.toMatchObject({ status: 401, code: 'unauthorized' })
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('attaches the bearer token and parses successful JSON', async () => {
    const fetchMock = mockApiFetch(() => ({ status: 200, body: regularUser }))

    const result = await apiRequest('/api/auth/me', { token: 'token-123' })

    expect(result).toEqual(regularUser)
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-123')
  })
})

describe('events api client', () => {
  afterEach(() => {
    setUnauthorizedHandler(null)
    vi.unstubAllGlobals()
  })

  const sampleEvent = {
    id: '11111111-1111-4111-8111-111111111111',
    eventCode: 'ROCK-FEST-2026',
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
  }

  it('fetchEvents requests the paginated list with the bearer token', async () => {
    const fetchMock = mockApiFetch(() => ({
      status: 200,
      body: { data: [sampleEvent], page: 2, limit: 20, total: 1 },
    }))

    const result = await fetchEvents('token-123', 2)

    expect(result).toEqual({ data: [sampleEvent], page: 2, limit: 20, total: 1 })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://localhost:3000/api/events?page=2&limit=20')
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-123')
    expect(init.method ?? 'GET').toBe('GET')
  })

  it('fetchEvent requests one event by id', async () => {
    const fetchMock = mockApiFetch(() => ({ status: 200, body: sampleEvent }))

    const result = await fetchEvent('token-123', sampleEvent.id)

    expect(result).toEqual(sampleEvent)
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`http://localhost:3000/api/events/${sampleEvent.id}`)
  })

  it('createEvent posts the creation payload as JSON', async () => {
    const fetchMock = mockApiFetch(() => ({ status: 201, body: sampleEvent }))
    const input = {
      eventCode: 'rock-fest-2026',
      name: 'Rock Fest',
      venue: 'City Arena',
      category: 'concert' as const,
      startsAt: '2026-12-20T18:30:00.000Z',
      pricePaise: 150000,
      capacity: 100,
    }

    const result = await createEvent('token-123', input)

    expect(result).toEqual(sampleEvent)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://localhost:3000/api/events')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual(input)
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-123')
  })

  it('searchEvents requests the search endpoint with API parameter names and a fixed limit of 20', async () => {
    const fetchMock = mockApiFetch(() => ({
      status: 200,
      body: { data: [sampleEvent], page: 2, limit: 20, total: 1 },
    }))

    const result = await searchEvents('token-123', {
      name: 'rock fest',
      category: 'concert',
      minPricePaise: '150000',
      page: '2',
    })

    expect(result).toEqual({ data: [sampleEvent], page: 2, limit: 20, total: 1 })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(
      'http://localhost:3000/api/events/search?name=rock+fest&category=concert&minPricePaise=150000&page=2&limit=20',
    )
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-123')
  })

  it('buildEventSearchQuery preserves provided parameters in a stable order and always appends limit=20', () => {
    const query = buildEventSearchQuery({
      includePast: 'true',
      sort: 'desc',
      maxPricePaise: '200000',
      to: '2026-12-21T23:59:59.999Z',
      venue: 'City Arena',
      from: '2026-12-20T00:00:00.000Z',
      name: 'rock',
      category: 'concert',
      minPricePaise: '100',
      page: '3',
    })

    expect(query.toString()).toBe(
      'name=rock&venue=City+Arena&category=concert&from=2026-12-20T00%3A00%3A00.000Z&to=2026-12-21T23%3A59%3A59.999Z&minPricePaise=100&maxPricePaise=200000&page=3&sort=desc&includePast=true&limit=20',
    )
    expect(buildEventSearchQuery({}).toString()).toBe('limit=20')
    expect(buildEventSearchQuery({ name: undefined }).toString()).toBe('limit=20')
  })

  it('buildEventSearchQuery repeats repeated parameters so the server can reject them', () => {
    expect(
      buildEventSearchQuery({ name: ['rock', 'jazz'] }).toString(),
    ).toBe('name=rock&name=jazz&limit=20')
  })
})

describe('api base URL configuration', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('requests go to VITE_API_URL with any trailing slash trimmed', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com/')
    vi.resetModules()
    const configured = await import('./client')
    const fetchMock = mockApiFetch(() => ({ status: 200, body: regularUser }))

    await configured.apiRequest('/api/auth/me', { token: 'token-123' })

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://api.example.com/api/auth/me',
    )
  })
})
