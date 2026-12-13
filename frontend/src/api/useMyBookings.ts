import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  fetchMyBookings,
  type BookingStatus,
  type BookingsPage,
} from './client'

/** The shared query-key prefix for the caller's booking history. */
export const MY_BOOKINGS_QUERY_KEY = ['my-bookings'] as const

/**
 * The caller's bookings page under the shared `my-bookings` query prefix,
 * so booking and cancelling can invalidate the history with one key.
 */
export function useMyBookings(
  token: string | null,
  status: BookingStatus | null,
  page = 1,
  limit = 20,
) {
  return useQuery<BookingsPage>({
    queryKey: [...MY_BOOKINGS_QUERY_KEY, status, page, limit],
    queryFn: () => fetchMyBookings(token as string, status, page, limit),
    // As with event search: status/page changes swap in place over the
    // previous page instead of collapsing to a skeleton.
    placeholderData: keepPreviousData,
    enabled: token !== null,
  })
}
