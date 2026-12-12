const priceFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
})

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

/** Render integer paise as Indian rupees (paise / 100) in the en-IN locale. */
export function formatPricePaise(pricePaise: number): string {
  return priceFormatter.format(pricePaise / 100)
}

/** Render an ISO start instant in the viewer's local timezone. */
export function formatEventStart(startsAtIso: string): string {
  const instant = new Date(startsAtIso)
  if (Number.isNaN(instant.getTime())) return 'Unknown date'
  return dateFormatter.format(instant)
}

/**
 * Convert a rupees text amount such as "1500.55" to integer paise without
 * floating-point error. Returns null for anything that is not a plain
 * non-negative amount with at most two decimal places.
 */
export function rupeesToPaise(input: string): number | null {
  const trimmed = input.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null

  const [whole, fraction = ''] = trimmed.split('.')
  const paise = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  if (!Number.isSafeInteger(paise)) return null
  return paise
}
