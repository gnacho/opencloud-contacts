// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref, nextTick } from 'vue'
import { mountWithGettext } from '../test-utils/mount'
import { useContactStore } from '../composables/useContactStore'
import type { Contact } from '../types/contact'
import { version as appVersion } from '../../package.json'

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

// The route, as the router would hand it over: `/contact/:uid` is declared by
// this app, so `params.uid` is already parsed and decoded. The view used to
// seed itself from `window.location.pathname` instead, which is why these
// tests used to pick a contact by rewriting the address bar.
const route = ref({ path: '/contacts/contact/g1', params: { uid: 'g1' } })

/** Navigate, the way the router does: one route object, params and all. */
function goTo(uid: string) {
  route.value = { path: `/contacts/contact/${uid}`, params: { uid } }
}

vi.mock('@opencloud-eu/web-pkg', () => ({
  // Watched to keep the shown contact in step with browser navigation, so this
  // has to be a ref.
  useRoute: () => route,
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
  goTo('g1')
  store.setContacts([group, contact('a', { displayName: 'Ana' })])
  store.setNavigationList([])
})

const deleteButton = (wrapper: ReturnType<typeof mountWithGettext>) =>
  wrapper
    .findAll('.detail-actions button')
    .find((b) => b.text().includes('Delete') || b.attributes('aria-label') === 'Delete')!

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
    goTo('a')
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

// ---------------------------------------------------------------------------
// Issue #59: which contact is on screen came from `window.location.pathname` on
// the first render and from the router on every later one. Two sources for one
// fact, and the address bar is the one that is stale inside a client-side
// navigation.
// ---------------------------------------------------------------------------

describe('ContactDetailView - the footer', () => {
  it('reports the version and credits nobody', () => {
    // Issue #137: the same credit line as the list view, so it was on screen
    // whatever the user was doing. See ContactsView.spec.ts for why the version
    // stays and the credit does not.
    goTo('a')
    const footer = mountWithGettext(ContactDetailView).find('.contacts-footer')

    expect(footer.text()).toBe(`Contacts v${appVersion}`)
    expect(footer.findAll('a')).toHaveLength(0)
    expect(footer.text()).not.toContain('©')
  })
})

describe('ContactDetailView - which contact it shows', () => {
  it('takes the uid from the route parameter the router already parsed', () => {
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)

    expect(wrapper.text()).toContain('Ana')
  })

  it('follows a navigation that only the router knows about', async () => {
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)
    expect(wrapper.text()).toContain('Ana')

    // No `window.location` anywhere: this is what a click on a related contact
    // does, and the address bar of a jsdom test never changes for it.
    goTo('g1')
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('Friends')
  })

  it('still finds the uid in the path when the host hands over no parameter', () => {
    // A route the host has not matched against this app's own records yet. The
    // path is part of the same object, so this costs nothing and beats an
    // empty page.
    route.value = { path: '/contacts/contact/a', params: {} as { uid: string } }
    const wrapper = mountWithGettext(ContactDetailView)

    expect(wrapper.text()).toContain('Ana')
  })

  it('decodes a uid that had to be escaped in the path', () => {
    store.setContacts([contact('urn:uuid:7f/1', { displayName: 'Escaped' })])
    route.value = {
      path: '/contacts/contact/urn%3Auuid%3A7f%2F1',
      params: {} as { uid: string }
    }
    const wrapper = mountWithGettext(ContactDetailView)

    expect(wrapper.text()).toContain('Escaped')
  })

  it('keeps the last contact on screen while navigating away to the list', async () => {
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)

    route.value = { path: '/contacts/list', params: {} as { uid: string } }
    await wrapper.vm.$nextTick()

    // Blanking the card mid-transition would flash an empty page on the way
    // out, which is why this is a guarded ref and not a computed.
    expect(wrapper.text()).toContain('Ana')
  })
})

describe('ContactDetailView - calling a number', () => {
  /** Show one contact holding exactly these phone numbers. */
  function showPhones(...numbers: string[]) {
    store.setContacts([
      contact('p1', {
        displayName: 'Ada',
        phones: numbers.map((value) => ({ value, type: 'work' }))
      })
    ])
    goTo('p1')
    return mountWithGettext(ContactDetailView)
  }

  const callButton = (wrapper: ReturnType<typeof mountWithGettext>) =>
    wrapper.findAll('.detail-actions button').find((b) => b.text().includes('Call'))

  it('offers the Call button for a number that can be dialled', () => {
    expect(callButton(showPhones('+34 600 123 456'))).toBeDefined()
  })

  it('leaves it out for a number that cannot, rather than doing nothing', () => {
    // `telHref` returns null for a number written with letters, see #104. The
    // button used to appear whenever the card held any phone at all, and
    // pressing it navigated to `tel:1-800-FLOWERS`, which matches no rule in
    // the RFC 3966 grammar. Whatever a dialler makes of that, the one thing it
    // cannot do is call the number, so there is nothing to offer.
    expect(callButton(showPhones('1-800-FLOWERS'))).toBeUndefined()
  })

  it('leaves it out for a card with no phone at all', () => {
    expect(callButton(showPhones())).toBeUndefined()
  })

  it('links the row of a number that can be dialled', () => {
    const row = showPhones('+34 600 123 456').find('.detail-row--link[href^="tel:"]')

    expect(row.exists()).toBe(true)
    expect(row.attributes('href')).toBe('tel:+34600123456')
  })

  it('still shows the row of one that cannot, without linking it', () => {
    // Dropping the row would hide a number the card really holds; the point is
    // only that it does not claim to dial it.
    const wrapper = showPhones('1-800-FLOWERS')

    expect(wrapper.text()).toContain('1-800-FLOWERS')
    expect(wrapper.find('.detail-row--link[href^="tel:"]').exists()).toBe(false)
  })
})

