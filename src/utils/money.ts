/**
 * Money, kept in integer minor units from end to end.
 *
 * The backend stores an amount as an integer of the currency's smallest unit
 * with its ISO 4217 code beside it, and never converts or adds across
 * currencies. This module is the client half of that contract: it turns minor
 * units into text for the reader's locale and typed text back into minor units,
 * and it never lets a float carry a value in between.
 *
 * Why that matters in JavaScript specifically: `parseFloat('12.50') * 100` is
 * 1249.9999999999998, and `0.1 + 0.2` is 0.30000000000000004. A balance built
 * out of those shows a settled debt as 0.009999999999999787. So the parsing
 * here works on the digits of the string, not on a float.
 */

/**
 * How many decimal places a currency has, asked of Intl rather than kept in a
 * table here. JPY has none, most have two, a few (BHD, KWD, TND) have three,
 * and a hardcoded 100 is wrong for all of those - wrong in a way that only
 * shows up for the one user who has a debt in that currency.
 */
export function minorUnitDigits(currency: string, locale = 'en'): number {
  const code = currency.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(code)) return 2
  try {
    const digits = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code
    }).resolvedOptions().maximumFractionDigits
    return typeof digits === 'number' ? digits : 2
  } catch {
    // A well formed code the runtime does not know still formats; this is the
    // belt for an environment with no currency data at all.
    return 2
  }
}

/**
 * Minor units as currency text in the reader's locale.
 *
 * An amount with no currency is not a price, so the pair is required: the
 * backend already guarantees they travel together, and formatting a bare
 * number as money would be inventing the missing half.
 */
export function formatMoney(
  minor: number | null | undefined,
  currency: string | null | undefined,
  locale: string
): string {
  if (minor === null || minor === undefined) return ''
  const code = (currency ?? '').trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(code)) return ''
  const digits = minorUnitDigits(code, locale)
  const value = minor / 10 ** digits
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format(value)
  } catch {
    return `${value.toFixed(digits)} ${code}`
  }
}

/**
 * Typed text as minor units, or null when it is not a number.
 *
 * Both separators are accepted, because a Spanish keyboard types "12,50" and
 * the numeric keypad types "12.50" for the same amount. The rules, in order:
 *
 *  - With both separators present, the **last** one is the decimal point and
 *    the other is grouping. That is true of "1.234,56" and of "1,234.56".
 *  - With one separator, it is grouping only when it could actually be
 *    grouping: exactly three digits after it and one to three before. So
 *    "1.234" in euros is one thousand two hundred and thirty four, while
 *    "1.23" is one and a bit and "12.9999" is thirteen. Guessing wrong by a
 *    factor of a thousand is worse than a rule that can be written down.
 *  - In a currency with no decimals, every separator is grouping.
 *
 * Extra precision is rounded rather than refused, since the field renders the
 * stored value back and the user sees what was kept.
 */
export function parseMoney(text: string, currency: string, locale = 'en'): number | null {
  const cleaned = text.replace(/\s/g, '').replace(/[^\d,.-]/g, '')
  if (cleaned === '' || cleaned === '-') return null
  if (!/^-?[\d.,]+$/.test(cleaned)) return null

  const negative = cleaned.startsWith('-')
  const body = negative ? cleaned.slice(1) : cleaned
  const digits = minorUnitDigits(currency, locale)

  const lastComma = body.lastIndexOf(',')
  const lastDot = body.lastIndexOf('.')
  const lastSep = Math.max(lastComma, lastDot)

  let whole = body
  let fraction = ''
  if (lastSep >= 0 && digits > 0) {
    const head = body.slice(0, lastSep)
    const tail = body.slice(lastSep + 1)
    const bothPresent = lastComma >= 0 && lastDot >= 0
    // Grouping is only possible with exactly three digits after the separator
    // and one to three before it: "1.234" can be a thousand, "12.9999" cannot
    // be anything but a decimal.
    //
    // Except in a currency with three decimals, where three digits is exactly
    // the precision: "1.500" dinars is one and a half, not fifteen hundred.
    // The currency decides, which is also what makes the round trip through
    // moneyToInput hold.
    const couldBeGrouping = tail.length === 3 && digits !== 3 && /^\d{1,3}$/.test(head)
    // The same separator twice is grouping too: a number has one decimal point.
    const repeated = !bothPresent && /[.,]/.test(head)
    if (tail.length > 0 && !repeated && (bothPresent || !couldBeGrouping)) {
      whole = head
      fraction = tail
    }
  }

  // Whatever is left of the decimal point is digits and grouping only.
  whole = whole.replace(/[.,]/g, '')
  if (!/^\d*$/.test(whole) || !/^\d*$/.test(fraction)) return null
  if (whole === '' && fraction === '') return null

  const scaled = scaleFraction(fraction, digits)
  const minor = Number(whole || '0') * 10 ** digits + scaled
  if (!Number.isFinite(minor) || !Number.isSafeInteger(minor)) return null
  return negative ? -minor : minor
}

/**
 * The fractional digits as minor units, padded or rounded to the currency's
 * precision. Done on the string, because this is exactly where a float would
 * turn 50 into 49.99999999999999.
 */
function scaleFraction(fraction: string, digits: number): number {
  if (digits === 0) return 0
  if (fraction.length <= digits) return Number(fraction.padEnd(digits, '0') || '0')
  const kept = Number(fraction.slice(0, digits))
  const next = Number(fraction[digits])
  return next >= 5 ? kept + 1 : kept
}

/**
 * Minor units as the plain number an input field holds, with no currency
 * symbol or grouping: the value goes back through `parseMoney`, so grouping
 * separators in it would have to be re-guessed.
 */
export function moneyToInput(minor: number | null | undefined, currency: string): string {
  if (minor === null || minor === undefined) return ''
  const digits = minorUnitDigits(currency)
  if (digits === 0) return String(minor)
  const sign = minor < 0 ? '-' : ''
  const abs = Math.abs(minor)
  const whole = Math.floor(abs / 10 ** digits)
  const fraction = String(abs % 10 ** digits).padStart(digits, '0')
  return `${sign}${whole}.${fraction}`
}
