import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import { TicketIcon } from './icons'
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
    <main className="flex min-h-screen items-center justify-center bg-paper px-4 py-10 font-sans text-stone-900">
      <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-8 shadow-card">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-600 text-white shadow-sm">
            <TicketIcon className="size-5" strokeWidth={2} />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
        </div>
        {notice && (
          <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">
            {notice}
          </p>
        )}
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {error}
            </p>
          )}
          <div>
            <label htmlFor="email" className={labelClassName}>
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="username"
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
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={inputClassName}
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className={`${primaryButtonClassName} w-full py-2.5`}
          >
            {submitLabel}
          </button>
        </form>
        <p className="mt-4 text-sm text-stone-600">
          {alternatePrompt}{' '}
          <Link
            to={alternateTo}
            className="font-medium text-brand-700 underline-offset-2 transition-colors duration-150 ease-out-strong hover:text-brand-800 hover:underline"
          >
            {alternateLinkLabel}
          </Link>
        </p>
      </div>
    </main>
  )
}
