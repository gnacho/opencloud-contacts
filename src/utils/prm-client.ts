/**
 * Client of the personal relationship state API served by the ocapps `prm`
 * module.
 *
 * The module is optional: it ships disabled, and an instance that never
 * enables it answers 404 to this whole namespace. So "no backend" is a normal
 * state, not an error to shout about — it surfaces as PRMUnavailableError and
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
  PetInput,
  PetSpecies,
  PRMDebt,
  PRMGift,
  PRMPet,
  PRMActivity,
  PRMDate,
  PRMNote,
  PRMReminder,
  PRMRelationship,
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
 * The module is not reachable: disabled on this instance (404 on the whole
 * namespace), or the network failed. Callers treat it as "no PRM here".
 */
export class PRMUnavailableError extends Error {
  constructor(reason: string) {
    super(`Personal relationship state is not available: ${reason}`)
    this.name = 'PRMUnavailableError'
  }
}

/** The request reached the module and was rejected. The message is shown. */
export class PRMRequestError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'PRMRequestError'
    this.status = status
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

function safePathname(url: string): string {
  try {
    return new URL(url).pathname
  } catch {
    return ''
  }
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

export interface PRMClientOptions {
  /** Origin of the OpenCloud instance, normally window.location.origin. */
  origin: string
  /** Bearer access token; ocapps validates it against OpenCloud itself. */
  getToken: () => string | null | undefined
  fetchImpl?: typeof fetch
}

type Body = Record<string, unknown> | undefined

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

  timeline(
    book: string,
    contact: string,
    cursor?: TimelineCursor | null,
    limit?: number
  ): Promise<TimelinePage>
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
      throw new PRMUnavailableError(err instanceof Error ? err.message : String(err))
    }

    // 404 on the namespace means the module is off; 501/502/503/504 mean the
    // backend is there but not serving. Both are "no PRM right now", never a
    // dialog in the user's face.
    if (response.status === 404 || response.status >= 501) {
      throw new PRMUnavailableError(`HTTP ${response.status}`)
    }
    if (!response.ok) {
      throw new PRMRequestError(response.status, await errorMessage(response))
    }
    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  }

  /** Error text of a rejected request, falling back to the status line. */
  async function errorMessage(response: Response): Promise<string> {
    try {
      const text = await response.text()
      if (!text) return `HTTP ${response.status}`
      try {
        const parsed = JSON.parse(text) as { error?: string; message?: string }
        return parsed.error || parsed.message || text
      } catch {
        return text
      }
    } catch {
      return `HTTP ${response.status}`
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

    timeline: (book, contact, cursor = null, limit) =>
      request<TimelinePage>(
        'GET',
        'timeline',
        scopeQuery(book, contact, {
          ...cursorParams(cursor),
          limit
        })
      ),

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
