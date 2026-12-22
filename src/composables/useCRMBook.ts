import { computed, ref } from 'vue'
import { useAuthStore } from '@opencloud-eu/web-pkg'
import { useCardDAV } from './useCardDAV'
import { useContactStore } from './useContactStore'
import { useCRM } from './useCRM'
import { bookLabel } from '../utils/book-label'
import {
  bookFromHref,
  collectionPathOf,
  createPRMClient,
  PRMUnavailableError,
  type PRMClient
} from '../utils/prm-client'
import type { Contact } from '../types/contact'

/**
 * What the address-book-wide pages (home, reminders, pets) share: which book
 * is in view, the contacts of that book by UID, and a client for the module.
 *
 * The books are derived from the contacts already loaded, the same way the
 * journal does it: each vCard carries its CardDAV href and the collection is
 * its parent. The book in view is module level, so moving from the home page
 * to the reminders keeps the same one.
 */

const book = ref('')

export function useCRMBook() {
  const authStore = useAuthStore()
  const { contacts } = useContactStore()
  const { loadContacts, bookNames, defaultBook } = useCardDAV()
  const crm = useCRM()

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

  const books = computed(() => {
    const paths = new Set<string>()
    for (const c of contacts.value) {
      const path = bookFromHref(c.href)
      if (path) paths.add(path)
    }
    return [...paths].sort().map((path) => ({ path, label: bookLabel(path, bookNames.value) }))
  })

  const bookName = computed(() => books.value.find((b) => b.path === book.value)?.label ?? '')

  /** The people of the book in view, by UID: the module keeps no names. */
  const people = computed(() => {
    const map = new Map<string, Contact>()
    for (const c of contacts.value) {
      if (c.kind !== 'group' && bookFromHref(c.href) === book.value) map.set(c.uid, c)
    }
    return map
  })

  const peopleList = computed(() =>
    [...people.value.values()].sort((a, b) => a.displayName.localeCompare(b.displayName))
  )

  function nameOf(uid: string): string {
    return people.value.get(uid)?.displayName ?? uid
  }

  /**
   * The book these pages should open on: the one the user chose as their
   * default, when it is among the books that have contacts.
   *
   * The app honours that choice when it creates a contact and when it imports,
   * so the pages that pick a book on the user's behalf honour it too. Picking
   * `books[0]` instead meant picking by collection path - an identifier the
   * user never sees and did not choose, which on a server that names
   * collections by UUID is effectively arbitrary (#174).
   *
   * `collectionPathOf` rather than the href itself: a server is free to serve
   * a collection href without a trailing slash, or as a full URL, while the key
   * derived from a contact inside it always ends in one. Comparing the two
   * directly would miss and fall back to the first book, which is the bug again
   * with a narrower trigger.
   */
  function preferredBook(): string {
    const wanted = collectionPathOf(defaultBook.value?.href)
    if (wanted && books.value.some((b) => b.path === wanted)) return wanted
    // The default may be empty, or belong to another user on a shared browser.
    // The module keeps state per contact, so a book with no contacts has
    // nothing to show: the first one beats an empty page.
    return books.value[0]?.path ?? ''
  }

  /**
   * Make sure the contacts are there (a reload or a direct link lands here
   * with an empty store), pick a book if none is picked, and ask the module
   * whether it exists at all.
   */
  async function ready(): Promise<void> {
    if (!contacts.value.length) {
      try {
        await loadContacts()
      } catch {
        // The composable keeps its own error; an empty page says the rest.
      }
    }
    // The first half is redundant and kept for the reader: `books` never holds
    // an empty path, so an empty `book` fails the membership test anyway -
    // measured, dropping `!book.value` leaves the whole suite green. It says
    // "nothing picked yet, or what was picked is gone", which is the rule.
    if (!book.value || !books.value.some((b) => b.path === book.value)) {
      book.value = preferredBook()
    }
    await crm.probe(book.value, () => authStore.accessToken)
  }

  /**
   * Run a request against the module. "Not there" flips the shared state, so
   * the page and the navigation fall back together; anything else is the
   * caller's to show.
   */
  async function call<T>(op: (client: PRMClient) => Promise<T>): Promise<T> {
    try {
      const out = await op(api())
      crm.available.value = true
      return out
    } catch (err) {
      // Only "not installed here" takes the page down. A 5xx or a request that
      // never arrived leaves it up with its error, because swapping the page
      // for "The relationship features are off." would not be true (#230).
      if (err instanceof PRMUnavailableError && err.reason === 'module') {
        crm.available.value = false
      }
      throw err
    }
  }

  /**
   * Run a write against the module.
   *
   * Unlike `call`, this never answers whether the module is there. A request
   * that did not go through cannot: `prm-client` raises PRMUnavailableError
   * for a 404 on the namespace, for 501-504 (the backend there but not
   * serving, and RFC 9110 §15.6.4 calls 503 temporary) and for a rejected
   * fetch, where nothing was heard from the server at all. `call`, which the
   * loads go through, is what answers it.
   *
   * It matters here because `CRMPage` swaps its whole body - the create form
   * included - for "The relationship features are off." as soon as the flag
   * goes false. A 503 while saving a pet took the typed name away and said the
   * features were off, which was not true (#227). A write that did go through
   * does prove the module is there, so that direction stays.
   */
  async function write<T>(op: (client: PRMClient) => Promise<T>): Promise<T> {
    const out = await op(api())
    crm.available.value = true
    return out
  }

  return { book, books, bookName, people, peopleList, nameOf, ready, call, write }
}
