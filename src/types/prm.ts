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

  /**
   * Everybody who was there, `contact` included: the server puts the contact
   * the interaction is filed under on the list itself, so this never has to be
   * added back when rendering, and must not be counted twice.
   *
   * Optional because a server older than ocapps v0.1.30 answers without it
   * (gnacho/ocapps#144). Absent is not the same as empty: absent means the
   * server does not keep guest lists, empty would mean it keeps them and this
   * interaction has nobody on it, which cannot happen.
   */
  participants?: string[]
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
  /** Counted at both ends, so it is the number of rows that name this contact. */
  relationships?: number
  /** Pending ideas only, not every gift ever given. */
  gift_ideas?: number
  /** Outstanding debts counted, never totalled: no number can total two currencies. */
  open_debts?: number
  pets?: number
  /** Events this contact was at. A shared event counts for each participant. */
  life_events?: number
  /** Journal entries that mention this contact; most entries mention nobody. */
  journal_entries?: number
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

  /**
   * The other people who were there, as vCard UIDs of this address book. The
   * contact the interaction is filed under does not need to be here: the
   * server adds it.
   *
   * On edit this REPLACES the list rather than adding to it, which is how a
   * name put there by mistake comes off. It cannot take off the contact the
   * interaction belongs to - removing somebody from their own interaction is
   * deleting it, and the server keeps them whatever this sends.
   *
   * Only UIDs, unlike life events, which also take a free-text name: the
   * server's table stores contacts, so a name typed here would have nowhere to
   * go.
   */
  participants?: string[]
}

export interface TaskInput {
  title: string
  description?: string
  due_at?: number | null
  /**
   * Done or not, as a boolean, which is the one field in this API whose input
   * is not named like the output (#233): a task comes back with `completed_at`
   * and is written with `completed`. The server owns the clock, and keeps the
   * original date when a task that was already done is saved again.
   *
   * Sending `completed_at` instead was answered `200` and discarded, because
   * the backend ignores fields it does not know: ticking a task off did
   * nothing at all.
   */
  completed?: boolean
}

/**
 * A relationship between the contact being viewed and somebody else.
 *
 * The backend stores one row and returns it from whichever end asked: when the
 * row was recorded the other way round, `type` already comes inverted and
 * `reverse` is true. The client never inverts anything itself, which is the
 * whole point of fetching the catalogue instead of carrying a copy of it.
 *
 * `other` is a vCard UID; `other_name` is free text for the relative who is not
 * in the address book. Exactly one of the two is set.
 */
export interface PRMRelationship {
  id: number
  book: string
  contact: string
  other?: string
  other_name?: string
  type: string
  group: string
  note?: string
  reverse: boolean
  created_at: number
  updated_at: number
}

export interface RelationshipInput {
  other?: string
  other_name?: string
  type: string
  note?: string
  /**
   * UID the client is displaying the row from. The backend uses it to work out
   * the stored direction, so an edit made from the inverted side does not flip
   * the relationship.
   */
  perspective?: string
}

/**
 * An entry of the relationship catalogue. A type whose `inverse` is its own
 * `slug` is symmetric ("sibling" reads the same from both ends); there is no
 * flag for it so that the rule lives in one place.
 */
export interface RelationshipType {
  slug: string
  inverse: string
  group: string
}

export interface GraphNode {
  /** vCard UID, or a synthetic `rel:<id>` for an end with no vCard. */
  contact: string
  name?: string
  depth: number
}

export interface GraphEdge {
  from: string
  to: string
  type: string
  id: number
}

export interface RelationshipGraph {
  root: string
  depth: number
  nodes: GraphNode[]
  edges: GraphEdge[]
  /** The walk hit the node cap: the family shown is partial. */
  truncated: boolean
}

/**
 * A gift's direction lives in its status, not in a field of its own: there is
 * no idea for a gift somebody else will give you, so a separate direction
 * would have a combination that cannot exist. `idea` and `given` are for the
 * contact, `received` came from them.
 */
export type GiftStatus = 'idea' | 'given' | 'received'

export interface PRMGift {
  id: number
  book: string
  contact: string
  name: string
  occasion?: string
  status: GiftStatus
  /**
   * Integer minor units (cents), or null when the price is unknown, which is
   * the normal case for a gift received. Never a float: money in a float is
   * how a total of 15.00 renders as 14.999999999999998.
   */
  amount: number | null
  /** ISO 4217 code, empty exactly when amount is null. */
  currency?: string
  note?: string
  created_at: number
  updated_at: number
}

export interface GiftInput {
  name: string
  occasion?: string
  status?: GiftStatus
  amount?: number | null
  currency?: string
  note?: string
}

/** Who owes whom. Unlike a gift's, this does not change when it is settled. */
export type DebtDirection = 'they_owe' | 'i_owe'

export type DebtStatus = 'outstanding' | 'settled'

export interface PRMDebt {
  id: number
  book: string
  contact: string
  direction: DebtDirection
  /** Integer minor units, always present and positive. */
  amount: number
  currency: string
  reason?: string
  status: DebtStatus
  settled_at: number | null
  created_at: number
  updated_at: number
}

export interface DebtInput {
  direction: DebtDirection
  amount: number
  currency: string
  reason?: string
  status?: DebtStatus
}

