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
import { CardDAVError } from '../utils/carddav-error'
import { useContactStore } from '../composables/useContactStore'
import type { Contact } from '../types/contact'

// The view needs the host's router and user/auth stores, and its CardDAV
// composable talks to the network, so both are replaced. The contact store is
// real: tests drive it through setContacts and read back the shared state.
// The route carries the address book filter, so it has to be a ref the view can
// read and a `replace` it can call; `useRoute` returns one in web-pkg.
const route = ref({ query: {} as Record<string, string> })
const replace = vi.fn((to: { query: Record<string, string> }) => {
  route.value = { query: to.query }
})

vi.mock('@opencloud-eu/web-pkg', () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
  useRoute: () => route,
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
    // The error itself, not a sentence: the view picks the wording.
    error: ref<unknown>(null),
    loadContacts: vi.fn(),
    updateContactsBatch: vi.fn(),
    deleteAllContacts: vi.fn(),
    deleteContactsBatch: vi.fn(),
    discardAppTokens: vi.fn(),
    // The address-book picker is rendered during setup, so these have to be
    // refs: the template reads `.length` and the view dies at mount otherwise.
    addressBooks: ref<{ href: string; displayName: string }[]>([]),
    bookNames: ref<Record<string, string>>({}),
    defaultBook: ref<{ href: string; displayName: string } | null>(null),
    setDefaultBook: vi.fn(),
    ...over
  }
}

