import { computed, ref } from 'vue'
import { useAuthStore } from '@opencloud-eu/web-pkg'
import { useCardDAV } from './useCardDAV'
import { useContactStore } from './useContactStore'
import { useCRM } from './useCRM'
import { bookLabel } from '../utils/book-label'
import {
  bookFromHref,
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
  const { loadContacts, bookNames } = useCardDAV()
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
    if (!book.value || !books.value.some((b) => b.path === book.value)) {
      book.value = books.value[0]?.path ?? ''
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
      if (err instanceof PRMUnavailableError) crm.available.value = false
      throw err
    }
  }

  return { book, books, bookName, people, peopleList, nameOf, ready, call }
}
