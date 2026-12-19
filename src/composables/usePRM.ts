import { ref, readonly } from 'vue'
import { useAuthStore } from '@opencloud-eu/web-pkg'
import {
  createPRMClient,
  PRMUnavailableError,
  bookFromHref,
  type PRMClient
} from '../utils/prm-client'
import type {
  ActivityInput,
  ContactSummary,
  DateInput,
  NoteInput,
  PRMActivity,
  PRMDate,
  PRMNote,
  PRMReminder,
  PRMTask,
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
  const error = ref<string | null>(null)

  const notes = ref<PRMNote[]>([])
  const dates = ref<PRMDate[]>([])
  const reminders = ref<PRMReminder[]>([])
  const activities = ref<PRMActivity[]>([])
  const tasks = ref<PRMTask[]>([])
  const summary = ref<ContactSummary | null>(null)

  const timeline = ref<TimelineEntry[]>([])
  const timelineCursor = ref<TimelineCursor | null>(null)
  const timelineLoading = ref(false)

  // Scope of the data currently held, so a mutation knows what to reload.
  let book = ''
  let contact = ''

  function reset() {
    notes.value = []
    dates.value = []
    reminders.value = []
    activities.value = []
    tasks.value = []
    summary.value = null
    timeline.value = []
    timelineCursor.value = null
  }

  /**
   * Run an operation, turning "the module is not here" into available=false
   * and a real rejection into a message. Returns undefined when it did not
   * complete, so callers can skip their follow-up work.
   */
  async function guard<T>(op: () => Promise<T>): Promise<T | undefined> {
    try {
      const out = await op()
      available.value = true
      return out
    } catch (err) {
      if (err instanceof PRMUnavailableError) {
        available.value = false
        error.value = null
        reset()
        return undefined
      }
      error.value = err instanceof Error ? err.message : String(err)
      return undefined
    }
  }

  /**
   * Load everything attached to one contact. `href` is the CardDAV URL of the
   * vCard: the address book is derived from it, because the module groups
   * state by the collection the contact lives in.
   */
  async function load(href: string | undefined, uid: string): Promise<void> {
    const derived = bookFromHref(href)
    if (!derived || !uid) {
      // A contact that was never stored has nowhere to attach state to.
      available.value = false
      reset()
      return
    }

    book = derived
    contact = uid
    loading.value = true
    error.value = null
    try {
      await guard(async () => {
        const [n, d, r, a, t, page, s] = await Promise.all([
          api().listNotes(book, contact),
          api().listDates(book, contact),
          api().listReminders(book, contact),
          api().listActivities(book, contact),
          api().listTasks(book, contact),
          api().timeline(book, contact, null, TIMELINE_PAGE),
          api().contactSummary(book, contact)
        ])
        notes.value = n
        dates.value = d
        reminders.value = r
        activities.value = a
        tasks.value = t
        timeline.value = page.entries
        timelineCursor.value = page.next
        summary.value = s
      })
    } finally {
      loading.value = false
    }
  }

  /** Append the next timeline page. No-op once the cursor is exhausted. */
  async function loadMoreTimeline(): Promise<void> {
    if (!timelineCursor.value || timelineLoading.value) return
    timelineLoading.value = true
    try {
      const page = await guard(() =>
        api().timeline(book, contact, timelineCursor.value, TIMELINE_PAGE)
      )
      if (page) {
        timeline.value = [...timeline.value, ...page.entries]
        timelineCursor.value = page.next
      }
    } finally {
      timelineLoading.value = false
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

  /** Wrap a mutation: run it, reload its collection, refresh the derived reads. */
  async function mutate<T>(op: () => Promise<T>, reload: () => Promise<void>): Promise<boolean> {
    error.value = null
    const out = await guard(op)
    if (out === undefined && error.value) return false
    await reload()
    await refreshDerived()
    return error.value === null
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
    summary,
    timeline,
    timelineLoading: readonly(timelineLoading),
    hasMoreTimeline: () => timelineCursor.value !== null,

    load,
    loadMoreTimeline,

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
    /** Mark a task done or open again; the module stores it as a timestamp. */
    toggleTask: (task: PRMTask) =>
      mutate(
        () =>
          api().updateTask(task.id, {
            title: task.title,
            description: task.description,
            due_at: task.due_at,
            completed_at: task.completed_at ? null : Math.floor(Date.now() / 1000)
          }),
        reloadTasks
      )
  }
}
