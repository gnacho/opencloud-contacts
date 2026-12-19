// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import ContactGroupsSection from './ContactGroupsSection.vue'
import { useContactStore } from '../composables/useContactStore'
import type { Contact } from '../types/contact'

/**
 * The `KIND:group` cards above the list.
 *
 * Worth its own component because a group is the one card in the book that is
 * not a person, and the interesting case is a member that does not resolve:
 * groups travel between address books and between servers, and a MEMBER can
 * name a card that is not here.
 */

const contact = (uid: string, over: Partial<Contact> = {}): Contact =>
  ({
    uid,
    displayName: uid,
    emails: [],
    phones: [],
    addresses: [],
    raw: '',
    ...over
  }) as Contact

const store = useContactStore()

beforeEach(() => {
  store.setContacts([
    contact('ada', { displayName: 'Ada Lovelace' }),
    contact('charles', { displayName: 'Charles Babbage' })
  ])
})

const group = (over: Partial<Contact> = {}): Contact =>
  contact('g1', { displayName: 'Pioneers', kind: 'group', members: ['ada'], ...over })

const mountSection = (groups: Contact[]) => mountWithGettext(ContactGroupsSection, { groups })

describe('ContactGroupsSection', () => {
  it('names the section and badges each card as a group', () => {
    const wrapper = mountSection([group()])

    expect(wrapper.find('.groups-title').text()).toBe('Groups')
    expect(wrapper.find('section').attributes('aria-label')).toBe('Groups')
    // The badge is what stops a group being read as a person with a strange
    // name, since it sits in the same visual language as the rest.
    expect(wrapper.find('.contact-badge').text()).toBe('Group')
  })

  it('opens the group itself when its name is clicked', async () => {
    const g = group()
    const wrapper = mountSection([g])
    await wrapper.find('.group-name').trigger('click')

    expect(wrapper.emitted('open')).toEqual([[g]])
  })

  it('shows a member that resolves by name, and opens it on a click', async () => {
    const wrapper = mountSection([group({ members: ['ada'] })])
    const link = wrapper.find('.group-member-link')

    expect(link.text()).toBe('Ada Lovelace')
    await link.trigger('click')
    expect((wrapper.emitted('open') as Contact[][])[0][0].uid).toBe('ada')
  })

  it('shows the bare uid of a member that is not in the book', () => {
    // A MEMBER can name a card in another address book or one that has been
    // deleted. Dropping it would silently shrink the group; showing the uid
    // keeps the fact visible, and there is nothing to open.
    const wrapper = mountSection([group({ members: ['urn:uuid:ghost'] })])

    expect(wrapper.find('.group-member-unknown').text()).toBe('ghost')
    expect(wrapper.find('.group-member-link').exists()).toBe(false)
  })

  it('strips the urn:uuid: prefix a server adds, when resolving and showing', () => {
    // CardDAV servers write MEMBER as `urn:uuid:<uid>` while the card's own UID
    // has no prefix, so a literal comparison never matches.
    const wrapper = mountSection([group({ members: ['urn:uuid:ada'] })])

    expect(wrapper.find('.group-member-link').text()).toBe('Ada Lovelace')
  })

  it('separates members with commas, and puts none after the last', () => {
    const wrapper = mountSection([group({ members: ['ada', 'charles'] })])
    const text = wrapper.find('.group-members').text()

    expect(wrapper.findAll('.group-member-sep')).toHaveLength(1)
    // The comma has to touch the name before it. A newline in the template
    // becomes a text node, which the browser renders as a space, and the list
    // then reads "Ada Lovelace , Charles Babbage". The whitespace after the
    // comma is the run the browser collapses into the single space the
    // sentence wants, so it is normalised here rather than removed.
    expect(text).toMatch(/^Ada Lovelace,\s+Charles Babbage$/)
    expect(text).not.toContain(' ,')
  })

  it('renders a group with no members without trailing punctuation', () => {
    const wrapper = mountSection([group({ members: [] })])

    expect(wrapper.find('.group-members').text()).toBe('')
    expect(wrapper.findAll('.group-member-sep')).toHaveLength(0)
  })

  it('lists several groups', () => {
    const wrapper = mountSection([group(), group({ uid: 'g2', displayName: 'Family' })])

    expect(wrapper.findAll('.group-item')).toHaveLength(2)
  })
})
