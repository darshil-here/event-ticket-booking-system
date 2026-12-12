import { describe, expect, it } from 'vitest'
import { formatEventStart, formatPricePaise, rupeesToPaise } from './format'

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
