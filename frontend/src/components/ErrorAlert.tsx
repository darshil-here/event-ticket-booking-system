import type { FieldIssue } from '../api/client'
import { AlertIcon } from './icons'

/**
 * The shared error banner: the server message plus any per-field details,
 * rendered identically on the dashboard and in booking controls.
 */
export function ErrorAlert({
  message,
  issues = [],
  className = 'mt-4',
}: {
  message: string
  issues?: FieldIssue[]
  className?: string
}) {
  return (
    <p
      role="alert"
      className={`flex gap-2.5 rounded-xl border border-marquee/25 border-l-4 border-l-marquee bg-marquee-tint px-4 py-3 text-sm text-ink ${className}`}
    >
      <AlertIcon className="mt-0.5 size-4 shrink-0 text-marquee" strokeWidth={2} />
      <span>
        <span>{message}</span>
        {issues.map((issue) => (
          <span key={`${issue.field}:${issue.message}`} className="mt-1 block">
            {issue.message}
          </span>
        ))}
      </span>
    </p>
  )
}
