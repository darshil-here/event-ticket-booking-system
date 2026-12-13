import type { EventCategory, EventItem } from '../api/client'
import {
  formatEventStart,
  formatPricePaise,
  seatsAvailableText,
} from '../format'
import { CalendarIcon, MapPinIcon } from './icons'

const pillBase =
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] font-medium tracking-wide whitespace-nowrap uppercase ring-1 ring-inset'

/** Category spine colour per category; the label stays the raw API value. */
const categoryDotClassName: Record<EventCategory, string> = {
  concert: 'bg-cat-concert',
  conference: 'bg-cat-conference',
  sports: 'bg-cat-sports',
  theatre: 'bg-cat-theatre',
  other: 'bg-cat-other',
}

/**
 * The perforated date stub from a ticket: big display day, month and
 * weekday. Decorative next to the full "Starts …" row, so aria-hidden.
 */
export function EventDateStub({
  startsAt,
  dark = false,
}: {
  startsAt: string
  dark?: boolean
}) {
  const instant = new Date(startsAt)
  const valid = !Number.isNaN(instant.getTime())
  const day = valid
    ? new Intl.DateTimeFormat('en-IN', { day: '2-digit' }).format(instant)
    : '—'
  const month = valid
    ? new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(instant)
    : ''
  const weekday = valid
    ? new Intl.DateTimeFormat('en-IN', { weekday: 'short' }).format(instant)
    : ''

  return (
    <div
      aria-hidden="true"
      className={`flex w-[4.5rem] shrink-0 flex-col items-center justify-center gap-0.5 self-stretch px-2 py-4 text-center ${
        dark ? 'text-paper' : 'text-ink'
      }`}
    >
      <span
        className={`font-mono text-[10px] font-medium tracking-[0.22em] uppercase ${
          dark ? 'text-gold' : 'text-marquee'
        }`}
      >
        {month}
      </span>
      <span className="font-display text-[2rem] leading-none font-semibold tabular-nums">
        {day}
      </span>
      <span
        className={`font-mono text-[10px] tracking-[0.18em] uppercase ${
          dark ? 'text-paper/60' : 'text-ink-mute'
        }`}
      >
        {weekday}
      </span>
    </div>
  )
}

/**
 * The catalogue fields shown for an event in list and detail views:
 * venue and start as icon rows, then price, a category pill, and seat
 * badges (availability, plus a separate Sold out stamp at zero).
 * `tone="dark"` renders the same words on the ink playbill hero.
 */
export function EventMeta({
  event,
  tone = 'light',
}: {
  event: EventItem
  tone?: 'light' | 'dark'
}) {
  const soldOut = event.seatsAvailable === 0
  const lowSeats = event.seatsAvailable > 0 && event.seatsAvailable <= 5
  const dark = tone === 'dark'

  return (
    <div
      className={`mt-3 space-y-1.5 text-sm ${
        dark ? 'text-paper/80' : 'text-ink-soft'
      }`}
    >
      <p className="flex items-start gap-2">
        <MapPinIcon
          className={`mt-0.5 size-4 shrink-0 ${dark ? 'text-gold' : 'text-ink-mute'}`}
        />
        <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">
          {event.venue}
        </span>
      </p>
      <p className="flex items-start gap-2">
        <CalendarIcon
          className={`mt-0.5 size-4 shrink-0 ${dark ? 'text-gold' : 'text-ink-mute'}`}
        />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          Starts {formatEventStart(event.startsAt)}
        </span>
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-2">
        <span
          className={`font-mono text-lg font-semibold tabular-nums ${
            dark ? 'text-paper' : 'text-ink'
          }`}
        >
          {formatPricePaise(event.pricePaise)}
        </span>
        <span
          className={`${pillBase} ${
            dark
              ? 'bg-white/10 text-paper ring-white/20'
              : 'bg-paper text-ink-soft ring-line'
          }`}
        >
          <span
            aria-hidden="true"
            className={`size-1.5 rounded-full ${categoryDotClassName[event.category]}`}
          />
          {event.category}
        </span>
        <span
          className={`${pillBase} tabular-nums ${
            soldOut
              ? dark
                ? 'bg-marquee text-white ring-marquee'
                : 'bg-marquee-tint text-marquee-dark ring-marquee/30'
              : lowSeats
                ? dark
                  ? 'bg-gold-soft text-ink ring-gold'
                  : 'bg-gold-soft text-ink ring-gold/60'
                : dark
                  ? 'bg-white/10 text-paper ring-white/20'
                  : 'bg-leaf-tint text-leaf ring-leaf/25'
          }`}
        >
          {seatsAvailableText(event.seatsAvailable)}
        </span>
        {soldOut && (
          <span className="inline-flex -rotate-3 items-center rounded-md bg-marquee px-2.5 py-1 font-mono text-[11px] font-semibold tracking-[0.14em] text-white uppercase shadow-sm">
            Sold out
          </span>
        )}
      </div>
    </div>
  )
}
