import { useLocation } from 'react-router-dom'

const OPTIONS = [
  { value: '', label: 'Demo data' },
  { value: 'worst', label: 'Worst case' },
  { value: 'empty', label: 'Empty' },
  { value: 'one', label: 'One' },
] as const

/**
 * Dev-only fixture switch for the break-ui pass: sets `?data=` in the URL
 * (full reload so queries refetch), which the local mock API honours via
 * Referer. Plain neutral chrome — deliberately not part of the design
 * under test. Never renders in production or test builds.
 */
export function WorstCaseToggle() {
  const location = useLocation()
  if (!import.meta.env.DEV || import.meta.env.MODE === 'test') return null

  const current = new URLSearchParams(location.search).get('data') ?? ''

  const switchTo = (value: string) => {
    const params = new URLSearchParams(location.search)
    if (value === '') params.delete('data')
    else params.set('data', value)
    const query = params.toString()
    window.location.assign(
      `${location.pathname}${query ? `?${query}` : ''}`,
    )
  }

  return (
    <div
      role="group"
      aria-label="Fixture data"
      className="fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-stone-200/95 p-1 shadow-lg backdrop-blur"
      style={{
        fontFamily: 'system-ui, sans-serif',
        bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
      }}
    >
      {OPTIONS.map((option) => {
        const active = current === option.value
        return (
          <button
            key={option.label}
            type="button"
            aria-pressed={active}
            onClick={() => switchTo(option.value)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              active
                ? 'bg-white text-stone-900 shadow'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
