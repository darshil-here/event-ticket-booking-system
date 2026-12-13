/**
 * Inline outline icons. One SVG per glyph, `currentColor` fills/strokes so
 * colour states come from CSS, stroke 1.5 beside regular text (2 beside
 * semibold). Decorative only: always aria-hidden.
 */
interface IconProps {
  className?: string
  strokeWidth?: number
}

function baseProps(strokeWidth: number) {
  return {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
  }
}

export function TicketIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M13 5v2" />
      <path d="M13 17v2" />
      <path d="M13 11v2" />
    </svg>
  )
}

export function MapPinIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <path d="M20 10c0 4.99-5.54 10.19-7.4 11.79a1 1 0 0 1-1.2 0C9.54 20.19 4 14.99 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  )
}

export function CalendarIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <path d="M8 2v4" />
      <path d="M16 2v4" />
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M3 10h18" />
    </svg>
  )
}

export function ChevronDownIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

export function SlidersIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <line x1="4" x2="4" y1="21" y2="14" />
      <line x1="4" x2="4" y1="10" y2="3" />
      <line x1="12" x2="12" y1="21" y2="12" />
      <line x1="12" x2="12" y1="8" y2="3" />
      <line x1="20" x2="20" y1="21" y2="16" />
      <line x1="20" x2="20" y1="12" y2="3" />
      <line x1="2" x2="6" y1="14" y2="14" />
      <line x1="10" x2="14" y1="8" y2="8" />
      <line x1="18" x2="22" y1="16" y2="16" />
    </svg>
  )
}

export function ArrowLeftIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <path d="M19 12H5" />
      <path d="m12 19-7-7 7-7" />
    </svg>
  )
}

export function ArrowRightIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  )
}

export function CheckIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  )
}

export function ClockIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

export function MinusIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <path d="M5 12h14" />
    </svg>
  )
}

export function PlusIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  )
}

export function SearchIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  )
}

export function EllipsisVerticalIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
      focusable={false}
    >
      <circle cx="12" cy="5" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="12" cy="19" r="1.8" />
    </svg>
  )
}

export function AlertIcon({ className, strokeWidth = 1.5 }: IconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className}>
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  )
}
