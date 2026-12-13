import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  buildEventSearchQuery,
  fetchEvents,
  searchEvents,
  type EventSearchParams,
  type EventsPage,
} from './client'

/**
 * Upcoming-events page under the shared `events` query prefix, so creating
 * an event can invalidate the dashboard and admin lists with one key.
 */
export function useEventsPage(
  token: string | null,
  page: number,
  limit = 20,
) {
  return useQuery<EventsPage>({
    queryKey: ['events', 'list', page, limit],
    queryFn: () => fetchEvents(token as string, page, limit),
    enabled: token !== null,
  })
}

/**
 * Filtered events page under the same `events` prefix. The query key is
 * the built API query string, so any URL filter or page change is a
 * distinct cached result, and back/forward navigation restores it.
 */
export function useEventSearch(
  token: string | null,
  params: EventSearchParams,
) {
  const queryString = buildEventSearchQuery(params).toString()
  return useQuery<EventsPage>({
    queryKey: ['events', 'search', queryString],
    queryFn: () => searchEvents(token as string, params),
    // Keep the previous page on screen while a filter/page change loads
    // (the backend can cold-start for tens of seconds): the list swaps in
    // place instead of collapsing to a skeleton and jumping back.
    placeholderData: keepPreviousData,
    enabled: token !== null,
  })
}
