import { ref, readonly } from 'vue'
import { reportCRMAvailability } from './useCRM'
import { useAuthStore } from '@opencloud-eu/web-pkg'
import {
  createPRMClient,
  PRMUnavailableError,
  bookFromHref,
  type PRMClient,
  type PRMScope
} from '../utils/prm-client'
import { StaleAfterWriteError } from '../utils/prm-error'
import type {
  ActivityInput,
  DebtBalance,
  DebtInput,
  GiftInput,
  LifeEventInput,
  LifeEventParticipant,
  LifeEventType,
  PetInput,
  PetSpecies,
  PRMLifeEvent,
  PRMDebt,
  PRMGift,
  PRMPet,
  ContactSummary,
  DateInput,
  NoteInput,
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
  TimelineEntry
} from '../types/prm'

/**
 * Personal relationship state of one contact: notes, important dates,
 * reminders, logged interactions and tasks, served by the optional ocapps
 * `prm` module.
 *
 * The module is not part of CardDAV and is disabled by default, so this
 * composable is built to be absent without breaking anything: when the
 * namespace answers 404, or there is no token, `available` turns false, the
 * collections stay empty and nothing is reported as an error. The address book
 * keeps working exactly as before.
 */

/**
 * Moving a contact's personal state to another address book.
 *
 * Separate from `usePRM` because that one models "the state of the contact
 * being looked at": it closes over one scope, loads six collections into refs
 * and reports errors to a detail panel. A move has two scopes, neither of them
 * the one on screen, and happens from the list, where none of those refs exist.
 *
 * The module is optional and the move it performs is bookkeeping: the card has
 * already changed address book by the time this is called, and a vault with no
 * PRM data at all answers 404 to every call. So this never refuses a move and
 * never undoes one. It does report what happened, because losing the notes is
 * worth saying something about and the dialog now tells the user they travel.
 */

/**
 * What became of one contact's state.
 *
 * - `moved`: the module repointed it.
 * - `unavailable`: there is no `prm` module on this server, so there was
 *   nothing to move. Not a failure and not worth a word to the user.
 * - `failed`: there is a module and it did not do it. The card is in the new
 *   book and its history is still filed under the old one.
 */
export type MoveStateOutcome = 'moved' | 'unavailable' | 'failed'

export function usePRMMove() {
  const authStore = useAuthStore()

  let client: PRMClient | null = null
  function api(): PRMClient {
    if (!client) {
      client = createPRMClient({
        origin: window.location.origin,
        getToken: () => authStore.accessToken
      })
    }
    return client
  }

  /**
   * Repoint one contact's state at another book, keeping the same uid.
   *
   * Answers which of the three things happened rather than a row count, which
   * nobody was reading: the caller needs to tell "there is no module here"
   * from "there is one and it did not answer", because only the second is
   * worth telling the user about, and a number cannot say which it was.
   */
  async function moveState(from: PRMScope, to: PRMScope): Promise<MoveStateOutcome> {
    try {
      await api().moveContact(from, to)
      return 'moved'
    } catch (err) {
      // 404 is the module not being installed, which is the default, and not
      // something to report: a user with no CRM has no history to carry.
      //
      // A network that died in between is the opposite case and shares the
      // error type (#135): the card has already moved, the state request never
      // arrived, and nobody can say whether there was history to carry. Calling
      // that "unavailable" tells the user their history travelled when it may
      // not have, so it falls through to 'failed' with the rest.
      if (err instanceof PRMUnavailableError && err.reason === 'module') return 'unavailable'
      // Anything else is a real failure of a best-effort step. It is still
      // logged, because the console is where the cause is, but it no longer
      // stops there: the dialog now promises that the history travels, and a
      // promise whose failure is swallowed is worse than no promise.
      console.error('[usePRMMove] Could not move the contact state:', err)
      return 'failed'
    }
  }

  return { moveState }
}

/** How many timeline rows are asked for per page. */
const TIMELINE_PAGE = 30

