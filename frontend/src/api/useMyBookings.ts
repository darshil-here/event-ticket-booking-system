import { useQuery } from '@tanstack/react-query'
import {
  fetchMyBookings,
  type BookingStatus,
  type BookingsPage,
} from './client'

/**
 * The caller's bookings page under the shared `my-bookings` query prefix,
 * so booking and cancelling can invalidate the history with one key.
 */
export function useMyBookings(
  token: string | null,
  status: BookingStatus | '',
  page = 1,
  limit = 20,
) {
  return useQuery<BookingsPage>({
    queryKey: ['my-bookings', status, page, limit],
    queryFn: () => fetchMyBookings(token as string, status, page, limit),
    enabled: token !== null,
  })
}
