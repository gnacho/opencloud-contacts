// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mountWithGettext } from '../test-utils/mount'
import type { Contact } from '../types/contact'

/**
 * This page answers one question - how many people are in each group - and it
 * used to answer it wrong. It filtered out every member the store could not
 * resolve and then printed `members.length`, so a card with four members read
 * "1 person" and the other three left no trace on the screen (#223).
 *
 * Mounted for real: the count and the names come out of a computed that reads
 * the store, and the whole point is what reaches the page, not what the
 * computed returns.
 */

const push = vi.fn()

vi.mock('@opencloud-eu/web-pkg', () => ({
  useRouter: () => ({ push })
}))

vi.mock('../composables/useCardDAV', async () => {
  const { ref } = await import('vue')
  return {
    useCardDAV: () => ({
      loading: ref(false),
      loadContacts: vi.fn(() => Promise.resolve([]))
    })
  }
})

const { default: GroupsView } = await import('./GroupsView.vue')
const { useContactStore } = await import('../composables/useContactStore')

function person(uid: string, displayName: string, email?: string): Contact {
  return {
    uid,
    displayName,
    emails: email ? [{ value: email }] : [],
    phones: [],
    addresses: [],
    raw: ''
  } as unknown as Contact
}

function groupCard(members: string[]): Contact {
  return {
    uid: 'g-1',
    displayName: 'Amigos',
    kind: 'group',
    members,
    emails: [],
    phones: [],
    addresses: [],
    raw: ''
  } as unknown as Contact
}

async function mountWith(contacts: Contact[]) {
  useContactStore().setContacts(contacts)
  const wrapper = mountWithGettext(GroupsView)
  await flushPromises()
  return wrapper
}

const countOf = (w: ReturnType<typeof mountWithGettext>) => w.find('.groups-count').text()
const namesOf = (w: ReturnType<typeof mountWithGettext>) => w.find('.groups-names').text()

beforeEach(() => {
  push.mockClear()
  useContactStore().setContacts([])
})

describe('GroupsView - how many people a group card has (issue #223)', () => {
  it('counts a member whose contact is not in the book', async () => {
    // Deleted, or living in a book this page has not loaded. Dropping it made
    // the page disagree with the card, with the contact's own groups section
    // and with the group's detail view, all three of which show the bare uid.
    const wrapper = await mountWith([
      person('ana-1', 'Ana'),
      groupCard(['urn:uuid:ana-1', 'urn:uuid:gone-9'])
    ])

    expect(countOf(wrapper)).toBe('2 people')
    expect(namesOf(wrapper)).toBe('Ana, gone-9')
  })

  it('names a member addressed by mailto: instead of printing the URI', async () => {
    // RFC 6350 §6.6.5 gives mailto: as one of its own examples for MEMBER, and
    // the contact is right there in the book under that address.
    const wrapper = await mountWith([
      person('luis-1', 'Luis', 'luis@example.org'),
      groupCard(['mailto:LUIS@example.org'])
    ])

    expect(countOf(wrapper)).toBe('1 person')
    expect(namesOf(wrapper)).toBe('Luis')
  })

  it('still counts a mailto: member that matches nobody', async () => {
    const wrapper = await mountWith([
      person('luis-1', 'Luis', 'luis@example.org'),
      groupCard(['mailto:nadie@example.org'])
    ])

    expect(countOf(wrapper)).toBe('1 person')
    expect(namesOf(wrapper)).toBe('mailto:nadie@example.org')
  })

  it('marks the face of a member it cannot name', async () => {
    // The initials of a bare uid are noise, so that face reads as a gap. The
    // alternative - leaving the face out - would put the faces and the count at
    // odds again.
    const wrapper = await mountWith([
      person('ana-1', 'Ana'),
      groupCard(['urn:uuid:ana-1', 'urn:uuid:gone-9'])
    ])

    const faces = wrapper.findAll('.groups-face')
    expect(faces).toHaveLength(2)
    // The resolved one keeps its initials: asserting only the '?' let a
    // version that printed '?' on every face pass.
    expect(faces[0].text()).toBe('AN')
    expect(faces[0].classes()).not.toContain('groups-face-unknown')
    expect(faces[1].text()).toBe('?')
    expect(faces[1].classes()).toContain('groups-face-unknown')
  })

  it('leaves a group with every member resolved exactly as it was', async () => {
    const wrapper = await mountWith([
      person('ana-1', 'Ana'),
      person('luis-1', 'Luis'),
      groupCard(['urn:uuid:ana-1', 'urn:uuid:luis-1'])
    ])

    expect(countOf(wrapper)).toBe('2 people')
    expect(namesOf(wrapper)).toBe('Ana, Luis')
    expect(wrapper.findAll('.groups-face-unknown')).toHaveLength(0)
  })

  it('counts the people of a CATEGORIES group, which has no members to resolve', async () => {
    // The other shape this page shows: the group is a word on each contact, so
    // there is nothing to resolve and nothing was ever dropped.
    const ana = person('ana-1', 'Ana')
    ;(ana as Contact).categories = ['Trabajo']
    const wrapper = await mountWith([ana])

    expect(countOf(wrapper)).toBe('1 person')
    expect(namesOf(wrapper)).toBe('Ana')
  })
})
