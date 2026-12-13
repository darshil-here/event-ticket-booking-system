import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context'
import { TicketIcon } from './icons'

export function AppShell({ children }: { children: ReactNode }) {
  const { user, isAdmin, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const handleSignOut = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const isActive = (path: string) =>
    path === '/'
      ? location.pathname === '/' || location.pathname.startsWith('/events/')
      : location.pathname === path

  const navLinkClass = (path: string) =>
    `inline-flex min-h-10 items-center rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition-[background-color,color,transform] duration-150 ease-out-strong active:scale-[0.97] ${
      isActive(path)
        ? 'bg-paper text-ink shadow-sm'
        : 'text-paper/75 hover:bg-white/10 hover:text-paper'
    }`

  return (
    <div className="flex min-h-svh flex-col bg-paper font-sans text-ink">
      <header
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
        className="sticky top-0 z-40 border-b-[3px] border-double border-gold bg-ink text-paper shadow-panel"
      >
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <Link
            to="/"
            className="flex min-w-0 items-center gap-3"
            aria-label="Event Ticket Booking home"
          >
            <span className="grid size-10 shrink-0 -rotate-3 place-items-center rounded-xl bg-gold text-ink shadow-sm">
              <TicketIcon className="size-5.5" strokeWidth={2} />
            </span>
            <span className="truncate font-display text-lg font-semibold tracking-tight">
              Event Ticket <span className="text-gold italic">Booking</span>
            </span>
          </Link>

          <nav
            aria-label="Primary"
            className="order-3 flex w-full items-center gap-1.5 md:order-2 md:w-auto"
          >
            <Link
              to="/"
              className={navLinkClass('/')}
              aria-current={isActive('/') ? 'page' : undefined}
            >
              Home
            </Link>
            <Link
              to="/my-bookings"
              className={navLinkClass('/my-bookings')}
              aria-current={
                location.pathname === '/my-bookings' ? 'page' : undefined
              }
            >
              My Bookings
            </Link>
            {isAdmin && (
              <Link
                to="/admin"
                className={navLinkClass('/admin')}
                aria-current={
                  location.pathname === '/admin' ? 'page' : undefined
                }
              >
                Admin
              </Link>
            )}
          </nav>

          <div className="order-2 ml-auto flex min-w-0 items-center gap-2 sm:gap-3 md:order-3">
            {user && (
              <span className="flex min-w-0 items-center gap-2 text-sm text-paper/80">
                <span
                  className="max-w-[38vw] truncate sm:max-w-56 md:max-w-72"
                  title={user.email}
                >
                  {user.email}
                </span>
                <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 font-mono text-[11px] tracking-wide text-gold uppercase ring-1 ring-white/20 ring-inset">
                  {user.role}
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="shrink-0 rounded-lg border border-paper/30 px-3 py-1.5 text-sm font-medium whitespace-nowrap text-paper transition-[transform,background-color,border-color] duration-150 ease-out-strong hover:border-paper/60 hover:bg-white/10 active:scale-[0.97]"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl flex-1 bg-playbill-dots px-4 py-8 sm:px-6 sm:py-10"
      >
        {children}
      </main>

      <footer className="border-t border-line">
        <div
          style={{
            paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
          }}
          className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 sm:px-6"
        >
          <p className="font-display text-sm font-semibold text-ink">
            Event Ticket <span className="text-marquee italic">Booking</span>
          </p>
          <p className="font-mono text-[11px] tracking-wide text-ink-mute">
            All event times are shown in your local timezone.
          </p>
        </div>
      </footer>
    </div>
  )
}
