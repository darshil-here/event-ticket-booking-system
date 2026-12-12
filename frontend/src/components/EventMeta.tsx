import type { EventItem } from '../api/client'
import { formatEventStart, formatPricePaise } from '../format'

/** The catalogue fields shown for an event in list and detail views. */
export function EventMeta({ event }: { event: EventItem }) {
  return (
    <ul className="mt-1 space-y-0.5 text-sm text-neutral-600">
      <li>{event.venue}</li>
      <li>
        {event.category} · Starts {formatEventStart(event.startsAt)}
      </li>
      <li>
        {formatPricePaise(event.pricePaise)} · {event.seatsAvailable} seats
        available
        {event.seatsAvailable === 0 && (
          <span className="ml-2 font-medium text-red-700">Sold out</span>
        )}
      </li>
    </ul>
  )
}
