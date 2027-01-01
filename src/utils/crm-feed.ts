/**
 * The address-book-wide views of the relationship features (home, reminders,
 * pets) as pure functions over what the module returns.
 *
 * They live here rather than in the views for the same reason the vCard
 * parser does: what is worth asserting about them (which bucket a reminder
 * falls in, who counts as "not heard from in a while", what order a year is
 * read in) is arithmetic, and arithmetic is tested without a DOM.
 */

import type { Translate } from './relationship-labels'
import { daysUntil, daysUntilDue } from './prm-format'
import type {
  BookSummary,
  Frequency,
  PRMJournalEntry,
  PRMLifeEvent,
  PRMReminder,
  PRMTask
} from '../types/prm'

const DAY = 86400

/** The plural form of a translation, as `$ngettext` provides it. */
export type PluralTranslate = (
  singular: string,
  plural: string,
  count: number,
  params?: Record<string, string | number>
) => string

/**
 * "every 2 weeks", "once": the repeat of a reminder as words.
 *
 * The four recurring cases are pluralised through `$ngettext` rather than an
 * `every === 1` guard, so the singular is not only correct as long as someone
 * remembers to read the guard (the same fix the contact page got).
 */
export function frequencyLabel(
  frequency: Frequency,
  every: number,
  $gettext: Translate,
  $ngettext: PluralTranslate
): string {
  switch (frequency) {
    case 'daily':
      return $ngettext('every day', 'every %{n} days', every, { n: every })
    case 'weekly':
      return $ngettext('every week', 'every %{n} weeks', every, { n: every })
    case 'monthly':
      return $ngettext('every month', 'every %{n} months', every, { n: every })
    case 'yearly':
      return $ngettext('every year', 'every %{n} years', every, { n: every })
    default:
      return $gettext('once')
  }
}

/** "today", "tomorrow", "in 5 days", "3 days late". */
export function countdownLabel(
  days: number,
  $gettext: Translate,
  $ngettext: PluralTranslate
): string {
  if (days < 0) return $ngettext('1 day late', '%{n} days late', -days, { n: -days })
  if (days === 0) return $gettext('today')
  if (days === 1) return $gettext('tomorrow')
  return $gettext('in %{n} days', { n: String(days) })
}

export type ReminderBucket = 'overdue' | 'week' | 'month' | 'later'
export const REMINDER_BUCKETS: readonly ReminderBucket[] = ['overdue', 'week', 'month', 'later']

/** Where a reminder that is `days` away goes on the reminders page. */
export function reminderBucket(days: number): ReminderBucket {
  if (days < 0) return 'overdue'
  if (days <= 7) return 'week'
  if (days <= 31) return 'month'
  return 'later'
}

export interface DatedReminder {
  reminder: PRMReminder
  days: number
}

/**
 * Pending reminders grouped by how soon they are, soonest first inside each
 * group. A reminder with no next occurrence (a one-off already fired) is not
 * pending and is left out; the contact page still lists it.
 */
export function groupReminders(
  reminders: PRMReminder[],
  now: number
): Array<{ bucket: ReminderBucket; items: DatedReminder[] }> {
  const dated = reminders
    .filter((r) => r.next_at !== null)
    .map((r) => ({ reminder: r, days: daysUntil(r.next_at as number, now) }))
    .sort((a, b) => a.days - b.days || a.reminder.id - b.reminder.id)
  return REMINDER_BUCKETS.map((bucket) => ({
    bucket,
    items: dated.filter((d) => reminderBucket(d.days) === bucket)
  })).filter((g) => g.items.length > 0)
}

export interface StaleContact {
  contact: string
  days: number
}

/**
 * Contacts with at least one logged interaction whose last one is older than
 * `threshold` days, longest silence first.
 *
 * Someone with no interaction at all is deliberately not here: most of an
 * address book is people nobody means to keep in touch with (the plumber, a
 * former colleague's assistant), and a list that names all of them is a list
 * nobody reads. Logging one interaction is how a contact opts in.
 */
export function staleContacts(
  summary: BookSummary | null,
  now: number,
  threshold: number
): StaleContact[] {
  if (!summary) return []
  const out: StaleContact[] = []
  for (const s of Object.values(summary.contacts)) {
    if (!s.last_activity_at) continue
    const days = Math.floor((now - s.last_activity_at) / DAY)
    if (days > threshold) out.push({ contact: s.contact, days })
  }
  return out.sort((a, b) => b.days - a.days || a.contact.localeCompare(b.contact))
}

export type AttentionItem =
  | { kind: 'reminder'; sort: number; reminder: PRMReminder; days: number }
  | { kind: 'task'; sort: number; task: PRMTask; days: number }
  | { kind: 'stale'; sort: number; contact: string; days: number }

/**
 * "Needs your attention": what is due this week, tasks due within two days or
 * late, and people not heard from in a while. Ordered by urgency, with the
 * silences after anything that has a date, because a date is a promise and a
 * silence is only a nudge.
 */
export function attentionItems(
  reminders: PRMReminder[],
  tasks: PRMTask[],
  stale: StaleContact[],
  now: number
): AttentionItem[] {
  const out: AttentionItem[] = []
  for (const r of reminders) {
    if (r.next_at === null) continue
    const days = daysUntil(r.next_at, now)
    if (days <= 7) out.push({ kind: 'reminder', sort: days, reminder: r, days })
  }
  for (const t of tasks) {
    if (t.completed_at || t.due_at === null) continue
    const days = daysUntilDue(t.due_at, now)
    if (days <= 2) out.push({ kind: 'task', sort: days, task: t, days })
  }
  for (const s of stale) {
    out.push({ kind: 'stale', sort: 1000 + (100000 - s.days), contact: s.contact, days: s.days })
  }
  return out.sort((a, b) => a.sort - b.sort)
}

export type FeedItem =
  | { kind: 'event'; key: string; year: number; order: number; event: PRMLifeEvent }
  | { kind: 'journal'; key: string; year: number; order: number; entry: PRMJournalEntry }

/**
 * The address book's history for the home page: life events and journal
 * entries, newest year first, and inside a year the dated ones newest first
 * with the year-only ones after them (a "sometime in 2011" sorts below every
 * day of 2011 because nothing places it higher).
 */
export function feedByYear(
  events: PRMLifeEvent[],
  journal: PRMJournalEntry[]
): Array<{ year: number; items: FeedItem[] }> {
  const items: FeedItem[] = [
    ...events.map((event) => ({
      kind: 'event' as const,
      key: `e${event.id}`,
      year: event.date.year,
      order: (event.date.month ?? 0) * 100 + (event.date.day ?? 0),
      event
    })),
    ...journal.map((entry) => ({
      kind: 'journal' as const,
      key: `j${entry.id}`,
      year: entry.date.year,
      order: entry.date.month * 100 + entry.date.day,
      entry
    }))
  ]
  const years = [...new Set(items.map((i) => i.year))].sort((a, b) => b - a)
  return years.map((year) => ({
    year,
    items: items
      .filter((i) => i.year === year)
      .sort((a, b) => b.order - a.order || a.key.localeCompare(b.key))
  }))
}
