import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import {
  CalendarIcon,
  MapPinIcon,
  TicketIcon,
} from './icons'
import {
  ErrorAlert,
} from './ErrorAlert'
import {
  inputClassName,
  labelClassName,
  primaryButtonClassName,
} from './uiClasses'

interface AuthFormProps {
  heading: string
  submitLabel: string
  notice?: string
  alternatePrompt: string
  alternateLinkLabel: string
  alternateTo: string
  onSubmit: (email: string, password: string) => Promise<void>
}

const perks = [
  { icon: CalendarIcon, label: 'Browse upcoming events' },
  { icon: TicketIcon, label: 'Book seats in seconds' },
  { icon: MapPinIcon, label: 'Find every booking in My Bookings' },
]

export function AuthForm({
  heading,
  submitLabel,
  notice,
  alternatePrompt,
  alternateLinkLabel,
  alternateTo,
  onSubmit,
}: AuthFormProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const isRegister = heading === 'Register'

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await onSubmit(email, password)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Something went wrong. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="flex min-h-svh flex-col bg-paper font-sans text-ink lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Marquee panel: the venue signage. Purely presentational — the
          form stays the single h1 and the only interactive surface. */}
      <div
        aria-hidden="true"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
        className="relative overflow-hidden border-b-[3px] border-double border-gold bg-ink text-paper lg:border-r-[3px] lg:border-b-0"
      >
        <TicketIcon
          className="pointer-events-none absolute -right-10 -bottom-14 size-72 rotate-12 text-white/[0.06]"
          strokeWidth={1}
        />
        <div className="relative flex h-full flex-col justify-between gap-8 p-6 sm:p-10">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 -rotate-3 place-items-center rounded-xl bg-gold text-ink">
              <TicketIcon className="size-5.5" strokeWidth={2} />
            </span>
            <span className="font-display text-lg font-semibold tracking-tight">
              Event Ticket <span className="text-gold italic">Booking</span>
            </span>
          </div>

          <div className="max-w-md">
            <p className="font-display text-4xl leading-[1.08] font-semibold tracking-tight sm:text-5xl">
              Your seat is{' '}
              <span className="text-gold italic">waiting.</span>
            </p>
            <ul className="mt-6 space-y-2.5 text-[15px] text-paper/80">
              {perks.map(({ icon: Icon, label }) => (
                <li key={label} className="flex items-center gap-2.5">
                  <Icon className="size-4.5 shrink-0 text-gold" strokeWidth={2} />
                  {label}
                </li>
              ))}
            </ul>
          </div>

          <p className="hidden font-mono text-[11px] tracking-[0.22em] text-paper/50 uppercase lg:block">
            Box office — est. for tonight&rsquo;s crowd
          </p>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center bg-playbill-dots px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <p className="font-mono text-[11px] font-medium tracking-[0.22em] text-marquee uppercase">
            {isRegister ? 'New account' : 'Welcome back'}
          </p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">
            {heading}
          </h1>
          <p className="mt-2 text-[15px] text-ink-mute">
            {isRegister
              ? 'Create an account to book events and track them in My Bookings.'
              : 'Sign in to book events and manage your tickets.'}
          </p>

          {notice && (
            <p className="mt-5 rounded-xl border border-gold/60 border-l-4 border-l-gold bg-gold-soft px-4 py-3 text-sm text-ink">
              {notice}
            </p>
          )}

          <form
            onSubmit={(event) => void handleSubmit(event)}
            className="mt-6 space-y-4"
          >
            {error && <ErrorAlert message={error} className="mt-0" />}
            <div>
              <label htmlFor="email" className={labelClassName}>
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={inputClassName}
              />
            </div>
            <div>
              <label htmlFor="password" className={labelClassName}>
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                enterKeyHint="send"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={inputClassName}
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className={`${primaryButtonClassName} flex w-full items-center justify-center gap-2 py-3 text-[15px]`}
            >
              {submitting && (
                <span
                  aria-hidden="true"
                  className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white [animation-duration:0.7s]"
                />
              )}
              {submitLabel}
            </button>
          </form>

          <p className="mt-5 text-sm text-ink-mute">
            {alternatePrompt}{' '}
            <Link
              to={alternateTo}
              className="font-semibold text-marquee underline-offset-4 transition-[color,opacity] duration-150 ease-out-strong hover:text-marquee-dark hover:underline active:opacity-70"
            >
              {alternateLinkLabel}
            </Link>
          </p>
        </div>
      </div>
    </main>
  )
}
