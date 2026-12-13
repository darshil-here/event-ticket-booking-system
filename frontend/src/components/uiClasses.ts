/**
 * Shared surface classes. Motion follows the design tokens in index.css:
 * exact properties only (never `transition: all`), 150ms strong ease-out,
 * and a subtle scale(0.97) press. Tailwind v4 compiles `hover:` under
 * `@media (hover: hover)`, so hover states never latch on touch.
 */
export const inputClassName =
  'mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 shadow-[inset_0_1px_2px_oklch(0_0_0/0.04)] transition-[border-color,box-shadow] duration-150 ease-out-strong hover:border-stone-400 focus:border-brand-500 disabled:opacity-50'

export const labelClassName = 'block text-sm font-medium text-stone-800'

export const cardClassName =
  'rounded-2xl border border-stone-200 bg-white shadow-card'

export const primaryButtonClassName =
  'rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition-[transform,background-color,opacity] duration-150 ease-out-strong hover:bg-brand-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50'

export const secondaryButtonClassName =
  'rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 transition-[transform,background-color,border-color,opacity] duration-150 ease-out-strong hover:border-stone-400 hover:bg-stone-50 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50'

export const dangerButtonClassName =
  'rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white transition-[transform,background-color,opacity] duration-150 ease-out-strong hover:bg-red-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50'

export const dangerOutlineButtonClassName =
  'rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 transition-[transform,background-color,border-color,opacity] duration-150 ease-out-strong hover:border-red-400 hover:bg-red-50 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50'

export const pagerButtonClassName = secondaryButtonClassName

export const fieldErrorClassName = 'mt-1 text-sm text-red-700'

export const mutedTextClassName = 'text-sm text-stone-600'
