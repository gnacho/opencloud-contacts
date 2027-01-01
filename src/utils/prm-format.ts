/**
 * Formatting helpers for the personal relationship state.
 *
 * Two kinds of date live here and they must not be mixed up:
 *
 *  - instants (an activity, a note's creation), unix seconds, shown in the
 *    viewer's local time;
 *  - civil dates (a birthday, a reminder), year/month/day with no instant and
 *    an optional year. They are rendered from their parts and never pushed
 *    through a timezone, which is what makes a birthday jump a day.
 */

/** An instant as a local date, e.g. "14 Mar 2025". */
export function formatInstant(seconds: number | null | undefined, locale: string): string {
  if (seconds === null || seconds === undefined) return ''
  return new Date(seconds * 1000).toLocaleDateString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  })
}

/** An instant as a local date and time, for a tooltip. */
export function formatInstantLong(seconds: number | null | undefined, locale: string): string {
  if (seconds === null || seconds === undefined) return ''
  return new Date(seconds * 1000).toLocaleString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

/**
 * A civil date. Without a year it renders as day and month only, because
 * inventing one would show a wrong age next to it.
 */
export function formatCivilDate(
  year: number | null | undefined,
  month: number,
  day: number,
  locale: string
): string {
  // Midday UTC keeps the parts intact in every timezone the viewer may be in.
  const sample = new Date(Date.UTC(year ?? 2000, month - 1, day, 12))
  const opts: Intl.DateTimeFormatOptions = year
    ? { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }
    : { month: 'long', day: 'numeric', timeZone: 'UTC' }
  return sample.toLocaleDateString(locale, opts)
}

const DAY = 86400

/** Midnight UTC of the day it is where the reader is, in unix seconds. */
function localDay(seconds: number): number {
  const d = new Date(seconds * 1000)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 1000
}

/**
 * Whole days from the reader's day at `from` to the occurrence `at`, both unix
 * seconds. The module stores an occurrence at midnight UTC of its day, so its
 * day is read in UTC, while "today" is the one on the reader's calendar.
 */
export function daysUntil(at: number, from: number): number {
  return Math.floor(at / DAY) - localDay(from) / DAY
}

/**
 * The same for a task, whose due date is stored as local midnight (see
 * `dateInputToUnix`): in UTC that is the day before for anyone east of
 * Greenwich, and the task would be overdue on the day it is due.
 */
export function daysUntilDue(at: number, from: number): number {
  return (localDay(at) - localDay(from)) / DAY
}

/**
 * Next time a month/day comes round, as midnight UTC of that civil day, which
 * is how the module stores an occurrence. Today counts as the next one: a
 * birthday is not "in 365 days" while it is still being celebrated.
 *
 * A 29 February is clamped to the last day of the month in a common year, the
 * same rule the backend applies, so the countdown shown here agrees with the
 * reminder that will actually fire.
 */
export function nextOccurrence(month: number, day: number, from: number): number {
  const today = localDay(from)
  const year = new Date(today * 1000).getUTCFullYear()

  const thisYear = clampedUTC(year, month, day)
  if (thisYear >= today) return thisYear
  return clampedUTC(year + 1, month, day)
}

/** Midnight UTC of a civil day, with the day clamped to the month's length. */
function clampedUTC(year: number, month: number, day: number): number {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return Date.UTC(year, month - 1, Math.min(day, last)) / 1000
}

/** The age a person turns on a civil date, or null when the year is unknown. */
export function ageOn(
  year: number | null | undefined,
  month: number,
  day: number,
  at: Date
): number | null {
  if (!year) return null
  let age = at.getFullYear() - year
  const beforeBirthday =
    at.getMonth() + 1 < month || (at.getMonth() + 1 === month && at.getDate() < day)
  if (beforeBirthday) age -= 1
  return age < 0 ? null : age
}

/**
 * Local midnight of a `YYYY-MM-DD` value from a date input, as unix seconds.
 * An empty or malformed value is null, which the API reads as "no due date".
 */
export function dateInputToUnix(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [y, m, d] = value.split('-').map(Number)
  const local = new Date(y, m - 1, d)
  if (local.getFullYear() !== y || local.getMonth() !== m - 1 || local.getDate() !== d) return null
  return Math.floor(local.getTime() / 1000)
}

/** Unix seconds back into the `YYYY-MM-DD` a date input expects. */
export function unixToDateInput(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return ''
  const d = new Date(seconds * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * Civil parts of a `YYYY-MM-DD` value, keeping the year optional: `--03-14`
 * (the vCard shape for a birthday without a year) and `0000-03-14` both mean
 * "14 March, year unknown".
 */
export function parseCivilInput(
  value: string
): { year: number | null; month: number; day: number } | null {
  const withYear = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (withYear) {
    const year = Number(withYear[1])
    const month = Number(withYear[2])
    const day = Number(withYear[3])
    if (!isCivilDate(month, day)) return null
    return { year: year === 0 ? null : year, month, day }
  }
  const noYear = /^--(\d{2})-(\d{2})$/.exec(value)
  if (noYear) {
    const month = Number(noYear[1])
    const day = Number(noYear[2])
    if (!isCivilDate(month, day)) return null
    return { year: null, month, day }
  }
  return null
}

/** Whether a month/day pair exists in some year (29 February included). */
function isCivilDate(month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false
  const lengths = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return day <= lengths[month - 1]
}

/**
 * The vCard BDAY of a contact as civil parts, so an existing birthday can be
 * offered as the important date instead of asking for it again. Accepts
 * `YYYYMMDD`, `YYYY-MM-DD` and the yearless `--MMDD` / `--MM-DD`.
 */
export function civilFromVCardDate(
  value: string | undefined
): { year: number | null; month: number; day: number } | null {
  if (!value) return null
  const raw = value.trim()
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(raw)
  if (compact) return parseCivilInput(`${compact[1]}-${compact[2]}-${compact[3]}`)
  const yearless = /^--(\d{2})-?(\d{2})$/.exec(raw)
  if (yearless) return parseCivilInput(`--${yearless[1]}-${yearless[2]}`)
  return parseCivilInput(raw)
}

/**
 * A vCard birthday as something a person reads.
 *
 * The stored value is the property's own, and `formatBirthday` in the builder
 * normalises every birthday to `YYYYMMDD` on save, so the contact sheet was
 * showing an eight digit block for any card this app had ever written, and
 * `--0504` for a birthday whose year nobody knows (#239).
 *
 * A value that is not a date at all is shown exactly as stored: the builder
 * allows free text there, and guessing a reading for it would be worse than
 * repeating what the card says.
 */
export function formatVCardBirthday(value: string | undefined, locale: string): string {
  if (!value) return ''
  const civil = civilFromVCardDate(value)
  return civil ? formatCivilDate(civil.year, civil.month, civil.day, locale) : value
}

/**
 * The date of a life event, which has a year and may have nothing else.
 *
 * The three shapes are rendered as three different sentences rather than one
 * padded to look complete: "2011" is what is known, and "1 January 2011" would
 * be a day nobody recorded. A month with no day is the month, named.
 */
export function formatEventDate(
  year: number,
  month: number | null | undefined,
  day: number | null | undefined,
  locale: string
): string {
  if (!month) return String(year)
  // Midday UTC keeps the parts intact in every timezone the viewer may be in.
  const sample = new Date(Date.UTC(year, month - 1, day ?? 1, 12))
  const opts: Intl.DateTimeFormatOptions = day
    ? { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }
    : { year: 'numeric', month: 'long', timeZone: 'UTC' }
  return sample.toLocaleDateString(locale, opts)
}

/** A complete civil day as the value a `type="date"` input holds. */
export function dayToInput(year: number, month: number, day: number): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${year}-${pad(month)}-${pad(day)}`
}

/**
 * Today as a `YYYY-MM-DD` value, read from the local calendar rather than from
 * `toISOString()`: the ISO string is UTC, so east of Greenwich it hands back
 * tomorrow for most of the evening.
 */
export function todayInput(now: Date = new Date()): string {
  return dayToInput(now.getFullYear(), now.getMonth() + 1, now.getDate())
}
