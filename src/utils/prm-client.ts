/**
 * Client of the personal relationship state API served by the ocapps `prm`
 * module.
 *
 * The module is optional: it ships disabled, and an instance that never
 * enables it answers 404 to this whole namespace. So "no backend" is a normal
 * state, not an error to shout about: it surfaces as PRMUnavailableError and
 * the UI simply hides the section, leaving the app a plain address book.
 *
 * The transport is kept out of the composable on purpose: everything here is a
 * pure function of (origin, token, fetch), so the URL building, the parameter
 * encoding and the error mapping are testable without a DOM.
 */

import type {
  ActivityInput,
  BookSummary,
  ContactSummary,
  DateInput,
  DebtBalance,
  DebtInput,
  GiftInput,
  NoteInput,
  JournalInput,
  JournalPeriod,
  JournalQuery,
  LifeEventInput,
  LifeEventParticipant,
  LifeEventType,
  PetInput,
  PetSpecies,
  PRMJournalEntry,
  PRMLifeEvent,
  PRMDebt,
  PRMGift,
  PRMPet,
  PRMActivity,
  PRMDate,
  PRMNote,
  PRMReminder,
  PRMRelationship,
  PRMSettings,
  PRMTask,
  RelationshipGraph,
  RelationshipInput,
  RelationshipType,
  ReminderInput,
  TaskInput,
  TimelineCursor,
  TimelinePage
} from '../types/prm'

/** Public namespace of the module, as registered in internal/prm/api. */
export const PRM_BASE = '/index.php/apps/prm/api/v1/'

/**
 * Which of the three situations the error came from (#135, #230).
 *
 * `module` is an answer about the module itself: the namespace returned 404,
 * so it is not installed here. `serving` is an answer about one request: the
 * module exists and did not serve it (501-504; RFC 9110 §15.6.4 defines 503 as
 * a temporary condition, with the server expected back). `network` is the
 * absence of an answer: the request never arrived.
 *
 * Only `module` says the feature is not on this instance. The other two used
 * to be flattened into it, which is how a 503 came to tell the user their
 * instance has no journal while clearing what they were writing (#230).
 */
export type PRMUnavailableReason = 'module' | 'serving' | 'network'

/**
 * The module is not reachable: disabled on this instance (404 on the whole
 * namespace), or the network failed. Callers treat it as "no PRM here".
 *
 * That default is right for every screen, because a panel that cannot reach
 * the module should hide itself either way. It is wrong for a caller that has
 * already changed something and is reporting whether the rest followed: there,
 * "the module is not installed" means there was nothing to carry, and "the
 * request never left" means something may have been left behind. `reason` is
 * for that caller alone; the field defaults to `module`, so the ones that
 * never ask keep behaving as before (#135).
 */
export class PRMUnavailableError extends Error {
  readonly reason: PRMUnavailableReason

  constructor(detail: string, reason: PRMUnavailableReason = 'module') {
    super(`Personal relationship state is not available: ${detail}`)
    this.name = 'PRMUnavailableError'
    this.reason = reason
  }
}

/**
 * The request reached the module and was rejected.
 *
 * Carries the facts and nothing a user should read: the status, and the
 * backend's own explanation when it sent one. The wording is decided at
 * display time by `prmMessage`, in the language the app is running in.
 *
 * `detail` is undefined when the response had no body, which used to be
 * flattened into the literal string `HTTP 400` and shown as if the server had
 * said it.
 */
export class PRMRequestError extends Error {
  readonly status: number
  readonly detail?: string

  constructor(status: number, detail?: string) {
    // An English developer sentence on purpose: this is what lands in the
    // console and in a bug report. Nothing renders it.
    super(`PRM request failed: ${status}${detail ? ` - ${detail}` : ''}`)
    this.name = 'PRMRequestError'
    this.status = status
    this.detail = detail
  }
}

/**
 * Address book a contact belongs to, derived from its CardDAV href: the href
 * minus the vCard file name. The module only uses it as an opaque grouping
 * key, so the path is kept as-is (origin stripped) instead of being parsed.
 *
 * Returns '' when the href has no collection part, which the caller must treat
 * as "no PRM state for this contact": a contact that was never stored on the
 * server has nothing to attach state to.
 */
export function bookFromHref(href: string | undefined): string {
  if (!href) return ''
  const path = href.startsWith('http') ? safePathname(href) : href
  if (!path) return ''
  const cut = path.lastIndexOf('/')
  if (cut <= 0) return ''
  return path.slice(0, cut + 1)
}

