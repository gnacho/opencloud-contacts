// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import PRMDates from './PRMDates.vue'
import PRMReminders from './PRMReminders.vue'
import PRMTasks from './PRMTasks.vue'
import type { PRMDate, PRMReminder, PRMTask } from '../types/prm'

/**
 * Issue #93: counted labels that printed one grammatical form for every count.
 *
 * These three panels had no spec at all, which is why "1 years old" and
 * "1 days late" survived in them. Each case is asserted at one and at more than
 * one, in both languages, because a plural that is only checked in English
 * proves the call takes a count and not that the Spanish has two forms.
 *
 * The clock is pinned: every label here is relative to today.
 */

const NOW = new Date('2026-06-20T12:00:00Z')
const base = { id: 1, book: 'b1', contact: 'uid-1', created_at: 0, updated_at: 0 }

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

/** Seconds since the epoch of midnight UTC, `days` from today. */
function dayOffset(days: number): number {
  return Math.floor(Date.UTC(2026, 5, 20 + days) / 1000)
}

// ---------------------------------------------------------------------------
// PRMDates: the age beside a tracked date
// ---------------------------------------------------------------------------

function date(over: Partial<PRMDate> = {}): PRMDate {
  return {
    ...base,
    label: 'Birthday',
    kind: 'birthday',
    year: 2025,
    month: 6,
    day: 20,
    ...over
  } as PRMDate
}

describe('PRMDates - the age of a date', () => {
  const ageOf = (over: Partial<PRMDate>, language: 'en' | 'es' = 'en') =>
    mountWithGettext(PRMDates, { dates: [date(over)] }, { language })
      .find('.prm-date-when')
      .text()
      .replace(/\s+/g, ' ')

  it('says one year old, not "1 years old"', () => {
    expect(ageOf({ year: 2025 })).toContain('1 year old')
    expect(ageOf({ year: 2025 }, 'es')).toContain('1 año')
  })

  it('still says years for more than one', () => {
    expect(ageOf({ year: 2019 })).toContain('7 years old')
    expect(ageOf({ year: 2019 }, 'es')).toContain('7 años')
  })

  it('counts a non-birthday the same way, without "old"', () => {
    expect(ageOf({ kind: 'anniversary', year: 2025 })).toContain('1 year')
    expect(ageOf({ kind: 'anniversary', year: 2025 })).not.toContain('1 year old')
    expect(ageOf({ kind: 'anniversary', year: 2024 })).toContain('2 years')
  })
})

// ---------------------------------------------------------------------------
// PRMReminders: how often, and how late
// ---------------------------------------------------------------------------

function reminder(over: Partial<PRMReminder> = {}): PRMReminder {
  return {
    ...base,
    label: 'Send flowers',
    frequency: 'daily',
    recur_every: 1,
    year: null,
    month: 6,
    day: 20,
    next_at: dayOffset(5),
    last_fired_at: null,
    date_id: null,
    ...over
  } as PRMReminder
}

describe('PRMReminders - how often it repeats', () => {
  const scheduleOf = (over: Partial<PRMReminder>, language: 'en' | 'es' = 'en') =>
    mountWithGettext(PRMReminders, { reminders: [reminder(over)] }, { language })
      .find('.prm-reminder-when')
      .text()
      .replace(/\s+/g, ' ')

  // These four used to be an explicit `recur_every === 1 ?` guard. The point of
  // the test is that the singular survived moving the decision into gettext.
  it.each([
    ['daily', 'every day', 'cada día', 'every 3 days', 'cada 3 días'],
    ['weekly', 'every week', 'cada semana', 'every 3 weeks', 'cada 3 semanas'],
    ['monthly', 'every month', 'cada mes', 'every 3 months', 'cada 3 meses'],
    ['yearly', 'every year', 'cada año', 'every 3 years', 'cada 3 años']
  ])('%s: one interval reads as one', (frequency, one, oneEs, many, manyEs) => {
    const f = frequency as PRMReminder['frequency']

    expect(scheduleOf({ frequency: f, recur_every: 1 })).toContain(one)
    expect(scheduleOf({ frequency: f, recur_every: 1 }, 'es')).toContain(oneEs)
    expect(scheduleOf({ frequency: f, recur_every: 3 })).toContain(many)
    expect(scheduleOf({ frequency: f, recur_every: 3 }, 'es')).toContain(manyEs)
  })

  it('says one day late, not "1 days late"', () => {
    expect(scheduleOf({ next_at: dayOffset(-1) })).toContain('1 day late')
    expect(scheduleOf({ next_at: dayOffset(-1) }, 'es')).toContain('1 día de retraso')
  })

  it('still says days for more than one', () => {
    expect(scheduleOf({ next_at: dayOffset(-4) })).toContain('4 days late')
    expect(scheduleOf({ next_at: dayOffset(-4) }, 'es')).toContain('4 días de retraso')
  })

  it('leaves today and tomorrow alone, which is why "in %{n} days" stays plural-only', () => {
    expect(scheduleOf({ next_at: dayOffset(0) })).toContain('today')
    expect(scheduleOf({ next_at: dayOffset(1) })).toContain('tomorrow')
    // So the plural-only string is never reached with a one, and giving it a
    // singular form would add a branch nobody can see.
    expect(scheduleOf({ next_at: dayOffset(2) })).toContain('in 2 days')
  })
})

// ---------------------------------------------------------------------------
// PRMTasks: how overdue
// ---------------------------------------------------------------------------

function task(over: Partial<PRMTask> = {}): PRMTask {
  return {
    ...base,
    title: 'Call the vet',
    due_at: dayOffset(-1),
    completed_at: null,
    ...over
  } as PRMTask
}

describe('PRMTasks - how overdue a task is', () => {
  const dueOf = (over: Partial<PRMTask>, language: 'en' | 'es' = 'en') =>
    mountWithGettext(PRMTasks, { tasks: [task(over)] }, { language })
      .find('.prm-task-due')
      .text()
      .replace(/\s+/g, ' ')
      .trim()

  it('says one day overdue, not "1 days overdue"', () => {
    expect(dueOf({ due_at: dayOffset(-1) })).toBe('1 day overdue')
    expect(dueOf({ due_at: dayOffset(-1) }, 'es')).toBe('1 día de retraso')
  })

  it('still says days for more than one', () => {
    expect(dueOf({ due_at: dayOffset(-5) })).toBe('5 days overdue')
    expect(dueOf({ due_at: dayOffset(-5) }, 'es')).toBe('5 días de retraso')
  })

  it('says today and tomorrow rather than counting them', () => {
    expect(dueOf({ due_at: dayOffset(0) })).toBe('today')
    expect(dueOf({ due_at: dayOffset(1) })).toBe('tomorrow')
  })
})
