import { describe, expect, it } from 'vitest'
import {
  formatEventStart,
  formatPricePaise,
  instantToLocalDateTimeInput,
  instantToLocalDayInput,
  localDayEndInstant,
  localDayStartInstant,
  paiseStringToRupeesInput,
  rupeesToPaise,
  seatsAvailableText,
} from './format'

describe('formatPricePaise', () => {
  it('renders paise as Indian rupees', () => {
    expect(formatPricePaise(150000)).toMatch(/1,500/)
    expect(formatPricePaise(150000)).toMatch(/₹|INR/)
    expect(formatPricePaise(0)).toMatch(/0/)
  })

  it('divides paise by 100, keeping fractional rupees', () => {
    expect(formatPricePaise(150050)).toMatch(/1,500\.50/)
    expect(formatPricePaise(99)).toMatch(/0\.99/)
  })
})

describe('seatsAvailableText', () => {
  it('uses the singular for exactly one seat', () => {
    expect(seatsAvailableText(1)).toBe('1 seat available')
  })

  it('uses the plural otherwise, including zero', () => {
    expect(seatsAvailableText(0)).toBe('0 seats available')
    expect(seatsAvailableText(97)).toBe('97 seats available')
  })
})

describe('formatEventStart', () => {
  it('renders the instant with year and time information', () => {
    const formatted = formatEventStart('2026-12-20T18:30:00.000Z')
    expect(formatted).toContain('2026')
    expect(formatted).toMatch(/\d/)
  })

  it('formats different instants differently', () => {
    expect(formatEventStart('2026-12-20T18:30:00.000Z')).not.toBe(
      formatEventStart('2027-01-05T09:00:00.000Z'),
    )
  })
})

describe('rupeesToPaise', () => {
  it.each([
    ['1500', 150000],
    ['1500.5', 150050],
    ['1500.55', 150055],
    ['0', 0],
    ['0.01', 1],
    [' 42 ', 4200],
    ['007', 700],
  ])('converts %j to %i paise', (input, expected) => {
    expect(rupeesToPaise(input)).toBe(expected)
  })

  it.each(['', 'abc', '-1', '1.234', '1,500', '.5', '5.', '9999999999999999'])(
    'rejects %j',
    (input) => {
      expect(rupeesToPaise(input)).toBeNull()
    },
  )
})

describe('paiseStringToRupeesInput', () => {
  it.each([
    ['150000', '1500'],
    ['150050', '1500.50'],
    ['150005', '1500.05'],
    ['0', '0'],
    ['1', '0.01'],
    ['99', '0.99'],
    ['-100', '-1'],
    ['-150050', '-1500.50'],
  ])('renders paise string %j as %j rupees', (input, expected) => {
    expect(paiseStringToRupeesInput(input)).toBe(expected)
  })

  it.each(['', 'abc', '10.5'])('passes non-paise string %j through unchanged', (input) => {
    expect(paiseStringToRupeesInput(input)).toBe(input)
  })
})

describe('local day to instant conversion', () => {
  it('maps a local calendar day to start-of-day and end-of-day UTC instants', () => {
    expect(localDayStartInstant('2026-12-20')).toBe(
      new Date(2026, 11, 20).toISOString(),
    )
    expect(localDayEndInstant('2026-12-20')).toBe(
      new Date(2026, 11, 20, 23, 59, 59, 999).toISOString(),
    )
  })

  it.each(['', 'not-a-day', '2026/12/20', '2026-13-01', '2026-02-30'])(
    'rejects invalid day %j',
    (input) => {
      expect(localDayStartInstant(input)).toBeNull()
      expect(localDayEndInstant(input)).toBeNull()
    },
  )
})

describe('instantToLocalDateTimeInput', () => {
  it('renders the local date and time of an instant for a datetime-local input', () => {
    const instant = new Date(2026, 11, 20, 18, 30, 5).toISOString()
    expect(instantToLocalDateTimeInput(instant)).toBe('2026-12-20T18:30:05')
  })

  it.each(['', 'garbage'])('renders invalid instant %j as empty', (input) => {
    expect(instantToLocalDateTimeInput(input)).toBe('')
  })
})

describe('instantToLocalDayInput', () => {
  it('renders the local calendar day of an instant', () => {
    const afternoon = new Date(2026, 11, 20, 15, 30).toISOString()
    const endOfDay = new Date(2026, 11, 20, 23, 59, 59, 999).toISOString()
    expect(instantToLocalDayInput(afternoon)).toBe('2026-12-20')
    expect(instantToLocalDayInput(endOfDay)).toBe('2026-12-20')
  })

  it.each(['', 'garbage'])('renders invalid instant %j as empty', (input) => {
    expect(instantToLocalDayInput(input)).toBe('')
  })
})