export function usePRM() {
  const authStore = useAuthStore()

  let client: PRMClient | null = null
  function api(): PRMClient {
    if (!client) {
      client = createPRMClient({
        origin: window.location.origin,
        getToken: () => authStore.accessToken
      })
    }
    return client
  }

  // null while it has never been probed: "unknown" is not "missing", and the
  // section must not flash an empty state before the first answer arrives.
  const available = ref<boolean | null>(null)
  const loading = ref(false)
  // The error itself, not a sentence: which sentence depends on the language
  // the app is in when it is rendered, so the decision belongs to the view.
  const error = ref<unknown>(null)

  const notes = ref<PRMNote[]>([])
  const dates = ref<PRMDate[]>([])
  const reminders = ref<PRMReminder[]>([])
  const activities = ref<PRMActivity[]>([])
  const tasks = ref<PRMTask[]>([])
  const relationships = ref<PRMRelationship[]>([])
  const summary = ref<ContactSummary | null>(null)

  // The catalogue depends on the backend build, not on the contact, so it is
  // fetched once and kept. It is only needed to build the picker, so asking
  // for it on every contact load would be a request per contact for a dialog
  // most visits never open.
  const relationshipTypes = ref<RelationshipType[]>([])
  const graph = ref<RelationshipGraph | null>(null)
  const graphLoading = ref(false)

  // Belongings are fetched when their tab is first opened, not with the
  // contact. Adding them to the parallel load would make eleven requests per
  // contact for a tab most visits never reach; the tab's own counts come from
  // the summary, which is requested anyway.
  const gifts = ref<PRMGift[]>([])
  const debts = ref<PRMDebt[]>([])
  const debtBalances = ref<DebtBalance[]>([])
  const pets = ref<PRMPet[]>([])
  const belongingsLoading = ref(false)
  // Whether the three lists on hand belong to the contact in view. A plain
  // "are they empty" check cannot tell "not fetched yet" from "fetched, and
  // there are none", and the difference is an empty state versus a spinner.
  const belongingsLoaded = ref(false)

  // Depends on the backend build rather than on the contact, like the
  // relationship catalogue, so it is fetched once and survives a reset.
  const petSpecies = ref<PetSpecies[]>([])

  // Life events, fetched when their tab is first opened like the belongings.
  // They are the events this contact was at, which is a filter on a collection
  // that belongs to the address book: the same row is read from the page of
  // every participant, with the same id.
  const lifeEvents = ref<PRMLifeEvent[]>([])
  const lifeEventsLoading = ref(false)
  const lifeEventsLoaded = ref(false)
  const lifeEventTypes = ref<LifeEventType[]>([])

  const timeline = ref<TimelineEntry[]>([])
  const timelineCursor = ref<TimelineCursor | null>(null)
  const timelineLoading = ref(false)

  // Scope of the data currently held, so a mutation knows what to reload.
  let book = ''
  let contact = ''

  // The detail view keeps the panel alive while navigating between contacts,
  // so a reply for the contact the user just left can land after the next one
  // has already loaded. Every load takes a number; anything coming back with
  // an old one is dropped instead of written. Without this a late reply
  // overwrites the contact on screen, appends to the wrong timeline, or (on a
  // 404, which means "no module") wipes a panel that answered fine.
  let epoch = 0

  function reset() {
    notes.value = []
    dates.value = []
    reminders.value = []
    activities.value = []
    tasks.value = []
    relationships.value = []
    summary.value = null
    timeline.value = []
    timelineCursor.value = null
    // The graph belongs to a contact; the type catalogue does not, so it
    // survives a reset.
    graph.value = null
    gifts.value = []
    debts.value = []
    debtBalances.value = []
    pets.value = []
    belongingsLoaded.value = false
    // The catalogue of event types survives, like the other two catalogues:
    // it depends on the backend build and not on the contact.
    lifeEvents.value = []
    lifeEventsLoaded.value = false
  }

  /**
   * Run an operation, turning "the module is not here" into available=false
   * and a real rejection into a message. Returns undefined when it did not
   * complete, so callers can skip their follow-up work.
   */
  async function guard<T>(op: () => Promise<T>): Promise<T | undefined> {
    const mine = epoch
    try {
      const out = await op()
      // A reply for a contact the user already left says nothing about the
      // panel in front of them, not even that the module is there.
      if (mine !== epoch) return undefined
      available.value = true
      reportCRMAvailability(true)
      return out
    } catch (err) {
      if (mine !== epoch) return undefined
      // Only an answer about the module itself hides the panel. A 5xx means it
      // is installed and did not serve this read, and a rejected request means
      // nothing was heard at all: both leave the panel up with an error to
      // retry, rather than claiming the instance has no such feature (#230).
      if (err instanceof PRMUnavailableError && err.reason === 'module') {
        available.value = false
        reportCRMAvailability(false)
        error.value = null
        reset()
        return undefined
      }
      error.value = err
      return undefined
    }
  }

  /**
   * Load everything attached to one contact. `href` is the CardDAV URL of the
   * vCard: the address book is derived from it, because the module groups
   * state by the collection the contact lives in.
   */
  async function load(href: string | undefined, uid: string): Promise<void> {
    // Taken before the early return too: navigating to a contact with no href
    // has to invalidate whatever is still in flight just the same.
    const mine = ++epoch
    // Any page still on its way belongs to the contact being left behind.
    timelineLoading.value = false
    const derived = bookFromHref(href)
    if (!derived || !uid) {
      // A contact that was never stored has nowhere to attach state to.
      available.value = false
      reset()
      return
    }

    // A tree belongs to the contact it was centred on, so moving to another
    // contact drops it. Reloading the same contact keeps it: the retry button
    // would otherwise blank a tree the user is looking at, and nothing would
    // fetch it again until the tab is reopened.
    if (derived !== book || uid !== contact) {
      graph.value = null
      gifts.value = []
      debts.value = []
      debtBalances.value = []
      pets.value = []
      belongingsLoaded.value = false
      lifeEvents.value = []
      lifeEventsLoaded.value = false
    }

    book = derived
    contact = uid
    loading.value = true
    error.value = null
    try {
      await guard(async () => {
        const [n, d, r, a, t, rel, page, s] = await Promise.all([
          api().listNotes(book, contact),
          api().listDates(book, contact),
          api().listReminders(book, contact),
          api().listActivities(book, contact),
          api().listTasks(book, contact),
          api().listRelationships(book, contact),
          api().timeline(book, contact, null, TIMELINE_PAGE),
          api().contactSummary(book, contact)
        ])
        if (mine !== epoch) return
        notes.value = n
        dates.value = d
        reminders.value = r
        activities.value = a
        tasks.value = t
        relationships.value = rel
        timeline.value = page.entries
        timelineCursor.value = page.next
        summary.value = s
      })
    } finally {
      // The newest load owns the spinner: an old one finishing must not say
      // the panel is ready while the current contact is still loading.
      if (mine === epoch) loading.value = false
    }
  }

  /** Append the next timeline page. No-op once the cursor is exhausted. */
  async function loadMoreTimeline(): Promise<void> {
    if (!timelineCursor.value || timelineLoading.value) return
    const mine = epoch
    timelineLoading.value = true
    try {
      const page = await guard(() =>
        api().timeline(book, contact, timelineCursor.value, TIMELINE_PAGE)
      )
      // `guard` already drops a stale reply, so `page` is undefined when the
      // user moved on, and dropping `mine === epoch` here measurably kills no
      // test: it is kept as a second lock on the cursor, because taking the
      // cursor from another contact's page silently ends paging for the one in
      // view and nothing else in this function would notice.
      if (page && mine === epoch) {
        timeline.value = [...timeline.value, ...page.entries]
        timelineCursor.value = page.next
      }
    } finally {
      if (mine === epoch) timelineLoading.value = false
    }
  }

  /**
   * Refresh the timeline and the summary after a mutation. Both are derived
   * from the collections, so editing a note without this leaves the overview
   * contradicting the list it is built from.
   */
  async function refreshDerived(): Promise<void> {
    const page = await guard(() => api().timeline(book, contact, null, TIMELINE_PAGE))
    if (page) {
      timeline.value = page.entries
      timelineCursor.value = page.next
    }
    const s = await guard(() => api().contactSummary(book, contact))
    if (s !== undefined) summary.value = s
  }

  /**
   * Run a write and say whether it landed.
   *
   * `guard` is built for reads, where "nothing to report" is a fine answer: a
   * reply for a contact the user already left, or a module that is not there,
   * both come back as `undefined` and the panel simply stays as it was. A write
   * cannot be read that way - those same answers mean the change did NOT
   * happen - and `undefined` is also what a successful `DELETE` resolves to,
   * so the outcome of a write is not recoverable from the value at all. Hence
   * a wrapper of its own that reports it as a fact instead of inferring it.
   */
  async function guardWrite<T>(op: () => Promise<T>): Promise<{ landed: boolean; out?: T }> {
    const mine = epoch
    try {
      const out = await op()
      // It landed. If the user has moved on, the panel it belonged to is gone
      // and nothing here may touch the state of the one now in view.
      if (mine !== epoch) return { landed: true }
      available.value = true
      reportCRMAvailability(true)
      return { landed: true, out }
    } catch (err) {
      if (mine !== epoch) return { landed: false }
      // A write that did not go through cannot answer whether the module is
      // there, and it used to answer "no": every PRMUnavailableError emptied
      // the panel, and `PRMPanel` is rendered on that flag, so a 503 or a
      // blink of the network unmounted the section with the text the user had
      // just typed inside it - with `error.value = null`, so not even a
      // sentence was left (#227). `prm-client` raises that error for three
      // different things and says so itself: 404 on the namespace is the
      // module being off, 501-504 is the backend there but not serving (RFC
      // 9110 §15.6.4 calls 503 temporary), and a rejected fetch means nothing
      // was heard at all. `guard`, the read path, is what answers this on
      // every load, which is the same split `useJournal` settled on.
      error.value = err
      return { landed: false }
    }
  }

  /**
   * Catch the panel up after a write that landed.
   *
   * A read that fails here cannot make a change that happened into one that
   * did not, so it never reaches the caller as a failure. It is still worth
   * saying out loud - the row just added may be missing from the list until
   * the panel is reloaded - which is what the marker is for.
   */
  async function refreshAfterWrite(reload: () => Promise<void>): Promise<void> {
    await reload()
    await refreshDerived()
    if (error.value) error.value = new StaleAfterWriteError(error.value)
  }

  /** Wrap a mutation: run it, reload its collection, refresh the derived reads. */
  async function mutate<T>(op: () => Promise<T>, reload: () => Promise<void>): Promise<boolean> {
    error.value = null
    const mine = epoch
    const { landed } = await guardWrite(op)
    if (!landed) return false
    if (mine !== epoch) return true
    await refreshAfterWrite(reload)
    return true
  }

  async function reloadNotes(): Promise<void> {
    const out = await guard(() => api().listNotes(book, contact))
    if (out) notes.value = out
  }

  async function reloadDates(): Promise<void> {
    const out = await guard(() => api().listDates(book, contact))
    if (out) dates.value = out
  }

  async function reloadReminders(): Promise<void> {
    const out = await guard(() => api().listReminders(book, contact))
    if (out) reminders.value = out
  }

  async function reloadActivities(): Promise<void> {
    const out = await guard(() => api().listActivities(book, contact))
    if (out) activities.value = out
  }

  async function reloadTasks(): Promise<void> {
    const out = await guard(() => api().listTasks(book, contact))
    if (out) tasks.value = out
  }

  async function reloadRelationships(): Promise<void> {
    const out = await guard(() => api().listRelationships(book, contact))
    if (out) relationships.value = out
    // A relationship the user just added or removed changes the tree, so a
    // tree already on screen is refreshed rather than left contradicting the
    // list right above it.
    if (graph.value) await loadGraph(graph.value.depth)
  }

  /**
   * Fetch the relationship catalogue once. The picker cannot be built without
   * it, and building a local copy of what a type inverts to is how a contact
   * ends up shown as its own grandparent.
   */
  async function ensureRelationshipTypes(): Promise<void> {
    if (relationshipTypes.value.length > 0) return
    const out = await guard(() => api().relationshipTypes())
    if (out) relationshipTypes.value = out
  }

  /**
   * Fetch the pet species catalogue once, for the same reason as the
   * relationship types: a second copy of a vocabulary served by the backend is
   * a copy that can disagree with it.
   */
  async function ensurePetSpecies(): Promise<void> {
    if (petSpecies.value.length > 0) return
    const out = await guard(() => api().petSpecies())
    if (out) petSpecies.value = out
  }

  /**
   * Load the three belonging collections and the balances of the contact in
   * view. Called when the tab is first opened and after a mutation, so the
   * balances can never disagree with the list of debts above them.
   */
  async function loadBelongings(): Promise<void> {
    if (!book || !contact) return
    belongingsLoading.value = true
    try {
      // Stored after the guard, which answers nothing once another contact is in
      // view.
      const out = await guard(() =>
        Promise.all([
          api().listGifts(book, contact),
          api().listDebts(book, contact),
          api().debtBalances(book, contact),
          api().listPets(book, contact)
        ])
      )
      if (out) {
        ;[gifts.value, debts.value, debtBalances.value, pets.value] = out
        belongingsLoaded.value = true
      }
    } finally {
      belongingsLoading.value = false
    }
  }

  async function reloadGifts(): Promise<void> {
    const out = await guard(() => api().listGifts(book, contact))
    if (out) gifts.value = out
  }

  /**
   * Reload the debts and their balances together. Refreshing one without the
   * other is how a settled debt ends up still counted in the total printed
   * directly above it.
   */
  async function reloadDebts(): Promise<void> {
    const out = await guard(async () => {
      const [list, balances] = await Promise.all([
        api().listDebts(book, contact),
        api().debtBalances(book, contact)
      ])
      return { list, balances }
    })
    if (out) {
      debts.value = out.list
      debtBalances.value = out.balances
    }
  }

  async function reloadPets(): Promise<void> {
    const out = await guard(() => api().listPets(book, contact))
    if (out) pets.value = out
  }

  /**
   * Fetch the life event catalogue once, for the same reason as the other two:
   * a second copy of a vocabulary served by the backend is a copy that can
   * disagree with it.
   */
  async function ensureLifeEventTypes(): Promise<void> {
    if (lifeEventTypes.value.length > 0) return
    const out = await guard(() => api().lifeEventTypes())
    if (out) lifeEventTypes.value = out
  }

  /**
   * Load the events the contact in view was at. Called when the tab is first
   * opened and after a mutation.
   */
  async function loadLifeEvents(): Promise<void> {
    if (!book || !contact) return
    lifeEventsLoading.value = true
    try {
      const out = await guard(() => api().listLifeEvents(book, contact))
      if (out) {
        lifeEvents.value = out
        lifeEventsLoaded.value = true
      }
    } finally {
      lifeEventsLoading.value = false
    }
  }

  /** Load the family graph around the current contact. */
  async function loadGraph(depth?: number): Promise<void> {
    if (!book || !contact) return
    graphLoading.value = true
    try {
      const out = await guard(() => api().relationshipGraph(book, contact, depth))
      if (out) graph.value = out
    } finally {
      graphLoading.value = false
    }
  }

  return {
    available: readonly(available),
    loading: readonly(loading),
    error,
    // The collections are returned as plain refs on purpose: they are handed
    // to child components as props, and a DeepReadonly wrapper would force a
    // cast at every boundary without protecting anything the components do.
    notes,
    dates,
    reminders,
    activities,
    tasks,
    relationships,
    relationshipTypes,
    graph,
    graphLoading: readonly(graphLoading),
    gifts,
    debts,
    debtBalances,
    pets,
    petSpecies,
    belongingsLoading: readonly(belongingsLoading),
    belongingsLoaded: readonly(belongingsLoaded),
    lifeEvents,
    lifeEventTypes,
    lifeEventsLoading: readonly(lifeEventsLoading),
    lifeEventsLoaded: readonly(lifeEventsLoaded),
    summary,
    timeline,
    timelineLoading: readonly(timelineLoading),
    hasMoreTimeline: () => timelineCursor.value !== null,

    load,
    loadMoreTimeline,
    ensureRelationshipTypes,
    loadGraph,
    ensurePetSpecies,
    loadBelongings,
    ensureLifeEventTypes,
    loadLifeEvents,

    addNote: (input: NoteInput) =>
      mutate(() => api().createNote(book, contact, input), reloadNotes),
    editNote: (id: number, input: NoteInput) =>
      mutate(() => api().updateNote(id, input), reloadNotes),
    removeNote: (id: number) => mutate(() => api().deleteNote(id), reloadNotes),

    addDate: (input: DateInput) =>
      mutate(() => api().createDate(book, contact, input), reloadDates),
    editDate: (id: number, input: DateInput) =>
      mutate(() => api().updateDate(id, input), reloadDates),
    removeDate: (id: number) => mutate(() => api().deleteDate(id), reloadDates),

    addReminder: (input: ReminderInput) =>
      mutate(() => api().createReminder(book, contact, input), reloadReminders),
    editReminder: (id: number, input: ReminderInput) =>
      mutate(() => api().updateReminder(id, input), reloadReminders),
    removeReminder: (id: number) => mutate(() => api().deleteReminder(id), reloadReminders),
    dismissReminder: (id: number) => mutate(() => api().dismissReminder(id), reloadReminders),

    addActivity: (input: ActivityInput) =>
      mutate(() => api().createActivity(book, contact, input), reloadActivities),
    editActivity: (id: number, input: ActivityInput) =>
      mutate(() => api().updateActivity(id, input), reloadActivities),
    removeActivity: (id: number) => mutate(() => api().deleteActivity(id), reloadActivities),

    addTask: (input: TaskInput) =>
      mutate(() => api().createTask(book, contact, input), reloadTasks),
    editTask: (id: number, input: TaskInput) =>
      mutate(() => api().updateTask(id, input), reloadTasks),
    removeTask: (id: number) => mutate(() => api().deleteTask(id), reloadTasks),

    addRelationship: (input: RelationshipInput) =>
      mutate(() => api().createRelationship(book, contact, input), reloadRelationships),
    /**
     * Edit a relationship as it is being displayed. The perspective is the
     * contact this panel belongs to, so a row shown inverted is corrected in
     * the terms the user is reading, not in the terms it happens to be stored.
     */
    editRelationship: (id: number, input: RelationshipInput) =>
      mutate(
        () => api().updateRelationship(id, { ...input, perspective: contact }),
        reloadRelationships
      ),
    removeRelationship: (id: number) =>
      mutate(() => api().deleteRelationship(id), reloadRelationships),

    addGift: (input: GiftInput) =>
      mutate(() => api().createGift(book, contact, input), reloadGifts),
    editGift: (id: number, input: GiftInput) =>
      mutate(() => api().updateGift(id, input), reloadGifts),
    removeGift: (id: number) => mutate(() => api().deleteGift(id), reloadGifts),

    addDebt: (input: DebtInput) =>
      mutate(() => api().createDebt(book, contact, input), reloadDebts),
    editDebt: (id: number, input: DebtInput) =>
      mutate(() => api().updateDebt(id, input), reloadDebts),
    removeDebt: (id: number) => mutate(() => api().deleteDebt(id), reloadDebts),
    /**
     * Settle a debt or reopen it. The backend fills the settlement date, and
     * keeps the original one when a settled debt is saved again, so the day it
     * was paid does not move on an unrelated edit.
     */
    toggleDebt: (debt: PRMDebt) =>
      mutate(
        () =>
          api().updateDebt(debt.id, {
            direction: debt.direction,
            amount: debt.amount,
            currency: debt.currency,
            reason: debt.reason,
            status: debt.status === 'settled' ? 'outstanding' : 'settled'
          }),
        reloadDebts
      ),

    /**
     * Record an event. The contact in view is not implied: the caller lists
     * the participants, including this one, because an event with one
     * participant and an event with five are the same kind of row.
     */
    addLifeEvent: (input: LifeEventInput) =>
      mutate(() => api().createLifeEvent(book, input), loadLifeEvents),
    /**
     * Edit a shared event. There is no per-contact copy to edit instead, so
     * this changes what every participant reads; the caller is responsible for
     * having said so.
     */
    editLifeEvent: (id: number, input: LifeEventInput) =>
      mutate(() => api().updateLifeEvent(id, input), loadLifeEvents),
    /**
     * Delete a shared event, answering with the participants it was removed
     * from, or null when it failed.
     *
     * The participants come from the response rather than from the copy on
     * screen: the list here can be minutes old, and "removed from 3 contacts"
     * has to be true at the moment it happened, not when the tab was opened.
     */
    removeLifeEvent: async (id: number): Promise<LifeEventParticipant[] | null> => {
      error.value = null
      // No `landed` check beside this one: the participants are the proof that
      // it landed, and a mutant that drops it measurably changes nothing. The
      // list is what the caller needs anyway, and `guardWrite` only ever omits
      // it when there is nothing to report.
      const { out: people } = await guardWrite(() => api().deleteLifeEvent(id))
      if (people === undefined) return null
      await refreshAfterWrite(loadLifeEvents)
      return people
    },

    addPet: (input: PetInput) => mutate(() => api().createPet(book, contact, input), reloadPets),
    editPet: (id: number, input: PetInput) => mutate(() => api().updatePet(id, input), reloadPets),
    removePet: (id: number) => mutate(() => api().deletePet(id), reloadPets),
    /** Mark a task done or open again; the module stores it as a timestamp. */
    toggleTask: (task: PRMTask) =>
      mutate(
        () =>
          api().updateTask(task.id, {
            title: task.title,
            description: task.description,
            due_at: task.due_at,
            completed: !task.completed_at
          }),
        reloadTasks
      )
  }
}
