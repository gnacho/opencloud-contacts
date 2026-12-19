import { describe, it, expect } from 'vitest'
import { contactSortValue, matchesQuery, visibleContacts, visibleGroups } from './contact-list'
import type { Contact } from '../types/contact'

/**
 * Searching and sorting used to be inline in `ContactsView`, where asking
 * whether a search matches an accented surname meant mounting the whole view.
 */

const contact = (over: Partial<Contact> = {}): Contact =>
  ({
    uid: over.displayName ?? 'u',
    displayName: 'Ada Lovelace',
    emails: [],
    phones: [],
    addresses: [],
    raw: '',
    ...over
  }) as Contact

const names = (list: Contact[]) => list.map((c) => c.displayName)

describe('what a contact sorts by', () => {
  it('lowercases, so case does not split the list in two', () => {
    expect(contactSortValue(contact({ displayName: 'ADA' }), 'displayName')).toBe('ada')
  })

  it('takes the first email and the first phone, which is what the column shows', () => {
    const c = contact({
      emails: [
        { value: 'B@x.test', type: 'home' },
        { value: 'a@x.test', type: 'work' }
      ],
      phones: [{ value: '+34 600', type: 'cell' }]
    } as Partial<Contact>)

    expect(contactSortValue(c, 'email')).toBe('b@x.test')
    expect(contactSortValue(c, 'phone')).toBe('+34 600')
  })

  it('reads a missing value as empty rather than throwing on it', () => {
    // Most cards have no organisation, and a book of them used to be one
    // undefined away from a blank page.
    const bare = contact()
    expect(contactSortValue(bare, 'organization')).toBe('')
    expect(contactSortValue(bare, 'email')).toBe('')
    expect(contactSortValue(bare, 'phone')).toBe('')
  })
})

describe('whether a contact matches the search box', () => {
  const c = contact({
    displayName: 'Ada Lovelace',
    organization: 'Analytical Engines',
    emails: [{ value: 'ada@engines.test', type: 'work' }],
    phones: [{ value: '+34 600 123 456', type: 'cell' }],
    categories: ['Pioneers']
  } as Partial<Contact>)

  it('looks at every field the list can show, not just the name', () => {
    for (const q of ['lovelace', 'analytical', 'engines.test', '600 123', 'pioneers']) {
      expect(matchesQuery(c, q), q).toBe(true)
    }
  })

  it('says no when nothing matches', () => {
    expect(matchesQuery(c, 'babbage')).toBe(false)
  })

  it('does not fall over on a card with none of the optional fields', () => {
    // `organization?.includes()` returns undefined rather than false, which is
    // why this function has to coerce rather than return the expression.
    expect(matchesQuery(contact({ displayName: 'Ada' }), 'zzz')).toBe(false)
    expect(matchesQuery(contact({ displayName: 'Ada' }), 'ada')).toBe(true)
  })
})

describe('the visible list', () => {
  const book = [
    contact({ displayName: 'Charles Babbage', organization: 'Engines' }),
    contact({ displayName: 'ada lovelace' }),
    contact({ displayName: 'Álvarez, Ana' })
  ]

  it('sorts by the chosen column, ignoring case', () => {
    expect(names(visibleContacts(book, { sortKey: 'displayName', sortAsc: true }))).toEqual([
      'ada lovelace',
      'Álvarez, Ana',
      'Charles Babbage'
    ])
  })

  it('files an accented name among the As, not after Z', () => {
    // A plain `<` comparison puts every Á, Ñ and Ö after Z, which is where a
    // Spanish address book goes to die.
    const sorted = names(visibleContacts(book, { sortKey: 'displayName', sortAsc: true }))
    expect(sorted.indexOf('Álvarez, Ana')).toBeLessThan(sorted.indexOf('Charles Babbage'))
  })

  it('treats the two spellings of a name as the same name', () => {
    // This is the part `sensitivity: 'base'` adds, and the previous test does
    // not prove: by default `Alvarez` sorts strictly before `Álvarez`, so a
    // book holding both interleaves them by accent. Comparing equal leaves
    // them in the order they arrived, which is the server's.
    const both = [
      contact({ displayName: 'Álvarez, Ana' }),
      contact({ displayName: 'Alvarez, Ana' })
    ]

    expect(names(visibleContacts(both, { sortKey: 'displayName', sortAsc: true }))).toEqual([
      'Álvarez, Ana',
      'Alvarez, Ana'
    ])
  })

  it('reverses on demand', () => {
    expect(names(visibleContacts(book, { sortKey: 'displayName', sortAsc: false }))).toEqual([
      'Charles Babbage',
      'Álvarez, Ana',
      'ada lovelace'
    ])
  })

  it('filters and sorts together', () => {
    const out = visibleContacts(book, { query: ' A ', sortKey: 'displayName', sortAsc: true })
    // Trimmed and lowercased by the function, so a stray space in the box does
    // not empty the list.
    expect(names(out)).toEqual(['ada lovelace', 'Álvarez, Ana', 'Charles Babbage'])
  })

  it('never sorts the array it was given', () => {
    // The store's own array is reactive and read by everything else; sorting it
    // in place reorders the list under the navigation panel too.
    const original = [...book]
    visibleContacts(book, { sortKey: 'displayName', sortAsc: true })
    expect(book).toEqual(original)
  })

  it('returns a copy even when nothing is filtered out', () => {
    const out = visibleContacts(book, { sortKey: 'displayName', sortAsc: true })
    expect(out).not.toBe(book)
  })

  it('has nothing to say about an empty book', () => {
    expect(visibleContacts([], { sortKey: 'email', sortAsc: true })).toEqual([])
  })
})

describe('the visible groups', () => {
  const groups = [contact({ displayName: 'Friends' }), contact({ displayName: 'Work' })]

  it('matches on the name alone, because a group has no email or phone', () => {
    expect(names(visibleGroups(groups, 'frie'))).toEqual(['Friends'])
  })

  it('hands back the same array when there is no search', () => {
    // Not a copy: nothing sorts this one, so there is nothing to protect
    // against and a copy per keystroke would be wasted.
    expect(visibleGroups(groups)).toBe(groups)
    expect(visibleGroups(groups, '  ')).toBe(groups)
  })
})
