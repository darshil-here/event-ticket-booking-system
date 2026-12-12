import { vi } from 'vitest'

export interface MockResponseSpec {
  status: number
  body?: unknown
}

export type FetchHandler = (url: string, init: RequestInit) => MockResponseSpec

/** Replace global fetch with a handler-driven stub returning Response-like objects. */
export function mockApiFetch(handler: FetchHandler) {
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    const { status, body } = handler(url, init ?? {})
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body ?? ''),
    } as Response
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

export const regularUser = {
  id: '11111111-1111-1111-1111-111111111111',
  email: 'ada@example.com',
  role: 'user',
  createdAt: '2026-12-12T00:00:00.000Z',
}

export const adminUser = {
  ...regularUser,
  id: '22222222-2222-2222-2222-222222222222',
  email: 'root@example.com',
  role: 'admin',
}

export function errorBody(code: string, message = 'Something failed.') {
  return { error: { code, message } }
}