/**
 * The scope key of an address book from the book's own URL, the counterpart of
 * bookFromHref for a collection rather than a contact.
 *
 * Both have to agree exactly or a lookup by book silently misses: a server is
 * free to serve a collection href without a trailing slash, while every
 * contact inside it yields a key that ends in one.
 */
export function collectionPathOf(url: string | undefined): string {
  if (!url) return ''
  const path = url.startsWith('http') ? safePathname(url) : url
  if (!path || path === '/') return ''
  return path.endsWith('/') ? path : `${path}/`
}

function safePathname(url: string): string {
  try {
    return new URL(url).pathname
  } catch {
    return ''
  }
}

/**
 * What the module keys state by: the address book and the contact in it.
 *
 * Spelled out as a type because the move endpoint takes two of them, and a
 * function of four strings is a function whose arguments can be swapped
 * silently.
 */
export interface PRMScope {
  book: string
  contact: string
}

/** Query string with the book/contact scope plus the extra parameters. */
export function scopeQuery(
  book: string,
  contact?: string,
  extra: Record<string, string | number | undefined> = {}
): string {
  const params = new URLSearchParams()
  params.set('book', book)
  if (contact) params.set('contact', contact)
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined || value === '') continue
    params.set(key, String(value))
  }
  return params.toString()
}

/**
 * Keyset cursor as the three query parameters the module expects. A cursor is
 * taken whole or not at all: a half cursor would silently restart the page.
 */
export function cursorParams(cursor: TimelineCursor | null): Record<string, string | number> {
  if (!cursor) return {}
  return { cursor_at: cursor.at, cursor_kind: cursor.kind, cursor_id: cursor.id }
}

/**
 * What ntfy accepts as a topic, which is also what makes it safe in a URL path.
 * Kept in step with the backend on purpose: validating here turns a 400 round
 * trip into an inline message, it does not replace the server's check.
 */
const NTFY_TOPIC_RE = /^[A-Za-z0-9_-]{1,64}$/

/**
 * True when `topic` is something ntfy will accept. An empty string is valid and
 * means delivery is off, because that is how the backend clears the row.
 */
export function isValidNtfyTopic(topic: string): boolean {
  return topic === '' || NTFY_TOPIC_RE.test(topic)
}

/**
 * A topic nobody is going to guess.
 *
 * Offered because an ntfy topic is the whole of its own access control: anyone
 * who knows it can read the reminders published to it and publish to it in turn.
 * A user left to invent one types "birthdays", which on a public server is
 * shared with every other person who had the same idea.
 */
export function suggestNtfyTopic(
  randomBytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))
): string {
  // No vowels to avoid accidentally spelling something, and no look-alikes
  // (0/o, 1/l) because this is a string people copy into a phone by hand.
  const alphabet = 'bcdfghjkmnpqrstvwxyz23456789'
  let out = 'prm-'
  for (const byte of randomBytes(16)) out += alphabet[byte % alphabet.length]
  return out
}

export interface PRMClientOptions {
  /** Origin of the OpenCloud instance, normally window.location.origin. */
  origin: string
  /** Bearer access token; ocapps validates it against OpenCloud itself. */
  getToken: () => string | null | undefined
  fetchImpl?: typeof fetch
}

/**
 * Request payload. `object` rather than `Record<string, unknown>`: an input
 * type with a nested array, like an event's participants, does not satisfy a
 * string index signature, and widening at the call site with a double cast
 * would hide a real mistake just as well as it hides this one.
 */
type Body = object | undefined

export interface PRMClient {
  listNotes(book: string, contact: string): Promise<PRMNote[]>
  createNote(book: string, contact: string, input: NoteInput): Promise<PRMNote>
  updateNote(id: number, input: NoteInput): Promise<PRMNote>
  deleteNote(id: number): Promise<void>

  listDates(book: string, contact: string): Promise<PRMDate[]>
  createDate(book: string, contact: string, input: DateInput): Promise<PRMDate>
  updateDate(id: number, input: DateInput): Promise<PRMDate>
  deleteDate(id: number): Promise<void>

  listReminders(book: string, contact: string): Promise<PRMReminder[]>
  createReminder(book: string, contact: string, input: ReminderInput): Promise<PRMReminder>
  updateReminder(id: number, input: ReminderInput): Promise<PRMReminder>
  deleteReminder(id: number): Promise<void>
  dismissReminder(id: number): Promise<PRMReminder>
  upcomingReminders(
    book: string,
    opts?: { from?: number; until?: number; limit?: number }
  ): Promise<PRMReminder[]>