/**
 * Outstanding total of one currency. The two directions are kept apart as well
 * as their difference, because a net of zero means either a settled account or
 * two open debts that cancel out, and those are not the same thing.
 */
export interface DebtBalance {
  currency: string
  they_owe: number
  i_owe: number
  net: number
}

/**
 * A calendar date with an optional year, which is what a birthday is: parts,
 * not an instant. Rendering it through `new Date()` on a composed string is
 * how a birthday ends up a day early west of UTC.
 */
export interface CivilDate {
  year: number | null
  month: number
  day: number
}

export interface PRMPet {
  id: number
  book: string
  contact: string
  name: string
  /** Slug from the served catalogue; an unknown one is shown as itself. */
  species: string
  /** Free text, which is what keeps the catalogue short. */
  breed?: string
  born: CivilDate | null
  died: CivilDate | null
  note?: string
  created_at: number
  updated_at: number
}

export interface PetInput {
  name: string
  species: string
  breed?: string
  born?: CivilDate | null
  died?: CivilDate | null
  note?: string
}

/** One entry of the pet species catalogue, served so there is only one copy. */
export interface PetSpecies {
  slug: string
}

/**
 * Date of a life event: the year is known, the month and the day may not be.
 *
 * The inverse of CivilDate, and the inversion is the point. A birthday with no
 * year is normal and a birthday with no day is useless; a life event is the
 * other way round, because its list groups by year and "they moved in 2011" is
 * worth keeping when the month is gone.
 */
export interface EventDate {
  year: number
  month: number | null
  day: number | null
}

/** A complete calendar day: the date of a journal entry. */
export interface DayDate {
  year: number
  month: number
  day: number
}

/**
 * Somebody who was at an event. `contact` is a vCard UID, or empty with a
 * `name` for somebody who has no contact sheet, the same compromise the far
 * end of a relationship makes.
 */
export interface LifeEventParticipant {
  contact?: string
  name?: string
  role?: string
}

/**
 * Something that happened, shared by everybody it happened to.
 *
 * It is the first thing in this app that is not owned by one contact. Two
 * people who were at the same wedding read the same row with the same id, so
 * an edit from either page edits the wedding and a delete from either page
 * deletes it for both. Any screen that offers those two actions has to say so
 * before doing it.
 */
export interface PRMLifeEvent {
  id: number
  book: string
  /** Slug from the served catalogue; an unknown one is shown as itself. */
  type: string
  title?: string
  description?: string
  place?: string
  date: EventDate
  participants: LifeEventParticipant[]
  created_at: number
  updated_at: number
}

export interface ParticipantInput {
  contact?: string
  name?: string
  role?: string
}

export interface LifeEventInput {
  type: string
  title?: string
  description?: string
  place?: string
  date: EventDate
  /**
   * The full list, not a delta: "who was there" is one fact, and the backend
   * replaces the rows rather than merging them.
   */
  participants: ParticipantInput[]
}

/**
 * One entry of the life event catalogue. `group` is what lets the picker offer
 * sections instead of a flat menu, and the served order is the order to render:
 * the labels are translated, and alphabetical order of translations is a
 * different order in every language.
 */
export interface LifeEventType {
  slug: string
  group: string
}

/** The moods a journal entry can carry. Empty means none was given. */
export type Mood = 'great' | 'good' | 'ok' | 'down' | 'awful'

/**
 * A dated entry about a day, not about a person. It mentions the contacts it
 * is about, which is how it reaches their timelines, and most entries mention
 * nobody at all.
 */
export interface PRMJournalEntry {
  id: number
  book: string
  date: DayDate
  title?: string
  body?: string
  /** One of the five, or absent: an entry written without one is not "ok". */
  mood?: Mood | ''
  /** vCard UIDs only: a mention exists to reach a timeline. */
  mentions: string[]
  created_at: number
  updated_at: number
}

export interface JournalInput {
  date: DayDate
  title?: string
  body?: string
  mood?: Mood | ''
  mentions?: string[]
}

/**
 * One year of the journal and how many entries it holds. It is what the view
 * lists down its side, and it is why a listing reports no total.
 */
export interface JournalPeriod {
  year: number
  entries: number
}

/** Filters a journal listing. Every field is optional. */
export interface JournalQuery {
  contact?: string
  year?: number
  /** Ignored without a year: "every March" is not a period this view offers. */
  month?: number
  q?: string
  limit?: number
  offset?: number
}

/**
 * Per-user prm settings. Not per address book and not per contact: delivery is
 * addressed to one place for the person using the app.
 */
export interface PRMSettings {
  /**
   * ntfy topic reminders are delivered to. Empty means delivery is off, which
   * is both the default and how it is turned back off.
   *
   * Treat it as a secret, not as a name: on ntfy, knowing a topic is all it
   * takes to subscribe to it *and* to publish to it.
   */
  ntfy_topic: string

  /**
   * Language the server words a delivered reminder in: `es`, `en`, or `auto`
   * for "the user never chose", which the server resolves to English
   * (gnacho/ocapps#138).
   *
   * It lives here, next to the topic, because delivery runs on a timer: there
   * is no request behind it and therefore no `Accept-Language` to negotiate
   * from, so the only possible source is something stored. This write is the
   * one moment where the language the user reads the app in is known.
   *
   * Optional in the type so a response from a backend older than #138, which
   * omits the field, is still a valid PRMSettings rather than a decode error.
   */
  language?: string
}
