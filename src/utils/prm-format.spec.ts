import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  ageOn,
  civilFromVCardDate,
  dateInputToUnix,
  daysUntil,
  daysUntilDue,
  formatCivilDate,
  formatInstant,
  formatVCardBirthday,
  nextOccurrence,
  parseCivilInput,
  unixToDateInput
} from './prm-format'

/** Midnight UTC of a civil day, as the module stores an occurrence. */
function utc(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day) / 1000
}

describe('formatInstant', () => {
  it('is empty without an instant', () => {
    expect(formatInstant(null, 'en-GB')).toBe('')
    expect(formatInstant(undefined, 'en-GB')).toBe('')
  })

  it('renders an instant in the given locale', () => {
    // 2025-03-14T12:00:00Z
    const out = formatInstant(1741953600, 'en-GB')
    expect(out).toMatch(/2025/)
    expect(out).toMatch(/Mar/)
  })
})

describe('formatCivilDate', () => {
  it('keeps the day and month when the year is unknown', () => {
    const out = formatCivilDate(null, 3, 14, 'en-GB')
    expect(out).toMatch(/14/)
    expect(out).toMatch(/March/)
    expect(out).not.toMatch(/\d{4}/)
  })

  it('includes the year when it is known', () => {
    expect(formatCivilDate(1984, 3, 14, 'en-GB')).toMatch(/1984/)
  })

  // The bug this guards: rendering a civil date through a local timezone moves
  // a birthday to the previous day for anyone west of Greenwich.
  it('does not shift the day of 1 January', () => {
    expect(formatCivilDate(2000, 1, 1, 'en-GB')).toMatch(/\b1\b/)
    expect(formatCivilDate(2000, 1, 1, 'en-GB')).toMatch(/January/)
  })

  it('renders 29 February without a year', () => {
    expect(formatCivilDate(null, 2, 29, 'en-GB')).toMatch(/29/)
  })
})

describe('daysUntil', () => {
  const day = 86400
  const noon = 12 * 3600

  it('is zero on the same civil day', () => {
    expect(daysUntil(0, noon)).toBe(0)
  })

  it('counts civil days, not 24 hour steps', () => {
    // Midnight UTC of tomorrow seen from midday today is still "in 1 day".
    expect(daysUntil(day, noon)).toBe(1)
    expect(daysUntil(30 * day, noon)).toBe(30)
  })

  it('is negative for a day already past', () => {
    expect(daysUntil(0, day + noon)).toBe(-1)
  })
})

describe('nextOccurrence', () => {
  it('is today when the date falls on the current day', () => {
    // Midday UTC of 14 March 2025.
    expect(nextOccurrence(3, 14, utc(2025, 3, 14) + 12 * 3600)).toBe(utc(2025, 3, 14))
  })

  it('stays in this year for a date still to come', () => {
    expect(nextOccurrence(12, 25, utc(2025, 3, 14))).toBe(utc(2025, 12, 25))
  })

  it('rolls to next year once the date has passed', () => {
    expect(nextOccurrence(1, 1, utc(2025, 3, 14))).toBe(utc(2026, 1, 1))
  })

  // Same rule as the backend: a 29 February falls back to the 28th in a common
  // year, so the countdown matches the reminder that will fire.
  it('clamps 29 February to the 28th in a common year', () => {
    expect(nextOccurrence(2, 29, utc(2025, 1, 10))).toBe(utc(2025, 2, 28))
  })

  it('keeps 29 February in a leap year', () => {
    expect(nextOccurrence(2, 29, utc(2024, 1, 10))).toBe(utc(2024, 2, 29))
  })

  it('clamps a 31 in a thirty day month', () => {
    expect(nextOccurrence(4, 31, utc(2025, 4, 1))).toBe(utc(2025, 4, 30))
  })
})

describe('ageOn', () => {
  it('has no age without a year', () => {
    expect(ageOn(null, 3, 14, new Date(2025, 2, 14))).toBeNull()
  })

  it('counts the birthday of the day as reached', () => {
    expect(ageOn(1984, 3, 14, new Date(2025, 2, 14))).toBe(41)
  })

  it('does not count a birthday still to come this year', () => {
    expect(ageOn(1984, 3, 14, new Date(2025, 2, 13))).toBe(40)
    expect(ageOn(1984, 3, 14, new Date(2025, 1, 20))).toBe(40)
  })

  it('has no age for a year in the future', () => {
    expect(ageOn(2030, 3, 14, new Date(2025, 2, 14))).toBeNull()
  })
})