describe('ContactDetailView - addresses', () => {
  it('shows an address that only has a post office box or a flat number', async () => {
    store.setContacts([
      contact('a', {
        displayName: 'Ana',
        addresses: [
          { poBox: 'Apartado 42', type: 'WORK' },
          { extended: 'Piso 3 puerta B', type: 'HOME' }
        ]
      })
    ])
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)
    await nextTick()

    // The row was rendered either way, with its type label next to an empty
    // value, which is why nobody noticed the editor was deleting these (#218).
    const values = wrapper.findAll('.detail-row-value').map((n) => n.text())
    expect(values).toContain('Apartado 42')
    expect(values).toContain('Piso 3 puerta B')
  })

  it('reads the birthday as a date instead of as the stored value', async () => {
    // YYYYMMDD is what this app writes on every save, so the sheet was showing
    // an eight digit block for any card it had ever touched (#239).
    store.setContacts([contact('a', { displayName: 'Ana', birthday: '19850504' })])
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)
    await nextTick()

    const values = wrapper.findAll('.detail-row-value').map((n) => n.text())
    expect(values).toContain('May 4, 1985')
    expect(values).not.toContain('19850504')
  })

  it('leaves out a birthday year nobody knows', async () => {
    store.setContacts([contact('a', { displayName: 'Ana', birthday: '--0504' })])
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)
    await nextTick()

    const values = wrapper.findAll('.detail-row-value').map((n) => n.text())
    expect(values).toContain('May 4')
    expect(values).not.toContain('--0504')
  })

  it('does not print a row for an address with nothing in it', async () => {
    store.setContacts([
      contact('a', {
        displayName: 'Ana',
        addresses: [{ type: 'HOME' }, { street: 'Calle Mayor 1' }]
      })
    ])
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)
    await nextTick()

    const labels = wrapper.findAll('.detail-row-label').map((n) => n.text())
    expect(labels.filter((l) => l === 'HOME')).toHaveLength(0)
    expect(wrapper.findAll('.detail-row-value').map((n) => n.text())).toContain('Calle Mayor 1')
  })
})

describe('ContactDetailView - websites', () => {
  it('shows a website with a link when it is http or https', async () => {
    store.setContacts([
      contact('a', {
        displayName: 'Ana',
        websites: [{ value: 'https://ana.example', type: 'WORK' }]
      })
    ])
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)
    await nextTick()

    const link = wrapper.find('.detail-row--link[href="https://ana.example/"]')
    expect(link.exists()).toBe(true)
    expect(link.text()).toContain('https://ana.example')
    expect(link.text()).toContain('Website (work)')
  })

  it('prints a URL that is not http or https without making it clickable', async () => {
    store.setContacts([
      contact('a', { displayName: 'Ana', websites: [{ value: 'javascript:alert(1)' }] })
    ])
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)
    await nextTick()

    expect(wrapper.find('a[href^="javascript"]').exists()).toBe(false)
    expect(wrapper.findAll('.detail-row-value').map((n) => n.text())).toContain(
      'javascript:alert(1)'
    )
  })

  it('does not call a contact with only a website empty', async () => {
    store.setContacts([
      contact('a', { displayName: 'Ana', websites: [{ value: 'https://ana.example' }] })
    ])
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)
    await nextTick()

    expect(wrapper.find('.detail-empty').exists()).toBe(false)
  })
})

describe('ContactDetailView - nickname', () => {
  it('shows the nickname the editor asks for', async () => {
    store.setContacts([contact('a', { displayName: 'Ana', nickname: 'Anita' })])
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)
    await nextTick()

    expect(wrapper.findAll('.detail-row-label').map((n) => n.text())).toContain('Nickname')
    expect(wrapper.findAll('.detail-row-value').map((n) => n.text())).toContain('Anita')
  })

  it('does not call a contact with only a nickname empty', async () => {
    store.setContacts([contact('a', { displayName: 'Ana', nickname: 'Anita' })])
    goTo('a')
    const wrapper = mountWithGettext(ContactDetailView)
    await nextTick()

    expect(wrapper.find('.detail-empty').exists()).toBe(false)
  })
})
