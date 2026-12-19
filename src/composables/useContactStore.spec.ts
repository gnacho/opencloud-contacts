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
})