describe('dateInputToUnix / unixToDateInput', () => {
  it('round-trips a date input value', () => {
    const seconds = dateInputToUnix('2025-03-14')
    expect(seconds).not.toBeNull()
    expect(unixToDateInput(seconds)).toBe('2025-03-14')
  })

  it('is null for an empty or malformed value', () => {
    expect(dateInputToUnix('')).toBeNull()
    expect(dateInputToUnix('14/03/2025')).toBeNull()
    expect(dateInputToUnix('2025-3-14')).toBeNull()
  })

  it('rejects a day the month does not have instead of rolling it over', () => {
    expect(dateInputToUnix('2023-02-29')).toBeNull()
    expect(dateInputToUnix('2025-04-31')).toBeNull()
  })

  it('is empty converting back from no timestamp', () => {
    expect(unixToDateInput(null)).toBe('')
    expect(unixToDateInput(undefined)).toBe('')
  })
})

describe('parseCivilInput', () => {
  it('reads a full date', () => {
    expect(parseCivilInput('1984-03-14')).toEqual({ year: 1984, month: 3, day: 14 })
  })

  it('reads a yearless date', () => {
    expect(parseCivilInput('--03-14')).toEqual({ year: null, month: 3, day: 14 })
  })

  it('treats year zero as unknown', () => {
    expect(parseCivilInput('0000-03-14')).toEqual({ year: null, month: 3, day: 14 })
  })

  it('accepts 29 February without a year', () => {
    expect(parseCivilInput('--02-29')).toEqual({ year: null, month: 2, day: 29 })
  })

  it('rejects an impossible month or day', () => {
    expect(parseCivilInput('1984-13-01')).toBeNull()
    expect(parseCivilInput('1984-02-30')).toBeNull()
    expect(parseCivilInput('1984-00-10')).toBeNull()
  })

  it('rejects anything that is not a date', () => {
    expect(parseCivilInput('')).toBeNull()
    expect(parseCivilInput('tomorrow')).toBeNull()
  })
})

describe('formatVCardBirthday', () => {
  it('reads the compact form this app writes on every save', () => {
    // `formatBirthday` normalises to YYYYMMDD, so this is what the stored
    // value looks like for any card the app has touched (#239).
    expect(formatVCardBirthday('19850504', 'en')).toBe('May 4, 1985')
  })

  it('leaves out a year nobody knows instead of printing the dashes', () => {
    expect(formatVCardBirthday('--0504', 'en')).toBe('May 4')
  })

  it('reads the extended form other clients write', () => {
    expect(formatVCardBirthday('1985-05-04', 'en')).toBe('May 4, 1985')
  })

  it('repeats a value that is not a date at all', () => {
    // The builder allows free text in BDAY, and inventing a reading for it
    // would be worse than showing what the card says.
    expect(formatVCardBirthday('san juan', 'en')).toBe('san juan')
  })

  it('says nothing when there is no birthday', () => {
    expect(formatVCardBirthday(undefined, 'en')).toBe('')
  })
})

describe('civilFromVCardDate', () => {
  it('reads the compact vCard form', () => {
    expect(civilFromVCardDate('19840314')).toEqual({ year: 1984, month: 3, day: 14 })
  })

  it('reads the dashed form', () => {
    expect(civilFromVCardDate('1984-03-14')).toEqual({ year: 1984, month: 3, day: 14 })
  })

  it('reads a birthday stored without a year', () => {
    expect(civilFromVCardDate('--0314')).toEqual({ year: null, month: 3, day: 14 })
    expect(civilFromVCardDate('--03-14')).toEqual({ year: null, month: 3, day: 14 })
  })

  it('has nothing to offer for an absent or free text BDAY', () => {
    expect(civilFromVCardDate(undefined)).toBeNull()
    expect(civilFromVCardDate('')).toBeNull()
    expect(civilFromVCardDate('circa 1984')).toBeNull()
  })
})

describe('days counted where the reader is', () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each(['Europe/Madrid', 'UTC', 'America/New_York', 'Asia/Tokyo'])(
    'a task due today is due today in %s',
    (zone) => {
      vi.stubEnv('TZ', zone)
      const now = new Date(2026, 0, 5, 12).getTime() / 1000
      expect(daysUntilDue(dateInputToUnix('2026-01-05')!, now)).toBe(0)
      expect(daysUntilDue(dateInputToUnix('2026-01-06')!, now)).toBe(1)
      expect(daysUntilDue(dateInputToUnix('2026-01-04')!, now)).toBe(-1)
    }
  )

  it('a reminder for tomorrow is not for today in the evening in New York', () => {
    vi.stubEnv('TZ', 'America/New_York')
    const evening = new Date(2026, 0, 4, 21).getTime() / 1000
    expect(daysUntil(utc(2026, 1, 5), evening)).toBe(1)
    expect(nextOccurrence(1, 4, evening)).toBe(utc(2026, 1, 4))
  })
})
