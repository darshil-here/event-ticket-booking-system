/**
 * Skeleton loaders for the cold-start latency Render's free tier adds:
 * the page used to sit blank behind a lone "Loading…" line. Each skeleton
 * keeps a `role="status"` region with the same loading text screen readers
 * (and tests) already knew, while the blocks themselves are decorative.
 * The pulse is opacity-only and is stilled under prefers-reduced-motion.
 */
function Block({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-skeleton rounded-md bg-ink/10 ${className}`}
    />
  )
}

function WarmUpHint() {
  return (
    <p className="mb-4 font-mono text-xs tracking-wide text-ink-mute">
      Warming up the box office — on a cold start this can take a few
      seconds.
    </p>
  )
}

export function EventCardSkeleton() {
  return (
    <div className="flex overflow-hidden rounded-2xl border border-line bg-cream shadow-ticket">
      <Block className="m-4 h-16 w-14 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1 border-l border-dashed border-line-strong p-5">
        <Block className="h-5 w-2/5" />
        <Block className="mt-3 h-4 w-3/5" />
        <Block className="mt-2 h-4 w-1/2" />
        <div className="mt-4 flex items-end gap-3">
          <Block className="h-9 w-24" />
          <Block className="h-9 w-20" />
        </div>
      </div>
    </div>
  )
}

export function EventListSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="mt-4">
      <p className="sr-only">{label}</p>
      <WarmUpHint />
      <div aria-hidden="true" className="grid gap-4">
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
      <WarmUpHint />
      <div aria-hidden="true" className="space-y-4">
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className="flex overflow-hidden rounded-2xl border border-line bg-cream shadow-ticket"
          >
            <Block className="m-4 h-16 w-14 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 border-l border-dashed border-line-strong p-5">
              <Block className="h-5 w-2/5" />
              <Block className="mt-3 h-4 w-3/5" />
              <Block className="mt-2 h-4 w-1/2" />
            </div>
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
      <WarmUpHint />
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-3xl border border-ink bg-ink p-6 shadow-panel sm:p-8"
      >
        <Block className="h-4 w-32 bg-white/20" />
        <Block className="mt-4 h-10 w-1/2 bg-white/20" />
        <Block className="mt-3 h-4 w-2/3 bg-white/20" />
        <Block className="mt-2 h-4 w-1/2 bg-white/20" />
        <div className="mt-6 flex items-end gap-3">
          <Block className="h-10 w-28 bg-white/20" />
          <Block className="h-10 w-24 bg-white/20" />
        </div>
      </div>
    </div>
  )
}
