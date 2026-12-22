import { beforeEach, describe, expect, it } from 'vitest'
import { useContactStore } from './useContactStore'
import type { Contact } from '../types/contact'

function contact(uid: string, over: Partial<Contact> = {}): Contact {
  return {
    uid,
    href: `/carddav/u-1/contacts/${uid}.vcf`,
    displayName: uid,
    emails: [],
    phones: [],
    addresses: [],
    raw: '',
    ...over
  }
}

const store = useContactStore()

beforeEach(() => {
  store.setContacts([])
  store.setNavigationList([])
})

describe('useContactStore', () => {
  it('splits people from group cards', () => {
    store.setContacts([
      contact('a', { displayName: 'Ana' }),
      contact('b', { displayName: 'Bea' }),
      contact('g', { displayName: 'Friends', kind: 'group' })
    ])

    expect(store.people.value.map((c) => c.uid)).toEqual(['a', 'b'])
    expect(store.groups.value.map((c) => c.uid)).toEqual(['g'])
  })

  it('strips the urn:uuid prefix from a MEMBER value', () => {
    expect(store.memberUid('urn:uuid:a')).toBe('a')
    expect(store.memberUid('urn:uuid:11111111-1111-1111-1111-111111111111')).toBe(
      '11111111-1111-1111-1111-111111111111'
    )
  })

  it('resolves a MEMBER value to the loaded contact it names', () => {
    store.setContacts([contact('a', { displayName: 'Ana' }), contact('b', { displayName: 'Bea' })])

    expect(store.resolveMember('urn:uuid:a')?.displayName).toBe('Ana')
    expect(store.resolveMember('urn:uuid:missing')).toBeUndefined()
  })

  /**
   * RFC 6350 §6.6.5 makes a MEMBER value a URI and gives `mailto:` as one of
   * its own examples. Only `urn:uuid:` was understood, so such a member showed
   * as a URI with the contact it names sitting in the same book (#223).
   */
  describe('a MEMBER addressed by mailto: (issue #223)', () => {
    beforeEach(() => {
      store.setContacts([
        contact('a', { displayName: 'Ana', emails: [{ value: 'ana@example.org' }] }),
        contact('b', { displayName: 'Bea', emails: [{ value: ' BEA@example.org ' }] })
      ])
    })

    it('finds the contact with that address', () => {
      expect(store.resolveMember('mailto:ana@example.org')?.displayName).toBe('Ana')
    })

    it('ignores the case of the scheme and of the address', () => {
      // A domain is case-insensitive and a mailbox is in practice; the scheme
      // is by RFC 3986 §3.1.
      expect(store.resolveMember('MAILTO:ANA@EXAMPLE.ORG')?.displayName).toBe('Ana')
    })

    it('matches an address the card stored with spaces around it', () => {
      expect(store.resolveMember('mailto:bea@example.org')?.displayName).toBe('Bea')
    })

    it('resolves to nothing when no card has that address', () => {
      // The caller shows the raw value rather than dropping the member.
      expect(store.resolveMember('mailto:nadie@example.org')).toBeUndefined()
    })

    it('does not read a mailto: value as a uid', () => {
      store.setContacts([contact('mailto:ana@example.org', { displayName: 'Trampa' })])

      expect(store.resolveMember('mailto:ana@example.org')).toBeUndefined()
    })
  })
})
