/**
 * Searching and sorting the contact list.
 *
 * This was inline in `ContactsView`, where the only way to ask whether a search
 * matches an accented name or how an empty organisation sorts was to mount the
 * whole view. It is a pure function of a list and two settings, so it is tested
 * as one.
 */

import type { Contact } from '../types/contact'
// Imported from the prm module because that is where it was written, not
// because it belongs to it: it is the collection part of a CardDAV href and
// nothing about it is personal-CRM. Moving it would touch the module, the
// journal view and four specs, which is not a change to make inside a feature.
import { bookFromHref } from './prm-client'

/** The columns the table can sort by. */
export type SortKey = 'displayName' | 'organization' | 'email' | 'phone'

/**
 * The comparator the list is ordered with, built once.
 *
 * `localeCompare` with an options object is the same comparison, but every call
 * has to resolve those options into a collator, and the comparator is called
 * n log n times. Hoisting it is the whole difference between the two.
 *
 * `sensitivity: 'base'` makes the two spellings of a name compare equal, so a
 * book holding both `Alvarez` and `Álvarez` keeps them in the order the server
 * sent rather than interleaving them by accent. The comparison is locale-aware
 * either way, which is what keeps `Álvarez` among the As instead of after Z.
 */
const COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base' })

/**
 * Whether a contact lives in a given address book.
 *
 * The book is a collection path ("/carddav/u-1/work/"), which is what
 * `collectionPathOf` makes of a book's URL and what `bookFromHref` makes of a
 * contact's. Comparing paths rather than testing a prefix is the point: a book
 * called "work" is a prefix of one called "work-archive", so `startsWith` puts
 * the archive inside the book it is an archive of.
 *
 * A contact with no href has never been stored and belongs to no book, so it
 * is in none of them rather than in all of them.
 */
export function inBook(contact: Contact, book: string): boolean {
  return bookFromHref(contact.href) === book
}

/**
 * The contacts of one address book, or all of them when no book is named.
 *
 * The empty string means "every book" rather than "the book with no name":
 * that is the state the view starts in, and the one the route carries when
 * there is no `book` parameter.
 */
export function contactsInBook(contacts: Contact[], book: string): Contact[] {
  if (!book) return contacts
  return contacts.filter((c) => inBook(c, book))
}

/**
 * The string a contact is sorted by under a given column.
 *
 * Lowercased, and a missing value becomes the empty string so that cards
 * without an organisation or a phone number gather at one end instead of
 * throwing.
 */
export function contactSortValue(contact: Contact, key: SortKey): string {
  switch (key) {
    case 'displayName':
      return contact.displayName.toLowerCase()
    case 'organization':
      return (contact.organization ?? '').toLowerCase()
    case 'email':
      return (contact.emails[0]?.value ?? '').toLowerCase()
    case 'phone':
      return (contact.phones[0]?.value ?? '').toLowerCase()
    default:
      return ''
  }
}

/**
 * Whether a contact matches a search box.
 *
 * `query` is expected already trimmed and lowercased, because the caller does
 * it once for the whole list rather than once per contact.
 */
export function matchesQuery(contact: Contact, query: string): boolean {
  return (
    contact.displayName.toLowerCase().includes(query) ||
    // The list prints the title under the name and the sheet shows the
    // websites, so both are fields this matcher is expected to look at.
    (contact.title?.toLowerCase().includes(query) ?? false) ||
    (contact.organization?.toLowerCase().includes(query) ?? false) ||
    contact.emails.some((e) => e.value.toLowerCase().includes(query)) ||
    contact.phones.some((p) => p.value.toLowerCase().includes(query)) ||
    (contact.websites?.some((w) => w.value.toLowerCase().includes(query)) ?? false) ||
    (contact.categories?.some((g) => g.toLowerCase().includes(query)) ?? false)
  )
}

/**
 * The visible list: the contacts that match the search, in the chosen order.
 *
 * Returns a new array in every case, including when nothing is filtered out,
 * and never reorders the array it was handed: the store's own array is read by
 * everything else in the app.
 *
 * The comparison is locale-aware, which is what keeps `Álvarez` among the As
 * rather than after `Z`, and accent-insensitive, so a book holding both
 * `Alvarez` and `Álvarez` keeps them in the order the server sent instead of
 * interleaving them. That second part only holds because the sort is stable.
 */
export function visibleContacts(
  contacts: Contact[],
  options: { query?: string; sortKey: SortKey; sortAsc: boolean }
): Contact[] {
  const q = (options.query ?? '').trim().toLowerCase()
  const list = q ? contacts.filter((c) => matchesQuery(c, q)) : contacts

  // Decorate, sort, undecorate. The comparator runs n log n times and the key
  // only n: on a book of 5000 cards, lowercasing inside the comparator means
  // some 60000 calls to do 5000 pieces of work. It is also what makes the copy
  // this function used to take unnecessary - what gets sorted is this array of
  // pairs, so the list it was handed is only ever read.
  const keyed = list.map((contact) => ({
    contact,
    key: contactSortValue(contact, options.sortKey)
  }))

  keyed.sort((a, b) => {
    const cmp = COLLATOR.compare(a.key, b.key)
    return options.sortAsc ? cmp : -cmp
  })

  return keyed.map((k) => k.contact)
}

/** Group cards match on their name alone: a group has no email or phone. */
export function visibleGroups(groups: Contact[], query?: string): Contact[] {
  const q = (query ?? '').trim().toLowerCase()
  if (!q) return groups
  return groups.filter((g) => g.displayName.toLowerCase().includes(q))
}