  listActivities(book: string, contact: string): Promise<PRMActivity[]>
  createActivity(book: string, contact: string, input: ActivityInput): Promise<PRMActivity>
  updateActivity(id: number, input: ActivityInput): Promise<PRMActivity>
  deleteActivity(id: number): Promise<void>

  listTasks(book: string, contact: string): Promise<PRMTask[]>
  createTask(book: string, contact: string, input: TaskInput): Promise<PRMTask>
  updateTask(id: number, input: TaskInput): Promise<PRMTask>
  deleteTask(id: number): Promise<void>
  openTasks(book: string, limit?: number): Promise<PRMTask[]>

  listRelationships(book: string, contact: string): Promise<PRMRelationship[]>
  createRelationship(
    book: string,
    contact: string,
    input: RelationshipInput
  ): Promise<PRMRelationship>
  updateRelationship(id: number, input: RelationshipInput): Promise<PRMRelationship>
  deleteRelationship(id: number): Promise<void>
  /** The catalogue of types, which the picker is built from. */
  relationshipTypes(): Promise<RelationshipType[]>
  relationshipGraph(book: string, contact: string, depth?: number): Promise<RelationshipGraph>

  listGifts(book: string, contact: string): Promise<PRMGift[]>
  createGift(book: string, contact: string, input: GiftInput): Promise<PRMGift>
  updateGift(id: number, input: GiftInput): Promise<PRMGift>
  deleteGift(id: number): Promise<void>

  listDebts(book: string, contact: string): Promise<PRMDebt[]>
  createDebt(book: string, contact: string, input: DebtInput): Promise<PRMDebt>
  updateDebt(id: number, input: DebtInput): Promise<PRMDebt>
  deleteDebt(id: number): Promise<void>
  /** One entry per currency. There is no grand total, by design. */
  debtBalances(book: string, contact: string): Promise<DebtBalance[]>

  listPets(book: string, contact: string): Promise<PRMPet[]>
  createPet(book: string, contact: string, input: PetInput): Promise<PRMPet>
  updatePet(id: number, input: PetInput): Promise<PRMPet>
  deletePet(id: number): Promise<void>
  /** The species catalogue, which the picker is built from. */
  petSpecies(): Promise<PetSpecies[]>

  /**
   * Life events of an address book, or of one contact in it. `contact` is a
   * filter and not part of the scope: asking without naming anybody is the
   * whole vault's history, which is a question the other collections cannot be
   * asked.
   */
  listLifeEvents(book: string, contact?: string): Promise<PRMLifeEvent[]>
  createLifeEvent(book: string, input: LifeEventInput): Promise<PRMLifeEvent>
  updateLifeEvent(id: number, input: LifeEventInput): Promise<PRMLifeEvent>
  /**
   * Delete an event and learn who lost it. Unlike every other delete here this
   * one answers with a body, because the row was shared: the caller is told
   * which participants it was removed from so it can warn first and refresh
   * after.
   */
  deleteLifeEvent(id: number): Promise<LifeEventParticipant[]>
  /** The event catalogue, which the picker's sections are built from. */
  lifeEventTypes(): Promise<LifeEventType[]>

  listJournal(book: string, query?: JournalQuery): Promise<PRMJournalEntry[]>
  journalPeriods(book: string): Promise<JournalPeriod[]>
  createJournalEntry(book: string, input: JournalInput): Promise<PRMJournalEntry>
  updateJournalEntry(id: number, input: JournalInput): Promise<PRMJournalEntry>
  deleteJournalEntry(id: number): Promise<void>

  timeline(
    book: string,
    contact: string,
    cursor?: TimelineCursor | null,
    limit?: number
  ): Promise<TimelinePage>
  /** Per-user settings. Answers with an empty topic rather than 404 when unset. */
  settings(): Promise<PRMSettings>
  /** Stores the settings and answers with what was stored. */
  saveSettings(input: PRMSettings): Promise<PRMSettings>

  /**
   * Repoint every row of a contact's state at another book or uid, and answer
   * with how many rows moved.
   *
   * The scope of this module is (book, contact), derived from the CardDAV
   * href, so a contact that changes address book changes scope: without this
   * its notes, dates and debts stay behind, attached to a contact that is no
   * longer there. The backend has had the endpoint since the module was
   * written and nothing was calling it.
   *
   * Relationships between two contacts of the same book travel; a relationship
   * to a contact in the book being left does not, because a book is a closed
   * world and dragging the pair along would create an edge between two of
   * them. The backend decides that, not the caller.
   */
  moveContact(from: PRMScope, to: PRMScope): Promise<number>

