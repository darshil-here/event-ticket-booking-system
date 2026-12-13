const priceFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
})

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

/**
 * Render integer paise as Indian rupees (paise / 100) in the en-IN locale.
 * BigInt inputs (exact products of two INT4 values) stay exact instead of
 * rounding through a float.
 */
export function formatPricePaise(pricePaise: number | bigint): string {
  if (typeof pricePaise === 'bigint') {
    const whole = pricePaise / 100n
    const remainder = pricePaise % 100n
    const fraction = String(remainder < 0n ? -remainder : remainder).padStart(2, '0')
    // Format the whole-rupee BigInt exactly, then swap the ".00" for the
    // true paise remainder.
    return priceFormatter.format(whole).replace(/\.\d{2}$/, `.${fraction}`)
  }
  return priceFormatter.format(pricePaise / 100)
}

const countFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 0,
})

/** Render a whole-number count with locale grouping: 1000000 -> "10,00,000". */
export function formatCount(count: number): string {
  return countFormatter.format(count)
}

/** Render a seat count with correct singular/plural: "1 seat available". */
export function seatsAvailableText(seatsAvailable: number): string {
  return seatsAvailable === 1
    ? '1 seat available'
    : `${formatCount(seatsAvailable)} seats available`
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

/**
 * Render an integer-paise string from a URL parameter as a rupees input
 * value, for example "150050" -> "1500.50" and "-100" -> "-1". Strings
 * that are not whole paise pass through unchanged so a hand-edited value
 * stays visible (and invalid) instead of being silently rewritten.
 */
export function paiseStringToRupeesInput(value: string): string {
  const trimmed = value.trim()
  if (!/^-?\d+$/.test(trimmed)) return value

  const negative = trimmed.startsWith('-')
  const digits = negative ? trimmed.slice(1) : trimmed
  const whole = digits.length > 2 ? digits.slice(0, -2) : '0'
  const fraction = digits.slice(-2).padStart(2, '0')
  const sign = negative ? '-' : ''
  return fraction === '00' ? `${sign}${whole}` : `${sign}${whole}.${fraction}`
}

function parseLocalDay(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const date = Number(match[3])
  const parsed = new Date(year, month - 1, date)
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== date
  ) {
    return null
  }
  return parsed
}

/** Map a local calendar day (YYYY-MM-DD) to its start-of-day UTC instant. */
export function localDayStartInstant(day: string): string | null {
  const parsed = parseLocalDay(day)
  return parsed ? parsed.toISOString() : null
}

/** Map a local calendar day (YYYY-MM-DD) to its end-of-day UTC instant. */
export function localDayEndInstant(day: string): string | null {
  const parsed = parseLocalDay(day)
  if (!parsed) return null
  parsed.setHours(23, 59, 59, 999)
  return parsed.toISOString()
}

/**
 * Render an ISO instant as the viewer's local date and time for a
 * `datetime-local` input (YYYY-MM-DDTHH:mm:ss), or '' if invalid.
 */
export function instantToLocalDateTimeInput(instant: string): string {
  const parsed = new Date(instant)
  if (Number.isNaN(parsed.getTime())) return ''
  const pad = (value: number) => String(value).padStart(2, '0')
  const month = pad(parsed.getMonth() + 1)
  const day = pad(parsed.getDate())
  const hours = pad(parsed.getHours())
  const minutes = pad(parsed.getMinutes())
  const seconds = pad(parsed.getSeconds())
  return `${parsed.getFullYear()}-${month}-${day}T${hours}:${minutes}:${seconds}`
}

/** Render an ISO instant as the viewer's local calendar day, or '' if invalid. */
export function instantToLocalDayInput(instant: string): string {
  const parsed = new Date(instant)
  if (Number.isNaN(parsed.getTime())) return ''
  const month = String(parsed.getMonth() + 1).padStart(2, '0')
  const date = String(parsed.getDate()).padStart(2, '0')
  return `${parsed.getFullYear()}-${month}-${date}`
}
