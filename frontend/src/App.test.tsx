import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { AuthProvider } from './auth/AuthContext'
import {
  adminUser,
  errorBody,
  mockApiFetch,
  regularUser,
  type FetchHandler,
} from './test/mockApi'

function renderApp(route: string, handler: FetchHandler) {
  mockApiFetch(handler)
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  )
}

function authedHandler(user: typeof regularUser): FetchHandler {
  return (url, init) => {
    if (url.endsWith('/api/auth/me')) return { status: 200, body: user }
    if (url.endsWith('/api/auth/login')) {
      return { status: 200, body: { accessToken: 'fresh-token', user } }
    }
    if (url.endsWith('/api/auth/register')) {
      return { status: 201, body: { accessToken: 'fresh-token', user } }
    }
    void init
    return { status: 404, body: errorBody('not_found') }
  }
}

describe('protected app shell routing', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('redirects an unauthenticated visit to a protected page to login', async () => {
    renderApp('/', () => ({ status: 401, body: errorBody('unauthorized') }))

    expect(
      await screen.findByRole('heading', { name: /sign in/i }),
    ).toBeInTheDocument()
  })

  it('redirects an unauthenticated visit to the admin area to login', async () => {
    renderApp('/admin', () => ({ status: 401, body: errorBody('unauthorized') }))

    expect(
      await screen.findByRole('heading', { name: /sign in/i }),
    ).toBeInTheDocument()
  })

  it('shows the signed-in shell with logout and hides the admin area for regular users', async () => {
    localStorage.setItem('accessToken', 'stored-token')
    renderApp('/', authedHandler(regularUser))

    expect(await screen.findByText('ada@example.com')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /admin/i })).not.toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /account menu/i }))
    expect(screen.getByRole('menuitem', { name: /sign out/i })).toBeInTheDocument()
  })

  it('guards the admin area from regular users', async () => {
    localStorage.setItem('accessToken', 'stored-token')
    renderApp('/admin', authedHandler(regularUser))

    // Redirected home: the shell is visible, the admin page is not.
    expect(await screen.findByText('ada@example.com')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /admin/i })).not.toBeInTheDocument()
  })

  it('shows the admin area and navigation link to admins', async () => {
    localStorage.setItem('accessToken', 'stored-token')
    renderApp('/admin', authedHandler(adminUser))

    expect(
      await screen.findByRole('heading', { name: /admin/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /admin/i })).toBeInTheDocument()
  })

  it('a failed login shows the form error and stays on the login page', async () => {
    const handler: FetchHandler = (url) => {
      if (url.endsWith('/api/auth/login')) {
        return {
          status: 401,
          body: errorBody('invalid_credentials', 'Invalid email or password.'),
        }
      }
      return { status: 401, body: errorBody('unauthorized') }
    }
    renderApp('/login', handler)
    const user = userEvent.setup()

    await user.type(screen.getByLabelText(/email/i), 'ada@example.com')
    await user.type(screen.getByLabelText(/password/i), 'wrong-password')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid email or password.',
    )
    // Still on the form: no redirect, no loop.
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
  })

  it('registering auto-logs in and lands on the protected home page', async () => {
    renderApp('/register', authedHandler(regularUser))
    const user = userEvent.setup()

    await user.type(screen.getByLabelText(/email/i), 'ada@example.com')
    await user.type(screen.getByLabelText(/password/i), 'password-123')
    await user.click(screen.getByRole('button', { name: /^register$/i }))

    expect(await screen.findByText('ada@example.com')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /sign in/i })).not.toBeInTheDocument()
  })

  it('explains an expired session on the login page', async () => {
    localStorage.setItem('accessToken', 'expired-token')
    renderApp('/', () => ({
      status: 401,
      body: errorBody('unauthorized', 'Invalid or expired access token.'),
    }))

    expect(
      await screen.findByRole('heading', { name: /sign in/i }),
    ).toBeInTheDocument()
    expect(await screen.findByText(/session has expired/i)).toBeInTheDocument()
  })

  it('logging out returns to the login page', async () => {
    localStorage.setItem('accessToken', 'stored-token')
    renderApp('/', authedHandler(regularUser))
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole('button', { name: /account menu/i }),
    )
    await user.click(
      await screen.findByRole('menuitem', { name: /sign out/i }),
    )

    expect(
      await screen.findByRole('heading', { name: /sign in/i }),
    ).toBeInTheDocument()
  })
})
