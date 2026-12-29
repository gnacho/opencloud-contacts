// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import ContactListPane from './ContactListPane.vue'
import type { Contact } from '../types/contact'

/**
 * The list beside the contact sheet had its own private search filter, while
 * the main list had `matchesQuery`. Same question, two answers: a phone
 * number or a group found the contact in one box and not the other (#275).
 */

const contact = (over: Partial<Contact> = {}): Contact => ({
  uid: over.uid ?? 'u',
  displayName: 'Ada Lovelace',
  emails: [],
  phones: [],
  addresses: [],
  raw: '',
  ...over
})

const namesIn = (wrapper: ReturnType<typeof mountWithGettext>) =>
  wrapper.findAll('.list-pane-name').map((n) => n.text())

async function search(wrapper: ReturnType<typeof mountWithGettext>, q: string) {
  await wrapper.find('.list-pane-search').setValue(q)
}

const ada = contact({
  displayName: 'Ada Lovelace',
  title: 'Countess of Lovelace',
  phones: [{ value: '+34 600 123 456', type: 'cell' }],
  websites: [{ value: 'https://ada.example' }],
  categories: ['Pioneers']
})
const bea = contact({ uid: 'b', displayName: 'Bea' })

describe('ContactListPane search', () => {
  it('finds a contact by a phone number, like the main list does', async () => {
    const wrapper = mountWithGettext(ContactListPane, { contacts: [ada, bea], activeUid: 'u' })
    await search(wrapper, '600 123')

    expect(namesIn(wrapper)).toEqual(['Ada Lovelace'])
  })

  it('finds it by a group as well', async () => {
    const wrapper = mountWithGettext(ContactListPane, { contacts: [ada, bea], activeUid: 'u' })
    await search(wrapper, 'pioneers')

    expect(namesIn(wrapper)).toEqual(['Ada Lovelace'])
  })

  it('still leaves the group cards out of the search results', async () => {
    const friends = contact({ uid: 'g', displayName: 'Friends', kind: 'group' })
    const wrapper = mountWithGettext(ContactListPane, {
      contacts: [ada, bea, friends],
      activeUid: 'u'
    })
    await search(wrapper, 'friend')

    expect(namesIn(wrapper)).toEqual([])
  })
})