beforeEach(() => {
  carddav.impl = fakeCardDAV()
  store.setContacts([])
  store.setNavigationList([])
  // The filter lives in the route, so it outlives a remount: without this a
  // test that picks a book leaves every later one looking at that book.
  route.value = { query: {} }
  replace.mockClear()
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
    expect(wrapper.find('.delete-error').text()).toContain('1 contact could not be deleted')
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

// ---------------------------------------------------------------------------
// Issue #76: the delete of a selection and the dialog that confirms it have to
// read as destructive. The design system has no error colour role, so the two
// custom properties its buttons derive every appearance from are overridden
// from `styles/destructive.css`, which means the hook being asserted here is
// the class that carries them.
// ---------------------------------------------------------------------------

describe('ContactsView - destructive actions look destructive', () => {
  const selectOne = async () => {
    store.setContacts([person('a', { displayName: 'Ana' })])
    const wrapper = mountView()
    await wrapper.findAll('.contact-row input[type="checkbox"]')[0].trigger('click')
    return wrapper
  }

  it('marks the bulk delete, and nothing else in the bar', async () => {
    const wrapper = await selectOne()
    const bar = wrapper.find('.selection-bar')

    expect(bar.find('.btn-destructive').exists()).toBe(true)
    expect(bar.find('.btn-destructive').text()).toContain('Delete')
    // Select all and Clear selection are not destructive and must not borrow
    // the colour: a bar where everything is red says nothing.
    expect(bar.findAll('.btn-destructive')).toHaveLength(1)
  })

  it('marks the confirm button of the dialog, leaving cancel neutral', async () => {
    const wrapper = await selectOne()
    await wrapper.find('.selection-bar .btn-destructive').trigger('click')

    const dialog = wrapper.find('.oc-modal.modal-destructive')
    expect(dialog.exists()).toBe(true)
    expect(dialog.find('.oc-modal-body-actions-confirm').exists()).toBe(true)
    expect(dialog.find('.oc-modal-body-actions-cancel').classes()).not.toContain('btn-destructive')
  })
})

// ---------------------------------------------------------------------------
// Issue #77: the bulk-delete failure notice used to render "1 contacto(s) no
// se han podido eliminar", which is wrong twice in Spanish - the noun and the
// verb - and a "(s)" suffix can only ever pretend to fix the first.
// ---------------------------------------------------------------------------

describe('ContactsView - counts in Spanish', () => {
  const failTheSecond = () => {
    const impl = carddav.impl as ReturnType<typeof fakeCardDAV>
    impl.deleteContactsBatch = vi
      .fn()
      .mockResolvedValue([
        { href: '/carddav/u-1/contacts/a.vcf' },
        { href: '/carddav/u-1/contacts/b.vcf', error: 'DELETE failed: 500' }
      ])
  }

  const deleteSelection = async (wrapper: ReturnType<typeof mountWithGettext>) => {
    await wrapper.find('.select-all-checkbox').trigger('change')
    await wrapper
      .findAll('.selection-bar button')
      .find((b) => b.text().includes('Eliminar') || b.text().includes('Delete'))!
      .trigger('click')
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await flushPromises()
  }

  it('reports a single failure with the verb in the singular', async () => {
    failTheSecond()
    store.setContacts([person('a', { displayName: 'Ana' }), person('b', { displayName: 'Bea' })])
    const wrapper = mountWithGettext(ContactsView, undefined, { language: 'es' })

    await deleteSelection(wrapper)

    expect(wrapper.find('.delete-error').text()).toBe('No se ha podido eliminar 1 contacto.')
  })

  it('reports several failures with the verb in the plural', async () => {
    const impl = carddav.impl as ReturnType<typeof fakeCardDAV>
    impl.deleteContactsBatch = vi.fn().mockResolvedValue([
      { href: '/carddav/u-1/contacts/a.vcf', error: 'DELETE failed: 500' },
      { href: '/carddav/u-1/contacts/b.vcf', error: 'DELETE failed: 500' }
    ])
    store.setContacts([person('a', { displayName: 'Ana' }), person('b', { displayName: 'Bea' })])
    const wrapper = mountWithGettext(ContactsView, undefined, { language: 'es' })

    await deleteSelection(wrapper)

    expect(wrapper.find('.delete-error').text()).toBe('No se han podido eliminar 2 contactos.')
  })
})

// ---------------------------------------------------------------------------
// Issue #73: a failed load used to put `err.message` on screen, so a Spanish
// user read "PROPFIND failed: 403 Forbidden". The composable now reports the
// error and the view says what it means, in the language it is running in.
//
// Asserted on the `text` attribute rather than on rendered text: the real
// OcInfoDrop keeps its text behind a toggle, so what this view controls - and
// all it controls - is the sentence it hands over.
// ---------------------------------------------------------------------------

describe('ContactsView - what a failed load says', () => {
  const failWith = async (err: unknown) => {
    const impl = carddav.impl as ReturnType<typeof fakeCardDAV>
    const wrapper = mountWithGettext(ContactsView, undefined, { language: 'es' })
    impl.error.value = err
    await wrapper.vm.$nextTick()
    return wrapper
  }

  it('translates the status instead of quoting the request', async () => {
    const wrapper = await failWith(new CardDAVError('PROPFIND', 403, 'Forbidden'))

    const drop = wrapper.find('.contacts-error')
    expect(drop.exists()).toBe(true)
    expect(drop.attributes('text')).toBe('El servidor lo ha rechazado: no tienes permiso para eso.')
    expect(drop.attributes('text')).not.toContain('PROPFIND')
  })

  it('keeps a message meant for the console off the screen', async () => {
    // One of useCardDAV's guard rails: a discovery response pointing at another
    // origin. Nothing a user can act on, and it names a host it should not.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = await failWith(
      new Error('Rejected CardDAV URL with unexpected origin: https://evil.example')
    )

    const text = wrapper.find('.contacts-error').attributes('text')
    expect(text).toBe('Algo ha fallado. Los detalles están en la consola del navegador.')
    expect(text).not.toContain('evil.example')
  })
})

// ---------------------------------------------------------------------------
// Issue #90: the two destructive dialogs of the app passed `button-cancel-text`
// and nothing else. OcModal v8.3.0 gates the textual cancel button on
// `showCancelAction`, so the label was dead and the only way to decline was the
// cross in the header - on the one dialog that empties the address book.
// ---------------------------------------------------------------------------

describe('ContactsView - declining to delete everything', () => {
  it('offers a Cancel button, not only the cross in the corner', async () => {
    store.setContacts([person('a', { displayName: 'Ana' })])
    const wrapper = mountView()
    await wrapper.find('.contacts-delete-all').trigger('click')

    const dialog = wrapper.find('.oc-modal')
    expect(dialog.exists()).toBe(true)
    expect(dialog.find('.oc-modal-body-actions-cancel').text()).toBe('Cancel')

    await dialog.find('.oc-modal-body-actions-cancel').trigger('click')
    expect(wrapper.find('.oc-modal').exists()).toBe(false)
  })
})

describe('ContactsView - looking at one address book', () => {
  const inBook = (uid: string, book: string): Contact => ({
    uid,
    href: `/carddav/u-1/${book}/${uid}.vcf`,
    displayName: uid,
    emails: [],
    phones: [],
    addresses: [],
    raw: ''
  })

  /** Two books with one person each, which is the smallest case with a choice. */
  function twoBooks() {
    carddav.impl = fakeCardDAV({
      addressBooks: ref([
        { href: 'https://cloud.test/carddav/u-1/work/', displayName: 'Work' },
        { href: 'https://cloud.test/carddav/u-1/home/', displayName: 'Home' }
      ])
    })
    store.setContacts([
      inBook('ada', 'work'),
      inBook('charles', 'home'),
      // A group card lives in a book like any other card, and it is rendered by
      // a different branch of the template, so filtering it is a second thing
      // that can be forgotten.
      { ...inBook('colleagues', 'work'), kind: 'group', members: [] },
      { ...inBook('family', 'home'), kind: 'group', members: [] }
    ])
  }

  it('shows every contact until a book is picked', () => {
    twoBooks()
    const text = mountView().text()

    expect(text).toContain('ada')
    expect(text).toContain('charles')
  })

  it('shows only the contacts of the book named in the route', () => {
    twoBooks()
    route.value = { query: { book: '/carddav/u-1/work/' } }
    const text = mountView().text()

    expect(text).toContain('ada')
    expect(text).not.toContain('charles')
  })

  it('filters the group cards by book as well, not just the people', () => {
    twoBooks()
    route.value = { query: { book: '/carddav/u-1/work/' } }
    const text = mountView().text()

    expect(text).toContain('colleagues')
    expect(text).not.toContain('family')
  })

  it('writes the book into the route when a tab is clicked, rather than into a ref', async () => {
    // The route is what makes this a place: a reload, a bookmark and the way
    // back from a contact's detail page all have to land on the same book.
    twoBooks()
    const wrapper = mountView()
    await wrapper.findAll('.book-tab')[1].trigger('click')

    expect(replace).toHaveBeenCalledWith({ query: { book: '/carddav/u-1/work/' } })
  })

  it('drops the parameter rather than emptying it for all contacts', async () => {
    twoBooks()
    route.value = { query: { book: '/carddav/u-1/work/' } }
    const wrapper = mountView()
    await wrapper.findAll('.book-tab')[0].trigger('click')

    expect(replace).toHaveBeenCalledWith({ query: {} })
  })

  it('keeps the rest of the query, so a filter does not drop a search', async () => {
    twoBooks()
    route.value = { query: { q: 'ada' } }
    const wrapper = mountView()
    await wrapper.findAll('.book-tab')[1].trigger('click')

    expect(replace).toHaveBeenCalledWith({ query: { q: 'ada', book: '/carddav/u-1/work/' } })
  })

  it('counts each book over the whole store, not over what is on screen', () => {
    // The count is there to answer "which book is this contact in", so it
    // cannot change as the user moves between books.
    twoBooks()
    route.value = { query: { book: '/carddav/u-1/work/' } }
    const labels = mountView()
      .findAll('.book-tab')
      .map((b) => b.text())

    // Four cards in two books: a person and a group card in each. The group
    // cards count too, because the question is which book a card is in.
    expect(labels).toEqual(['All contacts 4', 'Work 2', 'Home 2'])
  })

  it('hides the tabs for a single book, which is not a choice', () => {
    carddav.impl = fakeCardDAV({
      addressBooks: ref([{ href: 'https://cloud.test/carddav/u-1/work/', displayName: 'Work' }])
    })
    store.setContacts([inBook('ada', 'work')])

    expect(mountView().find('.book-tabs').exists()).toBe(false)
  })

  it('says the book is empty rather than that no contact was found', () => {
    twoBooks()
    route.value = { query: { book: '/carddav/u-1/empty/' } }

    expect(mountView().text()).toContain('This address book is empty.')
  })

  it('still shows the tabs when the book it is showing is empty', () => {
    // Otherwise the only way out of an empty book is the browser's back
    // button, which is not where the user put themselves.
    twoBooks()
    route.value = { query: { book: '/carddav/u-1/empty/' } }

    expect(mountView().findAll('.book-tab')).toHaveLength(3)
  })

  it('clears the selection when the book changes', async () => {
    // The same hazard as a search: every row the selection was made against is
    // gone, and a checkbox nobody can see is how the wrong people get deleted.
    twoBooks()
    const wrapper = mountView()
    await wrapper.find('tbody input[type="checkbox"]').trigger('click')
    expect(wrapper.text()).toContain('1 contact selected')

    route.value = { query: { book: '/carddav/u-1/work/' } }
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).not.toContain('contact selected')
  })
})
