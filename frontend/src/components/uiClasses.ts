/**
 * Shared surface classes for the marquee playbill system. Motion follows
 * the tokens in index.css: exact properties only (never `transition: all`),
 * 150ms strong ease-out, and a subtle press. Tailwind v4 compiles `hover:`
 * under `@media (hover: hover)`, so hover states never latch on touch.
 */
export const inputClassName =
  'mt-1.5 w-full rounded-lg border border-line-strong bg-white px-3.5 py-2.5 text-[15px] text-ink shadow-[inset_0_1px_2px_oklch(0.12_0.02_60/0.05)] transition-[border-color,box-shadow] duration-150 ease-out-strong hover:border-ink-mute focus:border-ink disabled:opacity-50 placeholder:text-ink-mute/70'

export const labelClassName =
  'block text-[13px] font-semibold tracking-wide text-ink-soft uppercase'

export const cardClassName =
  'rounded-2xl border border-line bg-cream shadow-ticket'

/** The one loud action on a screen: stamped marquee red. */
export const primaryButtonClassName =
  'rounded-lg bg-marquee px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-[transform,background-color,opacity] duration-150 ease-out-strong hover:bg-marquee-dark active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50'

/** Ink button for admin/commit actions that should not compete with Book. */
export const inkButtonClassName =
  'rounded-lg bg-ink px-4 py-2.5 text-sm font-semibold text-paper shadow-sm transition-[transform,background-color,opacity] duration-150 ease-out-strong hover:bg-ink-soft active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50'

export const secondaryButtonClassName =
  'rounded-lg border border-line-strong bg-cream px-3.5 py-2 text-sm font-medium text-ink-soft transition-[transform,background-color,border-color,opacity] duration-150 ease-out-strong hover:border-ink-mute hover:bg-paper active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50'

export const dangerButtonClassName =
  'rounded-lg bg-marquee px-3.5 py-2 text-sm font-semibold text-white transition-[transform,background-color,opacity] duration-150 ease-out-strong hover:bg-marquee-dark active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50'

export const dangerOutlineButtonClassName =
  'rounded-lg border border-marquee/40 bg-cream px-3.5 py-2 text-sm font-medium text-marquee transition-[transform,background-color,border-color,opacity] duration-150 ease-out-strong hover:border-marquee hover:bg-marquee-tint active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50'

export const pagerButtonClassName = secondaryButtonClassName

export const eyebrowClassName =
  'font-mono text-[11px] font-medium tracking-[0.22em] text-marquee uppercase'

export const pageTitleClassName =
  'font-display text-4xl font-semibold tracking-tight text-ink sm:text-[2.75rem] sm:leading-[1.05]'

export const fieldErrorClassName = 'mt-1.5 text-sm text-marquee-dark'

export const mutedTextClassName = 'text-sm text-ink-mute'
