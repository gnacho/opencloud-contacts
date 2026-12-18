/**
 * Types of the personal relationship state served by the ocapps `prm` module.
 *
 * They mirror the JSON of `internal/prm/store` one to one. Timestamps are unix
 * seconds, as the module stores them; civil dates (an anniversary, a reminder)
 * are kept as year/month/day because they have no instant attached and must
 * not drift with a timezone. `year` is null when it is unknown, which is
 * common for a birthday learnt without it.
 */

export type DateKind = 'birthday' | 'anniversary' | 'deceased' | 'custom'

export type ActivityKind = 'call' | 'meeting' | 'message' | 'email' | 'letter' | 'other'

export type Frequency = 'once' | 'daily' | 'weekly' | 'monthly' | 'yearly'

export interface PRMNote {
  id: number
  book: string
  contact: string
  title: string
  body: string
  emotion?: string
  pinned: boolean
  created_at: number
  updated_at: number
}

export interface PRMDate {
  id: number
  book: string
  contact: string
  label: string
  kind: DateKind
  year: number | null
  month: number
  day: number
  created_at: number
  updated_at: number
}

export interface PRMReminder {
  id: number
  book: string
  contact: string
  label: string
  frequency: Frequency
  recur_every: number
  year: number | null
  month: number
  day: number
  /** Next occurrence, midnight UTC of that civil day. Null once a one-off fired. */
  next_at: number | null
  last_fired_at: number | null
  date_id: number | null
  created_at: number
  updated_at: number
}

export interface PRMActivity {
  id: number
  book: string
  contact: string
  kind: ActivityKind
  summary: string
  description?: string
  happened_at: number
  created_at: number
  updated_at: number
}

export interface PRMTask {
  id: number
  book: string
  contact: string
  title: string
  description?: string
  due_at: number | null
  /** Null means open. */
  completed_at: number | null
  created_at: number
  updated_at: number
}

/** One row of the merged timeline: a note, a date, an activity or a task. */
export interface TimelineEntry {
  kind: string
  id: number
  at: number
  title: string
  body?: string
  meta?: string
}

/** Keyset cursor of the timeline, opaque to the caller. */
export interface TimelineCursor {
  at: number
  kind: string
  id: number
}

export interface TimelinePage {
  entries: TimelineEntry[]
  next: TimelineCursor | null
}

export interface ContactSummary {
  contact: string
  last_activity_at: number | null
  next_reminder_at: number | null
  open_tasks: number
  notes: number
  activities: number
}

export interface BookSummary {
  book: string
  contacts: Record<string, ContactSummary>
}

export interface NoteInput {
  title?: string
  body: string
  emotion?: string
  pinned?: boolean
}

export interface DateInput {
  label: string
  kind?: DateKind
  year?: number | null
  month: number
  day: number
}

export interface ReminderInput {
  label: string
  frequency?: Frequency
  recur_every?: number
  year?: number | null
  month: number
  day: number
  date_id?: number | null
}

/**
 * Seed of the reminder form, normally an important date the user asked to be
 * reminded of. `dateId` links the reminder back to that date so deleting the
 * date takes its reminder with it.
 */
export interface ReminderPrefill {
  label: string
  year: number | null
  month: number
  day: number
  dateId: number | null
}

export interface ActivityInput {
  kind?: ActivityKind
  summary: string
  description?: string
  happened_at: number
}

export interface TaskInput {
  title: string
  description?: string
  due_at?: number | null
  completed_at?: number | null
}
