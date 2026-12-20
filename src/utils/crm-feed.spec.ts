import { describe, expect, it } from 'vitest'
import {
  attentionItems,
  countdownLabel,
  feedByYear,
  frequencyLabel,
  groupReminders,
  reminderBucket,
  staleContacts
} from './crm-feed'
import type { BookSummary, PRMJournalEntry, PRMLifeEvent, PRMReminder, PRMTask } from '../types/prm'

const DAY = 86400
// Midday UTC on 19 December 2026, so "days" are whole in every timezone.
const NOW = Date.UTC(2026, 11, 19, 12) / 1000
const at = (days: number) => Date.UTC(2026, 11, 19) / 1000 + days * DAY

const t = (msgid: string, params?: Record<string, string>) =>
  msgid.replace(/%\{(\w+)\}/g, (_, k: string) => params?.[k] ?? '')

// The plural mock picks the singular or plural form by the count, the way
// `$ngettext` does, then substitutes the parameters.
const tn = (
  singular: string,
  plural: string,
  count: number,
  params?: Record<string, string | number>
) =>
  (count === 1 ? singular : plural).replace(/%\{(\w+)\}/g, (_, k: string) =>
    String(params?.[k] ?? '')
  )

const reminder = (
  id: number,
  next: number | null,
  over: Partial<PRMReminder> = {}
): PRMReminder => ({
  id,
  book: 'b',
  contact: `c${id}`,
  label: `R${id}`,
  frequency: 'yearly',
  recur_every: 1,
  year: null,
  month: 1,
  day: 1,
  next_at: next,
  last_fired_at: null,
  date_id: null,
  created_at: 1,
  updated_at: 1,
  ...over
})

const task = (id: number, due: number | null, done = false): PRMTask => ({
  id,
  book: 'b',
  contact: `c${id}`,
  title: `T${id}`,
  due_at: due,
  completed_at: done ? 1 : null,
  created_at: 1,
  updated_at: 1
})

describe('frequencyLabel', () => {
  it('says the repeat in words, with the count only when it is not one', () => {
    expect(frequencyLabel('once', 1, t, tn)).toBe('once')
    expect(frequencyLabel('weekly', 1, t, tn)).toBe('every week')
    expect(frequencyLabel('monthly', 3, t, tn)).toBe('every 3 months')
    expect(frequencyLabel('yearly', 1, t, tn)).toBe('every year')
  })
})

describe('countdownLabel', () => {
  it('reads the four cases a person says out loud', () => {
    expect(countdownLabel(-2, t, tn)).toBe('2 days late')
    expect(countdownLabel(0, t, tn)).toBe('today')
    expect(countdownLabel(1, t, tn)).toBe('tomorrow')
    expect(countdownLabel(5, t, tn)).toBe('in 5 days')
  })
})

describe('reminderBucket', () => {
  it('puts the edges in the nearer bucket', () => {
    expect(reminderBucket(-1)).toBe('overdue')
    expect(reminderBucket(0)).toBe('week')
    expect(reminderBucket(7)).toBe('week')
    expect(reminderBucket(8)).toBe('month')
    expect(reminderBucket(31)).toBe('month')
    expect(reminderBucket(32)).toBe('later')
  })
})

describe('groupReminders', () => {
  it('groups pending reminders by how soon, soonest first, and leaves fired one-offs out', () => {
    const groups = groupReminders(
      [
        reminder(1, at(40)),
        reminder(2, at(3)),
        reminder(3, null),
        reminder(4, at(-2)),
        reminder(5, at(1))
      ],
      NOW
    )
    expect(groups.map((g) => g.bucket)).toEqual(['overdue', 'week', 'later'])
    expect(groups[1].items.map((i) => i.reminder.id)).toEqual([5, 2])
    expect(groups[1].items[0].days).toBe(1)
  })
})

describe('staleContacts', () => {
  const summary: BookSummary = {
    book: 'b',
    contacts: {
      a: {
        contact: 'a',
        last_activity_at: NOW - 100 * DAY,
        next_reminder_at: null,
        open_tasks: 0,
        notes: 0,
        activities: 1
      },
      b: {
        contact: 'b',
        last_activity_at: NOW - 10 * DAY,
        next_reminder_at: null,
        open_tasks: 0,
        notes: 0,
        activities: 1
      },
      c: {
        contact: 'c',
        last_activity_at: null,
        next_reminder_at: null,
        open_tasks: 0,
        notes: 3,
        activities: 0
      },
      d: {
        contact: 'd',
        last_activity_at: NOW - 200 * DAY,
        next_reminder_at: null,
        open_tasks: 0,
        notes: 0,
        activities: 2
      }
    }
  }

  it('lists only people with an interaction older than the threshold, longest silence first', () => {
    expect(staleContacts(summary, NOW, 90)).toEqual([
      { contact: 'd', days: 200 },
      { contact: 'a', days: 100 }
    ])
  })

  it('never lists someone nobody has logged an interaction with', () => {
    expect(staleContacts(summary, NOW, 0).map((s) => s.contact)).not.toContain('c')
  })

  it('is empty without a summary', () => {
    expect(staleContacts(null, NOW, 90)).toEqual([])
  })
})

describe('attentionItems', () => {
  it('takes this week, tasks due within two days, then the silences', () => {
    const items = attentionItems(
      [reminder(1, at(3)), reminder(2, at(20)), reminder(3, at(0))],
      [task(4, at(1)), task(5, at(10)), task(6, at(-1), true), task(7, null), task(8, at(-3))],
      [{ contact: 'z', days: 120 }],
      NOW
    )
    expect(items.map((i) => i.kind + (i.kind === 'stale' ? i.contact : ''))).toEqual([
      'task',
      'reminder',
      'task',
      'reminder',
      'stalez'
    ])
    expect(items[0].kind === 'task' && items[0].task.id).toBe(8)
  })
})

describe('feedByYear', () => {
  const event = (
    id: number,
    year: number,
    month: number | null,
    day: number | null
  ): PRMLifeEvent => ({
    id,
    book: 'b',
    type: 'moved',
    date: { year, month, day },
    participants: [],
    created_at: 1,
    updated_at: 1
  })
  const entry = (id: number, year: number, month: number, day: number): PRMJournalEntry => ({
    id,
    book: 'b',
    date: { year, month, day },
    mentions: [],
    created_at: 1,
    updated_at: 1
  })

  it('reads newest year first, days newest first, a year-only event last in its year', () => {
    const feed = feedByYear(
      [event(1, 2024, null, null), event(2, 2026, 3, 1), event(3, 2024, 6, null)],
      [entry(4, 2026, 12, 7), entry(5, 2024, 2, 2)]
    )
    expect(feed.map((g) => g.year)).toEqual([2026, 2024])
    expect(feed[0].items.map((i) => i.key)).toEqual(['j4', 'e2'])
    expect(feed[1].items.map((i) => i.key)).toEqual(['e3', 'j5', 'e1'])
  })
})
