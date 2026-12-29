import { describe, it, expect } from 'vitest'
import {
  contactSortValue,
  contactsInBook,
  inBook,
  matchesQuery,
  visibleContacts,
  visibleGroups
} from './contact-list'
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
    title: 'Countess of Lovelace',
    organization: 'Analytical Engines',
    emails: [{ value: 'ada@engines.test', type: 'work' }],
    phones: [{ value: '+34 600 123 456', type: 'cell' }],
    websites: [{ value: 'https://ada.example' }],
    categories: ['Pioneers']
  } as Partial<Contact>)

  it('looks at every field the list can show, not just the name', () => {
    for (const q of [
      'lovelace',
      'countess',
      'analytical',
      'engines.test',
      '600 123',
      'ada.example',
      'pioneers'
    ]) {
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

  it('orders by the column it was asked for, not always by name', () => {
    // The sort key is read once per card now rather than once per comparison,
    // and reading the wrong one is a mistake no test about names can see.
    const list = [
      contact({ displayName: 'Ada', organization: 'Zebra Ltd' }),
      contact({ displayName: 'Zoe', organization: 'Acme' })
    ]

    expect(
      visibleContacts(list, { sortKey: 'organization', sortAsc: true }).map((c) => c.displayName)
    ).toEqual(['Zoe', 'Ada'])
  })

  it('keeps cards with the same key in the order they came', () => {
    // What makes the previous test mean anything: comparing equal only
    // preserves the server's order if the sort is stable, and the list is
    // decorated and undecorated on the way through.
    const list = [
      contact({ displayName: 'Alvarez, Ana', uid: 'first' }),
      contact({ displayName: 'Álvarez, Ana', uid: 'second' }),
      contact({ displayName: 'ALVAREZ, ANA', uid: 'third' })
    ]

    expect(
      visibleContacts(list, { sortKey: 'displayName', sortAsc: true }).map((c) => c.uid)
    ).toEqual(['first', 'second', 'third'])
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

describe('which address book a contact is in', () => {
  const inWork = contact({
    displayName: 'Ada',
    href: 'https://cloud.test/carddav/u-1/work/ada.vcf'
  })

  it('reads the book off the href, which is where it is recorded', () => {
    expect(inBook(inWork, '/carddav/u-1/work/')).toBe(true)
    expect(inBook(inWork, '/carddav/u-1/personal/')).toBe(false)
  })

  it('does not take a book for one whose name it starts with', () => {
    // "work" is a prefix of "work-archive", so a startsWith on the collection
    // path puts the archive inside the book it is an archive of, and a move
    // between the two would look like a move to where the contact already is.
    const archived = contact({
      displayName: 'Ada',
      href: 'https://cloud.test/carddav/u-1/work-archive/ada.vcf'
    })

    expect(inBook(archived, '/carddav/u-1/work/')).toBe(false)
    expect(inBook(inWork, '/carddav/u-1/work-archive/')).toBe(false)
  })

  it('does not take a card under a sub-collection for one in the book above', () => {
    // The case that separates comparing the path from searching for it. A
    // trailing-slash prefix test, or an `includes`, says yes here: the book's
    // path really is inside this href. The card is not in that book, though,
    // and a move would write it to the parent and delete it from the child.
    const nested = contact({
      displayName: 'Ada',
      href: 'https://cloud.test/carddav/u-1/work/2024/ada.vcf'
    })

    expect(inBook(nested, '/carddav/u-1/work/')).toBe(false)
    expect(inBook(nested, '/carddav/u-1/work/2024/')).toBe(true)
  })

  it('puts a contact that was never stored in no book rather than in all', () => {
    // A card being created has no href yet. Treating it as "matches every
    // book" would make it appear in each tab in turn.
    expect(inBook(contact({ displayName: 'Draft' }), '/carddav/u-1/work/')).toBe(false)
  })
})

describe('filtering the list by address book', () => {
  const work = contact({ displayName: 'Ada', href: '/carddav/u-1/work/ada.vcf' })
  const home = contact({ displayName: 'Charles', href: '/carddav/u-1/home/charles.vcf' })
  const book = [work, home]

  it('keeps only the contacts of the named book', () => {
    expect(names(contactsInBook(book, '/carddav/u-1/work/'))).toEqual(['Ada'])
  })

  it('treats the empty string as every book, which is how the view starts', () => {
    expect(names(contactsInBook(book, ''))).toEqual(['Ada', 'Charles'])
  })

  it('hands back the same array when nothing is filtered', () => {
    // The list is the whole address book and this runs on every keystroke of
    // the search box, so copying it to filter nothing out is work for nothing.
    expect(contactsInBook(book, '')).toBe(book)
  })

  it('answers with an empty list for a book with nothing in it', () => {
    expect(contactsInBook(book, '/carddav/u-1/empty/')).toEqual([])
  })
})
