// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { mountWithGettext } from '../test-utils/mount'
import { useContactStore } from '../composables/useContactStore'
import type { Contact } from '../types/contact'

/**
 * The detail view had no test at all, and the gap is what let issue #90
 * through: the group card's Delete button was wired to `confirmDelete()`, the
 * function the confirmation dialog calls on `@confirm`, so it issued the
 * CardDAV DELETE on the first click while the contact card two hundred lines
 * below asked first. The name is what hid it - `confirmDelete` reads as "ask,
 * then delete" and was only the second half - so these tests are about the
 * question being asked, not about the deletion working.
 *
 * Mounted for real: an assertion that the template contains
 * `showDeleteConfirm = true` would prove the attribute was typed, not that a
 * click opens a dialog and that nothing is deleted until it is confirmed.
 */

const push = vi.fn()
const deleteContactEntry = vi.fn(() => Promise.resolve())
const loadContacts = vi.fn(() => Promise.resolve())

vi.mock('@opencloud-eu/web-pkg', () => ({
  // `route.value.path` is watched to keep the shown contact in step with
  // browser navigation, so this has to be a ref.
  useRoute: () => ref({ path: '/contacts/contact/g1' }),
  useRouter: () => ({ push }),
  useUserStore: () => ({ user: { id: 'u-1' } })
}))

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({ deleteContactEntry, loadContacts, loading: ref(false) })
}))

// The relationship panel talks to the optional prm module and would try to
// reach it on mount. What it renders is not the subject here.
vi.mock('../components/PRMPanel.vue', () => ({
  default: { name: 'PRMPanel', template: '<div class="prm-panel-stub" />' }
}))

const { default: ContactDetailView } = await import('./ContactDetailView.vue')

const store = useContactStore()

function contact(uid: string, over: Partial<Contact> = {}): Contact {
  return {
    uid,
    href: `/carddav/u-1/contacts/${uid}.vcf`,
    etag: `"etag-${uid}"`,
    displayName: uid,
    emails: [],
    phones: [],
    addresses: [],
    raw: '',
    ...over
  }
}

const group = contact('g1', {
  displayName: 'Friends',
  kind: 'group',
  members: ['urn:uuid:a', 'urn:uuid:b']
})

beforeEach(() => {
  push.mockClear()
  deleteContactEntry.mockClear()
  deleteContactEntry.mockResolvedValue(undefined)
  // The first uid comes from the address bar, not from the route object.
  Object.defineProperty(window, 'location', {
    value: new URL('http://localhost:3000/contacts/contact/g1') as unknown as Location,
    writable: true
  })
  store.setContacts([group, contact('a', { displayName: 'Ana' })])
  store.setNavigationList([])
})

const deleteButton = (wrapper: ReturnType<typeof mountWithGettext>) =>
  wrapper.findAll('.bcard-toolbar button').find((b) => b.text().includes('Delete'))!

describe('ContactDetailView - deleting a group', () => {
  it('asks before deleting, instead of deleting on the first click', async () => {
    const wrapper = mountWithGettext(ContactDetailView)

    await deleteButton(wrapper).trigger('click')

    // The whole point: the request has not gone out yet.
    expect(deleteContactEntry).not.toHaveBeenCalled()
    expect(wrapper.find('.oc-modal').exists()).toBe(true)
  })

  it('names the group and keeps its members out of it', async () => {
    const wrapper = mountWithGettext(ContactDetailView)
    await deleteButton(wrapper).trigger('click')

    const dialog = wrapper.find('.oc-modal')
    expect(dialog.find('.oc-modal-title-text').text()).toBe('Delete group')
    expect(dialog.text()).toContain('Delete the group "Friends"?')
    // The reassurance used to sit under the button, which is where you print
    // something the reader can still act on. Now it is in the dialog.
    expect(dialog.find('.group-delete-note').text()).toContain(
      'Deleting this group does not delete its members.'
    )
  })

  it('deletes once the dialog is confirmed', async () => {
    const wrapper = mountWithGettext(ContactDetailView)
    await deleteButton(wrapper).trigger('click')

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')

    expect(deleteContactEntry).toHaveBeenCalledWith('/carddav/u-1/contacts/g1.vcf', '"etag-g1"')
  })

  it('deletes nothing when the dialog is cancelled', async () => {
    const wrapper = mountWithGettext(ContactDetailView)
    await deleteButton(wrapper).trigger('click')

    await wrapper.find('.oc-modal-body-actions-cancel').trigger('click')

    expect(deleteContactEntry).not.toHaveBeenCalled()
    expect(wrapper.find('.oc-modal').exists()).toBe(false)
  })
})

describe('ContactDetailView - deleting a contact', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'location', {
      value: new URL('http://localhost:3000/contacts/contact/a') as unknown as Location,
      writable: true
    })
  })

  it('keeps the wording it had, group text and all out of the way', async () => {
    const wrapper = mountWithGettext(ContactDetailView)
    await deleteButton(wrapper).trigger('click')

    const dialog = wrapper.find('.oc-modal')
    expect(dialog.find('.oc-modal-title-text').text()).toBe('Delete contact')
    expect(dialog.text()).toContain('Delete "Ana"?')
    // A person has no members, so the note must not follow the dialog around.
    expect(dialog.find('.group-delete-note').exists()).toBe(false)
  })
})
