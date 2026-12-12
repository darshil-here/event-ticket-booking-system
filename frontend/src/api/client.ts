export type UserRole = 'user' | 'admin'

export interface User {
  id: string
  email: string
  role: UserRole
  createdAt: string
}

export interface AuthResponse {
  accessToken: string
  user: User
}

/** Typed error mirroring the backend envelope: HTTP status, machine-readable code, and per-field details. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export interface FieldIssue {
  field: string
  message: string
}

/** Extract per-field validation details from an ApiError, if it carries any. */
export function fieldIssuesFrom(error: unknown): FieldIssue[] {
  if (!(error instanceof ApiError) || !Array.isArray(error.details)) return []
  return error.details.filter(
    (detail): detail is FieldIssue =>
      typeof detail === 'object' &&
      detail !== null &&
      typeof (detail as { field?: unknown }).field === 'string' &&
      typeof (detail as { message?: unknown }).message === 'string',
  ) as FieldIssue[]
}

const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  'http://localhost:3000'
).replace(/\/+$/, '')

let unauthorizedHandler: (() => void) | null = null

/**
 * Register the session-clearing callback for 401s from authenticated calls.
 * Login and registration never invoke it: their 401s are form errors.
 */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

export interface ApiRequestOptions {
  method?: string
  body?: unknown
  token?: string | null
  /**
   * Public calls (login, registration) pass true: their 401 is a form error
   * and must never clear a session. Any other token-bearing call that
   * returns 401 clears the session via the unauthorized handler.
   */
  public?: boolean
}

async function toApiError(response: Response): Promise<ApiError> {
  let code = 'request_failed'
  let message = `Request failed (${response.status}).`
  let details: unknown
  try {
    const data = (await response.json()) as {
      error?: { code?: unknown; message?: unknown; details?: unknown }
    }
    if (data.error && typeof data.error.code === 'string') {
      code = data.error.code
      message =
        typeof data.error.message === 'string' ? data.error.message : message
      details = data.error.details
    }
  } catch {
    // Non-JSON error body: keep the generic code and message.
  }
  return new ApiError(response.status, code, message, details)
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, token, public: isPublic = false } = options

  const headers = new Headers()
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'network_error', 'Could not reach the server. Please try again.')
  }

  if (!response.ok) {
    if (response.status === 401 && token && !isPublic) {
      unauthorizedHandler?.()
    }
    throw await toApiError(response)
  }

  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}

export function login(email: string, password: string): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: { email, password },
    public: true,
  })
}

export function register(email: string, password: string): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: { email, password },
    public: true,
  })
}

export function fetchCurrentUser(token: string): Promise<User> {
  return apiRequest<User>('/api/auth/me', { token })
}

export type EventCategory = 'concert' | 'conference' | 'sports' | 'theatre' | 'other'

export const EVENT_CATEGORIES: EventCategory[] = [
  'concert',
  'conference',
  'sports',
  'theatre',
  'other',
]

/** The public event shape returned by the catalogue endpoints. */
export interface EventItem {
  id: string
  eventCode: string
  name: string
  venue: string
  category: EventCategory
  startsAt: string
  pricePaise: number
  capacity: number
  seatsAvailable: number
  hasBookings: boolean
  createdAt: string
  updatedAt: string
}

export interface EventsPage {
  data: EventItem[]
  page: number
  limit: number
  total: number
}

export interface CreateEventInput {
  eventCode: string
  name: string
  venue: string
  category: EventCategory
  startsAt: string
  pricePaise: number
  capacity: number
}

export function fetchEvents(
  token: string,
  page: number,
  limit = 20,
): Promise<EventsPage> {
  return apiRequest<EventsPage>(`/api/events?page=${page}&limit=${limit}`, { token })
}

/**
 * Search parameters using the API parameter names. Values are raw query
 * strings — the dashboard URL is the source of truth, so hand-edited
 * values pass through to the server unchanged.
 */
export interface EventSearchParams {
  name?: string | string[]
  venue?: string | string[]
  category?: string | string[]
  from?: string | string[]
  to?: string | string[]
  minPricePaise?: string | string[]
  maxPricePaise?: string | string[]
  page?: string | string[]
  sort?: string | string[]
  includePast?: string | string[]
}

