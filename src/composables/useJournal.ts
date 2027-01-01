import { ref, readonly } from 'vue'
import { reportCRMAvailability } from './useCRM'
import { useAuthStore } from '@opencloud-eu/web-pkg'
import { createPRMClient, PRMUnavailableError, type PRMClient } from '../utils/prm-client'
import { StaleAfterWriteError } from '../utils/prm-error'
import type { JournalInput, JournalPeriod, JournalQuery, PRMJournalEntry } from '../types/prm'

/**
 * The journal of an address book.
 *
 * It is a composable of its own rather than more state in `usePRM` because the
 * two answer different questions. `usePRM` is built around one contact: it
 * takes a book and a UID, resets when the contact changes and refreshes a
 * timeline and a summary that belong to that contact. A journal entry is about
 * a day and mentions nobody most of the time, so a composable keyed by contact
 * has nothing to key it by, and bolting it on would mean a `load()` that
 * silently does nothing on a screen with no contact in view.
 *
 * Like `usePRM`, it is built to let the module be absent: a 404 on the
 * namespace turns `available` false and leaves the view hidden instead of
 * reporting an error the user cannot act on.
 */

/** How many entries are asked for per page. */
const PAGE = 50

export function useJournal() {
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
  // view must not flash an empty journal before the first answer arrives.
  const available = ref<boolean | null>(null)
  const loading = ref(false)
  // Stored as thrown; `prmMessage` turns it into a sentence at display time.
  const error = ref<unknown>(null)

  const entries = ref<PRMJournalEntry[]>([])
  const periods = ref<JournalPeriod[]>([])
  // Whether the last page came back full. The backend reports no total, on
  // purpose: the periods already say where the entries are, so "there may be
  // more" is the only thing a listing has to answer.
  const hasMore = ref(false)

  // The filter currently in effect, kept so a mutation reloads the same view
  // the user is looking at rather than resetting it to the newest entries.
  const filter = ref<JournalQuery>({})

  let book = ''

  // Counts reloads, so a slow answer to an earlier filter is not shown under the
  // one picked after it.
  let latest = 0

  async function guard<T>(op: () => Promise<T>): Promise<T | undefined> {
    try {
      const out = await op()
      available.value = true
      reportCRMAvailability(true)
      return out
    } catch (err) {
      // Only an answer about the module itself takes the journal away. A 503
      // or a dropped request says nothing about this instance, and saying it
      // anyway printed "this instance does not run it" over somebody's
      // half-written entry, composer and all (#230).
      if (err instanceof PRMUnavailableError && err.reason === 'module') {
        available.value = false
        reportCRMAvailability(false)
        error.value = null
        entries.value = []
        periods.value = []
        return undefined
      }
      error.value = err
      return undefined
    }
  }

  /**
   * Point the journal at an address book and read its first page. The periods
   * are fetched alongside, because the year list is the navigation: a view
   * that shows entries before knowing which years exist cannot offer a way out
   * of the one it landed on.
   */
  async function open(bookPath: string): Promise<void> {
    if (!bookPath) {
      available.value = false
      entries.value = []
      periods.value = []
      return
    }
    book = bookPath
    filter.value = {}
    await reload()
  }

  /** Apply a filter and read its first page. */
  async function applyFilter(next: JournalQuery): Promise<void> {
    // A month with no year is dropped here as well as ignored by the backend,
    // so the controls cannot show a month filter that is not in effect.
    filter.value = next.year ? next : { ...next, month: undefined }
    await reload()
  }

  async function reload(): Promise<void> {
    if (!book) return
    const mine = ++latest
    loading.value = true
    error.value = null
    try {
      await guard(async () => {
        const [list, years] = await Promise.all([
          api().listJournal(book, { ...filter.value, limit: PAGE, offset: 0 }),
          api().journalPeriods(book)
        ])
        if (mine !== latest) return
        entries.value = list
        periods.value = years
        hasMore.value = list.length === PAGE
      })
    } finally {
      if (mine === latest) loading.value = false
    }
  }

  /** Append the next page of the current filter. */
  async function loadMore(): Promise<void> {
    if (!book || loading.value || !hasMore.value) return
    const mine = latest
    loading.value = true
    try {
      const out = await guard(() =>
        api().listJournal(book, { ...filter.value, limit: PAGE, offset: entries.value.length })
      )
      if (out && mine === latest) {
        entries.value = [...entries.value, ...out]
        hasMore.value = out.length === PAGE
      }
    } finally {
      if (mine === latest) loading.value = false
    }
  }

  /**
   * Run a write and say whether it landed.
   *
   * Two things `guard` does are right for a read and wrong here.
   *
   * It reports the outcome through the value, and `undefined` is also what a
   * successful `DELETE` resolves to, so a write cannot be judged by it.
   *
   * And it hides the module when the request does not reach it, which for a
   * write means throwing away the entry the user just typed along with the
   * view it was typed into. Whether the module is installed is a question the
   * reads answer; a write that did not get through answers "not now", which is
   * a different thing. A 503 is maintenance by definition (RFC 9110 §15.6.4)
   * and a rejected connection is the network, and neither is grounds for
   * telling somebody mid-sentence that the journal does not exist. The next
   * read settles it if the module really is gone. This is the caller
   * `PRMUnavailableError.reason` was written for: one that has something in
   * hand and is reporting whether it got through (#135).
   */
  async function guardWrite<T>(op: () => Promise<T>): Promise<{ landed: boolean; out?: T }> {
    try {
      const out = await op()
      available.value = true
      reportCRMAvailability(true)
      return { landed: true, out }
    } catch (err) {
      // Kept as an error with a sentence of its own instead of emptying the
      // view: the text is still in the form, and the user has to be told it is
      // not on the server yet.
      error.value = err
      return { landed: false }
    }
  }

  /**
   * Run a mutation and reload the page in view.
   *
   * The periods are reloaded with it: writing the first entry of a year adds a
   * year to the index, and deleting the last one takes it away, so a stale
   * index would offer a period with nothing in it.
   *
   * A read that fails after a write that landed cannot turn it into a write
   * that did not: the entry is on the server either way. It becomes
   * `StaleAfterWriteError` so what the user reads says the change is safe and
   * the list may be behind, rather than claiming the server never answered and
   * asking for a retry that would write the entry twice.
   */
  async function mutate<T>(op: () => Promise<T>): Promise<boolean> {
    error.value = null
    const { landed } = await guardWrite(op)
    if (!landed) return false
    await reload()
    if (error.value) error.value = new StaleAfterWriteError(error.value)
    return true
  }

  return {
    available: readonly(available),
    loading: readonly(loading),
    error,
    entries,
    periods,
    filter: readonly(filter),
    hasMore: readonly(hasMore),

    open,
    applyFilter,
    reload,
    loadMore,

    addEntry: (input: JournalInput) => mutate(() => api().createJournalEntry(book, input)),
    editEntry: (id: number, input: JournalInput) =>
      mutate(() => api().updateJournalEntry(id, input)),
    removeEntry: (id: number) => mutate(() => api().deleteJournalEntry(id))
  }
}
