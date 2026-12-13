import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context'
import { TicketIcon } from './icons'
import { secondaryButtonClassName } from './uiClasses'

export function AppShell({ children }: { children: ReactNode }) {
  const { user, isAdmin, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const handleSignOut = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const navLinkClass = (path: string) =>
    `font-medium transition-colors duration-150 ease-out-strong ${
      location.pathname === path
        ? 'text-brand-700'
        : 'text-stone-600 hover:text-brand-700'
    }`

  return (
    <div className="flex min-h-screen flex-col bg-paper font-sans text-stone-900">
      <header className="sticky top-0 z-40 border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Link
            to="/"
            className="flex min-w-0 items-center gap-2.5"
            aria-label="Event Ticket Booking home"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-600 text-white shadow-sm">
              <TicketIcon className="size-5" strokeWidth={2} />
            </span>
            <span className="truncate text-base font-semibold tracking-tight">
              Event Ticket Booking
            </span>
          </Link>

          <nav className="order-3 flex w-full items-center gap-4 text-sm md:order-2 md:w-auto">
            <Link to="/" className={navLinkClass('/')} aria-current={location.pathname === '/' ? 'page' : undefined}>
              Home
            </Link>
            <Link
              to="/my-bookings"
              className={navLinkClass('/my-bookings')}
              aria-current={location.pathname === '/my-bookings' ? 'page' : undefined}
            >
              My Bookings
            </Link>
            {isAdmin && (
              <Link
                to="/admin"
                className={navLinkClass('/admin')}
                aria-current={location.pathname === '/admin' ? 'page' : undefined}
              >
                Admin
              </Link>
            )}
          </nav>

          <div className="order-2 ml-auto flex min-w-0 items-center gap-2 sm:gap-3 md:order-3">
            {user && (
              <span className="flex min-w-0 items-center gap-2 text-sm text-stone-600">
                <span
                  className="max-w-[38vw] truncate sm:max-w-56 md:max-w-72"
                  title={user.email}
                >
                  {user.email}
                </span>
                <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700 ring-1 ring-brand-200 ring-inset">
                  {user.role}
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className={`${secondaryButtonClassName} shrink-0 whitespace-nowrap`}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </div>
  )
}
