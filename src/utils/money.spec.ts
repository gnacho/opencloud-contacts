import { describe, expect, it } from 'vitest'

import { formatMoney, minorUnitDigits, moneyToInput, parseMoney } from './money'

describe('minorUnitDigits', () => {
  it('is not always two', () => {
    // The reason the scale is asked for instead of hardcoded as 100.
    expect(minorUnitDigits('EUR')).toBe(2)
    expect(minorUnitDigits('USD')).toBe(2)
    expect(minorUnitDigits('JPY')).toBe(0)
    expect(minorUnitDigits('BHD')).toBe(3)
  })

  it('falls back to two for a code it cannot resolve', () => {
    expect(minorUnitDigits('')).toBe(2)
    expect(minorUnitDigits('EU')).toBe(2)
  })
})

describe('formatMoney', () => {
  it('scales by the currency, not by a hundred', () => {
    // 1500 is fifteen euros but one thousand five hundred yen.
    expect(formatMoney(1500, 'EUR', 'en')).toContain('15.00')
    expect(formatMoney(1500, 'JPY', 'en')).toContain('1,500')
    expect(formatMoney(1500, 'JPY', 'en')).not.toContain('15.00')
    expect(formatMoney(1500, 'BHD', 'en')).toContain('1.500')
  })

  it('renders in the reader locale', () => {
    const es = formatMoney(1234567, 'EUR', 'es-ES')
    expect(es).toContain('12.345,67')
    const en = formatMoney(1234567, 'EUR', 'en-GB')
    expect(en).toContain('12,345.67')
  })

  it('is empty without both halves of a price', () => {
    expect(formatMoney(null, 'EUR', 'en')).toBe('')
    expect(formatMoney(undefined, 'EUR', 'en')).toBe('')
    expect(formatMoney(1500, '', 'en')).toBe('')
    expect(formatMoney(1500, null, 'en')).toBe('')
  })
})

describe('parseMoney', () => {
  it('takes either separator as the decimal point', () => {
    expect(parseMoney('12,50', 'EUR')).toBe(1250)
    expect(parseMoney('12.50', 'EUR')).toBe(1250)
    expect(parseMoney('12', 'EUR')).toBe(1200)
    expect(parseMoney(' 12.5 ', 'EUR')).toBe(1250)
  })

  it('does not go through a float', () => {
    // parseFloat('12.50') * 100 is 1249.9999999999998, so a float path would
    // give 1249 here once truncated.
    expect(parseMoney('12.50', 'EUR')).toBe(1250)
    expect(parseMoney('0.29', 'EUR')).toBe(29)
    expect(parseMoney('1.0050', 'EUR')).toBe(101)
    expect(parseMoney('8.30', 'EUR')).toBe(830)
  })

  it('reads the last separator as decimal when both appear', () => {
    expect(parseMoney('1.234,56', 'EUR')).toBe(123456)
    expect(parseMoney('1,234.56', 'EUR')).toBe(123456)
    expect(parseMoney('1.234.567,89', 'EUR')).toBe(123456789)
  })

  it('treats a lone separator as grouping only when it could be', () => {
    // Grouping needs exactly three digits after it and at most three before.
    expect(parseMoney('1.234', 'EUR')).toBe(123400)
    expect(parseMoney('1,234', 'EUR')).toBe(123400)
    expect(parseMoney('999.999', 'EUR')).toBe(99999900)
    // Everything else is a decimal point, however many digits follow.
    expect(parseMoney('1.23', 'EUR')).toBe(123)
    expect(parseMoney('1234.567', 'EUR')).toBe(123457)
    expect(parseMoney('12.9999', 'EUR')).toBe(1300)
  })

  it('has no decimals at all in a zero decimal currency', () => {
    expect(parseMoney('1,500', 'JPY')).toBe(1500)
    expect(parseMoney('1.500', 'JPY')).toBe(1500)
    expect(parseMoney('1500', 'JPY')).toBe(1500)
  })

  it('uses three decimals where the currency has three', () => {
    expect(parseMoney('1.500', 'BHD')).toBe(1500)
    expect(parseMoney('0.25', 'BHD')).toBe(250)
  })

  it('rounds extra precision instead of truncating it', () => {
    expect(parseMoney('12.9999', 'EUR')).toBe(1300)
    expect(parseMoney('12.9949', 'EUR')).toBe(1299)
  })

  it('rejects what is not a number', () => {
    expect(parseMoney('', 'EUR')).toBeNull()
    expect(parseMoney('   ', 'EUR')).toBeNull()
    expect(parseMoney('abc', 'EUR')).toBeNull()
    expect(parseMoney('-', 'EUR')).toBeNull()
  })

  it('ignores a currency symbol the user pasted in', () => {
    expect(parseMoney('15,00 €', 'EUR')).toBe(1500)
    expect(parseMoney('$15.00', 'USD')).toBe(1500)
  })
})

describe('moneyToInput', () => {
  it('round trips through parseMoney', () => {
    for (const [minor, currency] of [
      [1250, 'EUR'],
      [29, 'EUR'],
      [1500, 'JPY'],
      [1500, 'BHD'],
      [100000000, 'EUR']
    ] as Array<[number, string]>) {
      const text = moneyToInput(minor, currency)
      expect(parseMoney(text, currency)).toBe(minor)
    }
  })

  it('writes no grouping, which would have to be guessed back', () => {
    expect(moneyToInput(123456789, 'EUR')).toBe('1234567.89')
    expect(moneyToInput(1500, 'JPY')).toBe('1500')
  })

  it('is empty for an unknown price', () => {
    expect(moneyToInput(null, 'EUR')).toBe('')
    expect(moneyToInput(undefined, 'EUR')).toBe('')
  })
})

describe('parseMoney with several grouping separators', () => {
  it('reads a repeated separator as grouping', () => {
    expect(parseMoney('1.234.567', 'EUR')).toBe(123456700)
    expect(parseMoney('1,234,567', 'EUR')).toBe(123456700)
    expect(parseMoney('1.234.567,89', 'EUR')).toBe(123456789)
  })
})
