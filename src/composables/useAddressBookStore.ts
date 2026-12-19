import { ref } from 'vue'
import type { AddressBook } from '../types/contact'

/**
 * The discovered address books and which one new contacts and imports land in.
 *
 * The default is a remembered choice, not the first book the PROPFIND happened
 * to return: with two books the old behaviour made a contact land in whichever
 * collection the server listed first, and a change in that order silently
 * moved writes (and the PRM state keyed by book) to a different book.
 */

const addressBooks = ref<AddressBook[]>([])
const defaultBook = ref<AddressBook | null>(null)

const DEFAULT_BOOK_KEY = 'opencloud-contacts.default-address-book'

function storedDefault(): string | null {
  try {
    return localStorage.getItem(DEFAULT_BOOK_KEY)
  } catch {
    return null
  }
}

export function useAddressBookStore() {
  /**
   * Replace the book list and re-resolve the default. The stored default wins
   * only when it is still among the discovered books; otherwise the first book
   * (after a stable sort in the caller) is used, so a stale or cross-user
   * choice never points writes outside the current list.
   */
  function setAddressBooks(books: AddressBook[]): void {
    addressBooks.value = books
    const stored = storedDefault()
    defaultBook.value = books.find((b) => b.href === stored) ?? books[0] ?? null
  }

  function setDefaultBook(book: AddressBook | null): void {
    defaultBook.value = book
    try {
      if (book) localStorage.setItem(DEFAULT_BOOK_KEY, book.href)
      else localStorage.removeItem(DEFAULT_BOOK_KEY)
    } catch {
      // Storage unavailable (private mode, quota): the choice is not remembered.
    }
  }

  /** The book a contact href belongs to, matched by collection prefix. */
  function bookForHref(href: string): AddressBook | undefined {
    return addressBooks.value.find((b) => href.startsWith(b.href))
  }

  function reset(): void {
    addressBooks.value = []
    defaultBook.value = null
  }

  return { addressBooks, defaultBook, setAddressBooks, setDefaultBook, bookForHref, reset }
}