  summary(book: string): Promise<BookSummary>
  contactSummary(book: string, contact: string): Promise<ContactSummary | null>
  contacts(book: string): Promise<string[]>
}

export function createPRMClient(options: PRMClientOptions): PRMClient {
  // Resolved per call, not captured: a host that installs its own fetch after
  // the client was built would otherwise be bypassed for the rest of the session.
  const doFetch: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  const base = `${options.origin.replace(/\/$/, '')}${PRM_BASE}`

  async function request<T>(method: string, path: string, query: string, body?: Body): Promise<T> {
    const token = options.getToken()
    if (!token) throw new PRMUnavailableError('no access token')

    const url = query ? `${base}${path}?${query}` : `${base}${path}`
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
    if (body !== undefined) headers['Content-Type'] = 'application/json'

    let response: Response
    try {
      response = await doFetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    } catch (err) {
      // fetch only rejects when the request did not complete: offline, DNS,
      // TLS, a refused connection or an aborted one. Nothing was heard from the
      // server, so this cannot be read as "the module is not installed" (#135).
      throw new PRMUnavailableError(err instanceof Error ? err.message : String(err), 'network')
    }

    // 404 on the namespace means the module is off; 501/502/503/504 mean the
    // backend is there but not serving. Both are "no PRM right now", never a
    // dialog in the user's face.
    if (response.status === 404 || response.status >= 501) {
      // Which of the two it was travels with the error: 404 is the module not
      // being installed, a 5xx is the module not serving this request, and
      // only the first is something to tell the user about their instance.
      throw new PRMUnavailableError(
        `HTTP ${response.status}`,
        response.status === 404 ? 'module' : 'serving'
      )
    }
    if (!response.ok) {
      throw new PRMRequestError(response.status, await errorDetail(response))
    }
    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  }

  /**
   * What the backend said about a rejection, if anything.
   *
   * Undefined rather than a synthesised `HTTP 400`: the caller already has the
   * status, and inventing a sentence here is what made "HTTP 400" reach the
   * screen as though the server had written it.
   */
  async function errorDetail(response: Response): Promise<string | undefined> {
    try {
      const text = await response.text()
      if (!text) return undefined
      try {
        const parsed = JSON.parse(text) as { error?: string; message?: string }
        return parsed.error || parsed.message || text
      } catch {
        return text
      }
    } catch {
      return undefined
    }
  }

  /** The five CRUD routes every collection shares. */
  function collection<T, I>(name: string) {
    return {
      list: (book: string, contact: string) => request<T[]>('GET', name, scopeQuery(book, contact)),
      create: (book: string, contact: string, input: I) =>
        request<T>('POST', name, scopeQuery(book, contact), input as Body),
      update: (id: number, input: I) => request<T>('PUT', `${name}/${id}`, '', input as Body),
      remove: (id: number) => request<void>('DELETE', `${name}/${id}`, '')
    }
  }

  const notes = collection<PRMNote, NoteInput>('notes')
  const dates = collection<PRMDate, DateInput>('dates')
  const reminders = collection<PRMReminder, ReminderInput>('reminders')
  const activities = collection<PRMActivity, ActivityInput>('activities')
  const tasks = collection<PRMTask, TaskInput>('tasks')
  const relationships = collection<PRMRelationship, RelationshipInput>('relationships')
  const gifts = collection<PRMGift, GiftInput>('gifts')
  const debts = collection<PRMDebt, DebtInput>('debts')
  const pets = collection<PRMPet, PetInput>('pets')

  return {
    listNotes: notes.list,
    createNote: notes.create,
    updateNote: notes.update,
    deleteNote: notes.remove,

    listDates: dates.list,
    createDate: dates.create,
    updateDate: dates.update,
    deleteDate: dates.remove,

    listReminders: reminders.list,
    createReminder: reminders.create,
    updateReminder: reminders.update,
    deleteReminder: reminders.remove,
    dismissReminder: (id: number) => request<PRMReminder>('POST', `reminders/${id}/dismiss`, ''),
    upcomingReminders: (book, opts = {}) =>
      request<PRMReminder[]>(
        'GET',
        'reminders/upcoming',
        scopeQuery(book, undefined, {
          from: opts.from,
          until: opts.until,
          limit: opts.limit
        })
      ),

    listActivities: activities.list,
    createActivity: activities.create,
    updateActivity: activities.update,
    deleteActivity: activities.remove,

    listTasks: tasks.list,
    createTask: tasks.create,
    updateTask: tasks.update,
    deleteTask: tasks.remove,
    openTasks: (book, limit) =>
      request<PRMTask[]>('GET', 'tasks/open', scopeQuery(book, undefined, { limit })),

    listRelationships: relationships.list,
    createRelationship: relationships.create,
    updateRelationship: relationships.update,
    deleteRelationship: relationships.remove,
    relationshipTypes: () => request<RelationshipType[]>('GET', 'relationship-types', ''),
    // depth is left out when absent rather than sent as 0: the backend's own
    // default is the single source of what "a family tree" means by default.
    relationshipGraph: (book, contact, depth) =>
      request<RelationshipGraph>(
        'GET',
        'relationships/graph',
        scopeQuery(book, contact, { depth })
      ),

    listGifts: gifts.list,
    createGift: gifts.create,
    updateGift: gifts.update,
    deleteGift: gifts.remove,

    listDebts: debts.list,
    createDebt: debts.create,
    updateDebt: debts.update,
    deleteDebt: debts.remove,
    debtBalances: (book, contact) =>
      request<DebtBalance[]>('GET', 'debts/balances', scopeQuery(book, contact)),

    listPets: pets.list,
    createPet: pets.create,
    updatePet: pets.update,
    deletePet: pets.remove,
    petSpecies: () => request<PetSpecies[]>('GET', 'pet-species', ''),

    // The narrative collections do not go through `collection()`: they are
    // scoped to the book, so `contact` is an optional filter rather than a
    // required part of the scope, and the create call takes no contact at all.
    listLifeEvents: (book, contact) =>
      request<PRMLifeEvent[]>('GET', 'life-events', scopeQuery(book, contact)),
    createLifeEvent: (book, input) =>
      request<PRMLifeEvent>('POST', 'life-events', scopeQuery(book), input as Body),
    updateLifeEvent: (id, input) =>
      request<PRMLifeEvent>('PUT', `life-events/${id}`, '', input as Body),
    deleteLifeEvent: async (id) => {
      const out = await request<{ participants?: LifeEventParticipant[] }>(
        'DELETE',
        `life-events/${id}`,
        ''
      )
      return out?.participants ?? []
    },
    lifeEventTypes: () => request<LifeEventType[]>('GET', 'life-event-types', ''),

    listJournal: (book, query = {}) =>
      request<PRMJournalEntry[]>(
        'GET',
        'journal',
        scopeQuery(book, query.contact, {
          year: query.year,
          month: query.month,
          q: query.q,
          limit: query.limit,
          offset: query.offset
        })
      ),
    journalPeriods: (book) => request<JournalPeriod[]>('GET', 'journal/periods', scopeQuery(book)),
    createJournalEntry: (book, input) =>
      request<PRMJournalEntry>('POST', 'journal', scopeQuery(book), input as Body),
    updateJournalEntry: (id, input) =>
      request<PRMJournalEntry>('PUT', `journal/${id}`, '', input as Body),
    deleteJournalEntry: (id) => request<void>('DELETE', `journal/${id}`, ''),

    timeline: (book, contact, cursor = null, limit) =>
      request<TimelinePage>(
        'GET',
        'timeline',
        scopeQuery(book, contact, {
          ...cursorParams(cursor),
          limit
        })
      ),

    settings: () => request<PRMSettings>('GET', 'settings', ''),

    saveSettings: (input) => request<PRMSettings>('PUT', 'settings', '', input as Body),

    moveContact: async (from, to) => {
      const out = await request<{ moved: number }>('POST', 'contacts/move', '', {
        from_book: from.book,
        from_contact: from.contact,
        to_book: to.book,
        to_contact: to.contact
      } as Body)
      return out.moved ?? 0
    },

    summary: (book) => request<BookSummary>('GET', 'summary', scopeQuery(book)),

    contactSummary: async (book, contact) => {
      const out = await request<BookSummary>('GET', 'summary', scopeQuery(book))
      return out.contacts?.[contact] ?? null
    },

    contacts: async (book) => {
      const out = await request<{ contacts: string[] }>('GET', 'contacts', scopeQuery(book))
      return out.contacts ?? []
    }
  }
}