export const EVENT_SEARCH_PARAM_KEYS: (keyof EventSearchParams)[] = [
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

/**
 * Build the search query in a stable parameter order. The page size is
 * fixed at 20 in v1 and never comes from the dashboard URL.
 */
export function buildEventSearchQuery(
  params: EventSearchParams,
): URLSearchParams {
  const query = new URLSearchParams()
  for (const key of EVENT_SEARCH_PARAM_KEYS) {
    const value = params[key]
    if (value === undefined) continue
    // Repeated values are forwarded as repeated parameters so the server
    // rejects them instead of the first value silently winning.
    if (Array.isArray(value)) {
      for (const entry of value) query.append(key, entry)
    } else {
      query.append(key, value)
    }
  }
  query.set('limit', '20')
  return query
}

export function searchEvents(
  token: string,
  params: EventSearchParams = {},
): Promise<EventsPage> {
  return apiRequest<EventsPage>(
    `/api/events/search?${buildEventSearchQuery(params).toString()}`,
    { token },
  )
}

export function fetchEvent(token: string, id: string): Promise<EventItem> {
  return apiRequest<EventItem>(`/api/events/${id}`, { token })
}

export function createEvent(
  token: string,
  input: CreateEventInput,
): Promise<EventItem> {
  return apiRequest<EventItem>('/api/events', {
    method: 'POST',
    body: input,
    token,
  })
}

/** Editable fields for a full-replacement update. Seat fields are never sent. */
export interface UpdateEventInput {
  eventCode: string
  name: string
  venue: string
  category: EventCategory
  startsAt: string
  pricePaise: number
}

export function updateEvent(
  token: string,
  eventId: string,
  input: UpdateEventInput,
): Promise<EventItem> {
  return apiRequest<EventItem>(`/api/events/${eventId}`, {
    method: 'PUT',
    body: input,
    token,
  })
}

/** Increase Capacity and SeatsAvailable by the given number of seats. */
export function addSeats(
  token: string,
  eventId: string,
  seats: number,
): Promise<EventItem> {
  return apiRequest<EventItem>(`/api/events/${eventId}/add-seats`, {
    method: 'POST',
    body: { seats },
    token,
  })
}

/** Delete a booking-free event. The server rejects booked events with 409. */
export function deleteEvent(token: string, eventId: string): Promise<void> {
  return apiRequest<void>(`/api/events/${eventId}`, {
    method: 'DELETE',
    token,
  })
}

export type BookingStatus = 'confirmed' | 'cancelled'

/** The event fields embedded in a booking representation. */
export interface BookingEventSummary {
  id: string
  eventCode: string
  name: string
  venue: string
  category: EventCategory
  startsAt: string
  pricePaise: number
}

/** The public booking shape, with the total price snapshotted at booking time. */
export interface Booking {
  id: string
  userId: string
  eventId: string
  tickets: number
  totalPricePaise: number
  status: BookingStatus
  createdAt: string
  updatedAt: string
  event: BookingEventSummary
}

export function bookEvent(
  token: string,
  eventId: string,
  tickets: number,
): Promise<Booking> {
  return apiRequest<Booking>(`/api/events/${eventId}/book`, {
    method: 'POST',
    body: { tickets },
    token,
  })
}

export interface BookingsPage {
  data: Booking[]
  page: number
  limit: number
  total: number
}

/** The caller's bookings newest-first, optionally filtered by status. */
export function fetchMyBookings(
  token: string,
  status: BookingStatus | null,
  page = 1,
  limit = 20,
): Promise<BookingsPage> {
  const query = new URLSearchParams()
  if (status !== null) query.set('status', status)
  query.set('page', String(page))
  query.set('limit', String(limit))
  return apiRequest<BookingsPage>(`/api/bookings/me?${query.toString()}`, { token })
}

/** Cancel a whole confirmed booking; the server restores its seats. */
export function cancelBooking(token: string, bookingId: string): Promise<Booking> {
  return apiRequest<Booking>(`/api/bookings/${bookingId}/cancel`, {
    method: 'POST',
    token,
  })
}
