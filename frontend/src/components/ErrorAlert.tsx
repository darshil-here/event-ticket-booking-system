import type { FieldIssue } from '../api/client'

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
      className={`rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 ${className}`}
    >
      <span>{message}</span>
      {issues.map((issue) => (
        <span key={`${issue.field}:${issue.message}`} className="mt-1 block">
          {issue.message}
        </span>
      ))}
    </p>
  )
}
