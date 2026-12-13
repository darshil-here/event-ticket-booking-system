import type { EventCategory, EventItem } from '../api/client'
import {
  formatEventStart,
  formatPricePaise,
  seatsAvailableText,
} from '../format'
import { CalendarIcon, MapPinIcon } from './icons'

const pillBase =
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset'

/** Category pill tint per category; the label stays the raw API value. */
const categoryPillClassName: Record<EventCategory, string> = {
  concert: 'bg-violet-100 text-violet-800 ring-violet-200',
  conference: 'bg-sky-100 text-sky-800 ring-sky-200',
  sports: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  theatre: 'bg-rose-100 text-rose-800 ring-rose-200',
  other: 'bg-amber-100 text-amber-900 ring-amber-200',
}

/**
 * The catalogue fields shown for an event in list and detail views:
 * venue and start as icon rows, then price, a category pill, and seat
 * badges (availability, plus a separate Sold out badge at zero) with
 * spacing instead of run-together text.
 */
export function EventMeta({ event }: { event: EventItem }) {
  const soldOut = event.seatsAvailable === 0
  const lowSeats = event.seatsAvailable > 0 && event.seatsAvailable <= 5

  return (
    <div className="mt-2.5 space-y-1.5 text-sm text-stone-600">
      <p className="flex items-center gap-1.5">
        <MapPinIcon className="size-4 shrink-0 text-stone-400" />
        {event.venue}
      </p>
      <p className="flex items-center gap-1.5">
        <CalendarIcon className="size-4 shrink-0 text-stone-400" />
        Starts {formatEventStart(event.startsAt)}
      </p>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 pt-1.5">
        <span className="font-mono text-[15px] font-semibold text-stone-900 tabular-nums">
          {formatPricePaise(event.pricePaise)}
        </span>
        <span className={`${pillBase} ${categoryPillClassName[event.category]}`}>
          {event.category}
        </span>
        <span
          className={`${pillBase} tabular-nums ${
            soldOut
              ? 'bg-red-100 text-red-800 ring-red-200'
              : lowSeats
                ? 'bg-amber-100 text-amber-900 ring-amber-300'
                : 'bg-emerald-100 text-emerald-800 ring-emerald-200'
          }`}
        >
          {seatsAvailableText(event.seatsAvailable)}
        </span>
        {soldOut && (
          <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-white">
            Sold out
          </span>
        )}
      </div>
    </div>
  )
}
