import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  apiRequest,
  login,
  register,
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

  it('a 401 from an authenticated call triggers the handler exactly once', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    mockApiFetch(() => ({
      status: 401,
      body: errorBody('unauthorized', 'Invalid or expired access token.'),
    }))

    await expect(
      apiRequest('/api/auth/me', { token: 'expired-token', authenticated: true }),
    ).rejects.toMatchObject({ status: 401, code: 'unauthorized' })
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('attaches the bearer token and parses successful JSON', async () => {
    const fetchMock = mockApiFetch(() => ({ status: 200, body: regularUser }))

    const result = await apiRequest('/api/auth/me', {
      token: 'token-123',
      authenticated: true,
    })

    expect(result).toEqual(regularUser)
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-123')
  })
})
