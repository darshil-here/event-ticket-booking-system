import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRequest } from '../api/client'
import { errorBody, mockApiFetch, regularUser, type FetchHandler } from '../test/mockApi'
import { AuthProvider } from './AuthContext'
import { ACCESS_TOKEN_STORAGE_KEY, useAuth } from './auth-context'

function Probe() {
  const { status, user, token, login, logout } = useAuth()
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="email">{user?.email ?? 'none'}</span>
      <span data-testid="token">{token ?? 'none'}</span>
      <button
        type="button"
        onClick={() => {
          void login('ada@example.com', 'password-123').catch(() => undefined)
        }}
      >
        log in
      </button>
      <button type="button" onClick={() => logout()}>
        log out
      </button>
      <button
        type="button"
        onClick={() => {
          void apiRequest('/api/auth/me', { token, authenticated: true }).catch(
            () => undefined,
          )
        }}
      >
        protected call
      </button>
    </div>
  )
}

function renderProbe() {
  return render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  )
}

describe('AuthProvider', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('starts unauthenticated without a stored token and makes no request', async () => {
    const fetchMock = mockApiFetch(() => ({ status: 200, body: regularUser }))
    renderProbe()

    expect(await screen.findByText('unauthenticated')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('restores the session from a stored token via the current-user endpoint', async () => {
    localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, 'stored-token')
    const fetchMock = mockApiFetch(() => ({ status: 200, body: regularUser }))
    renderProbe()

    expect(await screen.findByText('ada@example.com')).toBeInTheDocument()
    expect(screen.getByTestId('status')).toHaveTextContent('authenticated')
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/auth/me')
  })

  it('clears an expired stored token when session restore returns 401', async () => {
    localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, 'expired-token')
    mockApiFetch(() => ({
      status: 401,
      body: errorBody('unauthorized', 'Invalid or expired access token.'),
    }))
    renderProbe()

    expect(await screen.findByText('unauthenticated')).toBeInTheDocument()
    expect(localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBeNull()
  })

  it('keeps the stored token when session restore fails for another reason', async () => {
    localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, 'stored-token')
    mockApiFetch(() => ({
      status: 503,
      body: errorBody('internal_error', 'Internal server error.'),
    }))
    renderProbe()

    expect(await screen.findByText('unauthenticated')).toBeInTheDocument()
    expect(localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBe('stored-token')
  })

  it('login stores the token and exposes the user; logout clears both', async () => {
    const handler: FetchHandler = (url) => {
      if (url.endsWith('/api/auth/login')) {
        return { status: 200, body: { accessToken: 'fresh-token', user: regularUser } }
      }
      return { status: 404, body: errorBody('not_found') }
    }
    mockApiFetch(handler)
    renderProbe()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'log in' }))

    expect(await screen.findByText('ada@example.com')).toBeInTheDocument()
    expect(screen.getByTestId('token')).toHaveTextContent('fresh-token')
    expect(localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBe('fresh-token')

    await user.click(screen.getByRole('button', { name: 'log out' }))

    expect(await screen.findByText('unauthenticated')).toBeInTheDocument()
    expect(localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBeNull()
  })

  it('a 401 from login leaves the session unauthenticated without storing a token', async () => {
    mockApiFetch(() => ({
      status: 401,
      body: errorBody('invalid_credentials', 'Invalid email or password.'),
    }))
    renderProbe()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'log in' }))

    expect(await screen.findByText('unauthenticated')).toBeInTheDocument()
    expect(localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBeNull()
  })

  it('a 401 from an authenticated call clears the session exactly once', async () => {
    const handler: FetchHandler = (url) => {
      if (url.endsWith('/api/auth/login')) {
        return { status: 200, body: { accessToken: 'fresh-token', user: regularUser } }
      }
      return {
        status: 401,
        body: errorBody('unauthorized', 'Invalid or expired access token.'),
      }
    }
    mockApiFetch(handler)
    const removeSpy = vi.spyOn(Storage.prototype, 'removeItem')
    renderProbe()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'log in' }))
    expect(await screen.findByText('ada@example.com')).toBeInTheDocument()

    removeSpy.mockClear()
    await user.click(screen.getByRole('button', { name: 'protected call' }))

    expect(await screen.findByText('unauthenticated')).toBeInTheDocument()
    expect(localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBeNull()
    const clears = removeSpy.mock.calls.filter(
      (call) => call[0] === ACCESS_TOKEN_STORAGE_KEY,
    )
    expect(clears).toHaveLength(1)
  })
})
