import { describe, expect, it } from 'vitest'
import { mergeContacts } from './duplicates'
import { contactToVCard } from './vcard-builder'
import type { Contact } from '../types/contact'

function make(over: Partial<Contact>): Contact {
  return {
    uid: over.uid ?? 'x',
    displayName: over.displayName ?? 'Jane Doe',
    emails: [],
    phones: [],
    addresses: [],
    raw: '',
    ...over
  }
}

describe('mergeContacts - notes are concatenated, not discarded (issue #5)', () => {
  it('keeps every distinct note from the merged contacts', () => {
    const merged = mergeContacts([
      make({ uid: 'a', note: 'nota A' }),
      make({ uid: 'b', note: 'nota B distinta' })
    ])

    expect(merged.note).toContain('nota A')
    expect(merged.note).toContain('nota B distinta')
  })

  it('does not repeat identical notes', () => {
    const merged = mergeContacts([
      make({ uid: 'a', note: 'misma nota' }),
      make({ uid: 'b', note: 'misma nota' })
    ])

    expect(merged.note).toBe('misma nota')
  })

  it('keeps the note when the other contact has none', () => {
    const merged = mergeContacts([make({ uid: 'a', note: 'solo A' }), make({ uid: 'b' })])

    expect(merged.note).toBe('solo A')
  })

  it('keeps the first value for true scalar fields (unchanged behaviour)', () => {
    const merged = mergeContacts([
      make({ uid: 'a', title: 'Boss', birthday: '19900403' }),
      make({ uid: 'b', title: 'Worker', birthday: '19910505' })
    ])

    expect(merged.title).toBe('Boss')
    expect(merged.birthday).toBe('19900403')
  })
})

describe('mergeContacts - a merge must not drop what a save may not drop (issue #151)', () => {
  it('keeps the unmodelled properties of every merged card, not only the base', () => {
    const merged = mergeContacts([
      make({ uid: 'a', unrecognized: ['X-FROM-A:keep me'] }),
      make({ uid: 'b', unrecognized: ['X-FROM-B:and me'] })
    ])

    // The other cards are deleted from the server right after this result is
    // written, so anything not carried over here is gone for good.
    expect(merged.unrecognized).toEqual(['X-FROM-A:keep me', 'X-FROM-B:and me'])
  })

  it('writes a dropped property back out, which is the point of keeping it', () => {
    const merged = mergeContacts([
      make({ uid: 'a', unrecognized: ['X-FROM-A:keep me'] }),
      make({ uid: 'b', unrecognized: ['X-FROM-B:and me'] })
    ])

    expect(contactToVCard(merged)).toContain('X-FROM-B:and me')
  })

  it('does not write a property both cards carry twice', () => {
    const merged = mergeContacts([
      make({ uid: 'a', unrecognized: ['item1.X-ABLabel:work', 'X-ABShowAs:COMPANY'] }),
      make({ uid: 'b', unrecognized: ['item1.X-ABLabel:home', 'X-ABShowAs:COMPANY'] })
    ])

    // Deduplicated by exact line: the repeated property collapses, and the two
    // labels stay, each in the group of its own card.
    expect(merged.unrecognized).toEqual([
      'item1.X-ABLabel:work',
      'X-ABShowAs:COMPANY',
      'item1-2.X-ABLabel:home'
    ])
  })

  it('leaves the field unset when no card carried anything unmodelled', () => {
    const merged = mergeContacts([make({ uid: 'a' }), make({ uid: 'b' })])

    // Not an empty array: the builder tells the two apart and an empty ORG-less
    // card should not start carrying an empty list around.
    expect(merged.unrecognized).toBeUndefined()
  })

  it('does not take the company from one card and the department from another', () => {
    const merged = mergeContacts([
      make({ uid: 'a', organization: 'Analytical Engines' }),
      make({ uid: 'b', organization: 'Somewhere Else SL', department: 'Accounting' })
    ])

    // The merged card used to say Ada worked in Analytical Engines' Accounting
    // department. Accounting is the other employer's.
    expect(merged.organization).toBe('Analytical Engines')
    expect(merged.department).toBeUndefined()
    expect(contactToVCard(merged)).toContain('ORG:Analytical Engines')
    expect(contactToVCard(merged)).not.toContain('Accounting')
  })

  it('keeps every component of the ORG it did take', () => {
    const merged = mergeContacts([
      make({ uid: 'a' }),
      make({
        uid: 'b',
        organization: 'Analytical Engines',
        department: 'Research',
        orgUnits: ['Team Bernoulli']
      })
    ])

    expect(merged.organization).toBe('Analytical Engines')
    expect(merged.department).toBe('Research')
    expect(merged.orgUnits).toEqual(['Team Bernoulli'])
    expect(contactToVCard(merged)).toContain('ORG:Analytical Engines;Research;Team Bernoulli')
  })

  it('takes the ORG of a card that names a department and no company at all', () => {
    const merged = mergeContacts([
      make({ uid: 'a' }),
      make({ uid: 'b', department: 'Accounting' }),
      make({ uid: 'c', organization: 'Later SL' })
    ])

    // "Any part of ORG", not "has an organization": a card can carry a
    // department on its own, and the first card holding ORG is the one whose
    // ORG this is.
    expect(merged.department).toBe('Accounting')
    expect(merged.organization).toBeUndefined()
  })
})

describe('mergeContacts - a website keeps its own type and parameters (#268)', () => {
  it('deduplicates websites by value and carries the first entry whole', () => {
    const merged = mergeContacts([
      make({
        uid: 'a',
        websites: [{ value: 'https://ana.example', type: 'HOME', extraParams: ['X-KEEP=1'] }]
      }),
      make({
        uid: 'b',
        websites: [
          { value: 'https://ana.example', type: 'WORK' },
          { value: 'https://work.example', type: 'WORK' }
        ]
      })
    ])

    expect(merged.websites).toEqual([
      { value: 'https://ana.example', type: 'HOME', extraParams: ['X-KEEP=1'] },
      { value: 'https://work.example', type: 'WORK' }
    ])
  })
})

describe('mergeContacts - phones', () => {
  it('keeps every phone that has no digits', () => {
    const merged = mergeContacts([
      make({ uid: 'a', phones: [{ value: 'sip:ana' }, { value: 'sip:ana' }] }),
      make({ uid: 'b', phones: [{ value: 'sip:work' }] })
    ])
    expect(merged.phones.map((p) => p.value)).toEqual(['sip:ana', 'sip:work'])
  })
})

describe('mergeContacts - Apple labels', () => {
  const apple = (uid: string, phone: string, label: string) =>
    make({
      uid,
      phones: [{ value: phone, group: 'item1' }],
      unrecognized: [`item1.X-ABLabel:${label}`]
    })

  it('leaves each label on the phone of its own card', () => {
    const merged = mergeContacts([apple('a', '111', 'Boat'), apple('b', '222', 'Club')])
    expect(merged.phones.map((p) => p.group)).toEqual(['item1', 'item1-2'])
    expect(merged.unrecognized).toEqual(['item1.X-ABLabel:Boat', 'item1-2.X-ABLabel:Club'])
  })

  it('keeps one label when both cards hold the same phone', () => {
    const merged = mergeContacts([apple('a', '111', 'Boat'), apple('b', '111', 'Boat')])
    expect(merged.phones).toHaveLength(1)
    expect(merged.unrecognized).toEqual(['item1.X-ABLabel:Boat'])
  })
})
