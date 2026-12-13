import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context'
import { EllipsisVerticalIcon, TicketIcon } from './icons'

export function AppShell({ children }: { children: ReactNode }) {
  const { user, isAdmin, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  const handleSignOut = () => {
    setMenuOpen(false)
    logout()
    navigate('/login', { replace: true })
  }

  // Account menu dismissal on route change (adjusted during render,
  // like the dashboard URL sync, rather than in an effect).
  const [prevPathname, setPrevPathname] = useState(location.pathname)
  if (location.pathname !== prevPathname) {
    setPrevPathname(location.pathname)
    setMenuOpen(false)
  }

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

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
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6 md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <Link
            to="/"
            className="flex min-w-0 items-center gap-3 md:justify-self-start"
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
            className="order-3 flex w-full items-center gap-1.5 md:order-none md:w-auto md:justify-self-center"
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

          <div
            ref={menuRef}
            className="relative order-2 ml-auto md:order-none md:ml-0 md:justify-self-end"
          >
            <button
              ref={menuButtonRef}
              type="button"
              aria-label="Account menu"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls="account-menu"
              onClick={() => setMenuOpen((open) => !open)}
              className="grid size-10 place-items-center rounded-lg border border-paper/30 text-paper transition-[transform,background-color,border-color] duration-150 ease-out-strong hover:border-paper/60 hover:bg-white/10 active:scale-[0.97]"
            >
              <EllipsisVerticalIcon className="size-5" />
            </button>
            <div
              id="account-menu"
              role="menu"
              aria-label="Account"
              inert={!menuOpen}
              className={`absolute top-full right-0 z-50 mt-2 w-64 origin-top-right rounded-xl border border-line bg-cream p-3 text-ink shadow-panel transition-[opacity,transform] duration-150 ease-out-strong ${
                menuOpen
                  ? 'pointer-events-auto scale-100 opacity-100'
                  : 'pointer-events-none scale-[0.97] opacity-0'
              }`}
            >
              {user && (
                <div className="mb-3 flex items-center gap-2 border-b border-line px-1 pb-3">
                  <span
                    className="min-w-0 flex-1 truncate text-sm text-ink-soft"
                    title={user.email}
                  >
                    {user.email}
                  </span>
                  <span className="shrink-0 rounded-full bg-gold-soft px-2 py-0.5 font-mono text-[11px] tracking-wide text-ink uppercase ring-1 ring-gold/60 ring-inset">
                    {user.role}
                  </span>
                </div>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={handleSignOut}
                className="flex w-full items-center rounded-lg border border-line-strong bg-cream px-3.5 py-2 text-left text-sm font-medium whitespace-nowrap text-ink-soft transition-[transform,background-color,border-color] duration-150 ease-out-strong hover:border-ink-mute hover:bg-paper active:scale-[0.97]"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl flex-1 bg-playbill-dots px-4 py-8 sm:px-6 sm:py-10"
      >
        {children}
      </main>
    </div>
  )
}
