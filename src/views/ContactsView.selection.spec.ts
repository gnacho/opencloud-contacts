// @vitest-environment jsdom
//
// Kept apart from ContactsView.spec.ts: that file asserts the a11y contract of
// a row with a minimal CardDAV mock, this one drives selection and bulk delete
// and needs the composable swappable per test. Two module mocks of the same
// path cannot coexist in one file.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { flushPromises } from '@vue/test-utils'

import { mountWithGettext } from '../test-utils/mount'
import { useContactStore } from '../composables/useContactStore'
import type { Contact } from '../types/contact'

// The view needs the host's router and user/auth stores, and its CardDAV
// composable talks to the network, so both are replaced. The contact store is
// real: tests drive it through setContacts and read back the shared state.
vi.mock('@opencloud-eu/web-pkg', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useUserStore: () => ({ user: { id: 'user-1' } }),
  useAuthStore: () => ({ accessToken: 'token' })
}))

const carddav = vi.hoisted(() => ({ impl: null as unknown as Record<string, unknown> }))
vi.mock('../composables/useCardDAV', () => ({ useCardDAV: () => carddav.impl }))

const ContactsView = (await import('./ContactsView.vue')).default
const store = useContactStore()

function person(uid: string, over: Partial<Contact> = {}): Contact {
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

function fakeCardDAV(over: Record<string, unknown> = {}) {
  return {
    loading: ref<boolean>(false),
    error: ref<string | null>(null),
    loadContacts: vi.fn(),
    updateContactsBatch: vi.fn(),
    deleteAllContacts: vi.fn(),
    deleteContactsBatch: vi.fn(),
    discardAppTokens: vi.fn(),
    // The address-book picker is rendered during setup, so these have to be
    // refs: the template reads `.length` and the view dies at mount otherwise.
    addressBooks: ref<{ href: string; displayName: string }[]>([]),
    defaultBook: ref<{ href: string; displayName: string } | null>(null),
    setDefaultBook: vi.fn(),
    ...over
  }
}

beforeEach(() => {
  carddav.impl = fakeCardDAV()
  store.setContacts([])
  store.setNavigationList([])
})

const mountView = () => mountWithGettext(ContactsView)

describe('ContactsView - group cards', () => {
  it('lists people and keeps group cards in their own section', () => {
    store.setContacts([
      person('a', { displayName: 'Ana' }),
      person('b', { displayName: 'Bea' }),
      person('g', { displayName: 'Friends', kind: 'group', members: ['urn:uuid:a'] })
    ])
    const wrapper = mountView()

    expect(wrapper.findAll('.contact-row .contact-name').map((n) => n.text())).toEqual([
      'Ana',
      'Bea'
    ])

    const section = wrapper.find('.groups-section')
    expect(section.exists()).toBe(true)
    expect(section.find('.group-name').text()).toBe('Friends')
    expect(section.find('.group-member-link').text()).toBe('Ana')
  })

  it('shows an unresolvable member by its bare uid', () => {
    store.setContacts([
      person('g', { displayName: 'Friends', kind: 'group', members: ['urn:uuid:ghost'] })
    ])
    const wrapper = mountView()

    expect(wrapper.find('.group-member-link').exists()).toBe(false)
    expect(wrapper.find('.group-member-unknown').text()).toBe('ghost')
  })
})

describe('ContactsView - multi-select', () => {
  it('toggles a contact into the selection and shows the count', async () => {
    store.setContacts([person('a', { displayName: 'Ana' }), person('b', { displayName: 'Bea' })])
    const wrapper = mountView()

    await wrapper.findAll('.contact-row input[type="checkbox"]')[0].trigger('click')

    expect(wrapper.find('.selection-bar').exists()).toBe(true)
    expect(wrapper.find('.selection-count').text()).toContain('1 contact selected')
  })

  it('selects a range on shift+click over the visible list', async () => {
    store.setContacts([person('a'), person('b'), person('c'), person('d')])
    const wrapper = mountView()
    const checkboxes = wrapper.findAll('.contact-row input[type="checkbox"]')

    await checkboxes[0].trigger('click')
    await checkboxes[2].trigger('click', { shiftKey: true })

    expect(wrapper.find('.selection-count').text()).toContain('3 contacts selected')
  })

  it('selects all people with the header checkbox, but not group cards', async () => {
    store.setContacts([
      person('a'),
      person('b'),
      person('g', { displayName: 'Friends', kind: 'group', members: [] })
    ])
    const wrapper = mountView()

    await wrapper.find('.select-all-checkbox').trigger('change')

    expect(wrapper.find('.selection-count').text()).toContain('2 contacts selected')
  })

  it('clears the selection when the search filter changes', async () => {
    store.setContacts([person('a', { displayName: 'Ana' }), person('b', { displayName: 'Bea' })])
    const wrapper = mountView()

    await wrapper.find('.select-all-checkbox').trigger('change')
    expect(wrapper.find('.selection-bar').exists()).toBe(true)

    await wrapper.find('.oc-search-bar').setValue('Ana')

    expect(wrapper.find('.selection-bar').exists()).toBe(false)
  })
})

describe('ContactsView - bulk delete', () => {
  it('deletes the selected contacts and removes them from the store', async () => {
    const impl = carddav.impl as ReturnType<typeof fakeCardDAV>
    impl.deleteContactsBatch = vi
      .fn()
      .mockResolvedValue([
        { href: '/carddav/u-1/contacts/a.vcf' },
        { href: '/carddav/u-1/contacts/b.vcf' }
      ])

    store.setContacts([person('a', { displayName: 'Ana' }), person('b', { displayName: 'Bea' })])
    const wrapper = mountView()

    await wrapper.find('.select-all-checkbox').trigger('change')
    const deleteButton = wrapper
      .findAll('.selection-bar button')
      .find((b) => b.text().includes('Delete'))
    await deleteButton!.trigger('click')

    expect(wrapper.find('.oc-modal').exists()).toBe(true)
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await flushPromises()

    const items = (impl.deleteContactsBatch as ReturnType<typeof vi.fn>).mock.calls[0][0]
    expect(items.map((i: { href: string }) => i.href)).toEqual([
      '/carddav/u-1/contacts/a.vcf',
      '/carddav/u-1/contacts/b.vcf'
    ])
    expect(store.contacts.value).toHaveLength(0)
    expect(wrapper.find('.selection-bar').exists()).toBe(false)
  })

  it('keeps the failures selected and reports them', async () => {
    const impl = carddav.impl as ReturnType<typeof fakeCardDAV>
    impl.deleteContactsBatch = vi
      .fn()
      .mockResolvedValue([
        { href: '/carddav/u-1/contacts/a.vcf' },
        { href: '/carddav/u-1/contacts/b.vcf', error: 'DELETE failed: 500' }
      ])

    store.setContacts([person('a', { displayName: 'Ana' }), person('b', { displayName: 'Bea' })])
    const wrapper = mountView()

    await wrapper.find('.select-all-checkbox').trigger('change')
    await wrapper
      .findAll('.selection-bar button')
      .find((b) => b.text().includes('Delete'))!
      .trigger('click')
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await flushPromises()

    // The succeeded one is gone, the failed one is still there and still selected.
    expect(store.contacts.value.map((c) => c.uid)).toEqual(['b'])
    expect(wrapper.find('.selection-count').text()).toContain('1 contact selected')
    // The error is reported and the dialog stays open.
    expect(wrapper.find('.oc-modal').exists()).toBe(true)
    expect(wrapper.find('.delete-error').text()).toContain('1 contact(s) could not be deleted')
  })
})

describe('ContactsView - bulk group', () => {
  it('proposes no group name, so the action cannot be taken by inaction', () => {
    // The input used to start at $gettext('All'), which made the button live
    // on arrival and wrote CATEGORIES:Todos on a Spanish install and
    // CATEGORIES:All on an English one. A group name is data: it travels in
    // the vCard to every other client, so it is not the interface's to invent.
    store.setContacts([person('a'), person('b')])
    const wrapper = mountView()

    const input = wrapper.find('.bulk-group-input')
    expect(input.exists()).toBe(true)
    expect((input.element as HTMLInputElement).value).toBe('')

    const button = wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-label') === 'Set group for contacts without group')
    expect(button?.attributes('disabled')).toBeDefined()
  })
})
