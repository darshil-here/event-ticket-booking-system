import { useQuery } from '@tanstack/react-query'
import { fetchEvents, type EventsPage } from './client'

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
