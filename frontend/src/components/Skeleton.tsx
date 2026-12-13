/**
 * Skeleton loaders for the cold-start latency Render's free tier adds:
 * the page used to sit blank behind a lone "Loading…" line. Each skeleton
 * keeps a `role="status"` region with the same loading text screen readers
 * (and tests) already knew, while the blocks themselves are decorative.
 * The pulse is opacity-only and is stilled under prefers-reduced-motion.
 */
function Block({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-skeleton rounded-md bg-stone-200 ${className}`} />
}

export function EventCardSkeleton() {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-card">
      <Block className="h-5 w-2/5" />
      <Block className="mt-3 h-4 w-3/5" />
      <Block className="mt-2 h-4 w-1/2" />
      <div className="mt-4 flex items-end gap-3">
        <Block className="h-9 w-24" />
        <Block className="h-9 w-20" />
      </div>
    </div>
  )
}

export function EventListSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="mt-4">
      <p className="sr-only">{label}</p>
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-2">
        <EventCardSkeleton />
        <EventCardSkeleton />
        <EventCardSkeleton />
      </div>
    </div>
  )
}

export function BookingListSkeleton() {
  return (
    <div role="status" className="mt-4">
      <p className="sr-only">Loading bookings…</p>
      <div aria-hidden="true" className="space-y-3">
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className="rounded-2xl border border-stone-200 bg-white p-5 shadow-card"
          >
            <Block className="h-5 w-2/5" />
            <Block className="mt-3 h-4 w-3/5" />
            <Block className="mt-2 h-4 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function EventDetailSkeleton() {
  return (
    <div role="status" className="mt-4">
      <p className="sr-only">Loading event…</p>
      <div
        aria-hidden="true"
        className="rounded-2xl border border-stone-200 bg-white p-6 shadow-card"
      >
        <Block className="h-8 w-1/2" />
        <Block className="mt-3 h-4 w-1/4" />
        <Block className="mt-2 h-4 w-2/3" />
        <Block className="mt-2 h-4 w-1/2" />
        <div className="mt-6 flex items-end gap-3">
          <Block className="h-10 w-28" />
          <Block className="h-10 w-24" />
        </div>
      </div>
    </div>
  )
}
