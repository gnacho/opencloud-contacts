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
import { reportCRMAvailability } from '../composables/useCRM'
import type { Contact } from '../types/contact'
import type { MoveStateOutcome } from '../composables/usePRM'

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

// The personal-CRM module is optional and absent in a test run; what matters
// here is that the view tells it a contact changed scope. The default answer
// is the happy one, so the tests that care about a failure say so themselves.
const moveState = vi.fn(() => Promise.resolve('moved' as MoveStateOutcome))
vi.mock('../composables/usePRM', () => ({ usePRMMove: () => ({ moveState }) }))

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
    deleteAllContacts: vi.fn(() => Promise.resolve({ deleted: 0, failed: [] })),
    deleteContactsBatch: vi.fn(),
    moveContactsBatch: vi.fn(() => Promise.resolve([])),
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
  moveState.mockClear()
  moveState.mockResolvedValue('moved')
  // Whether the CRM answered is module-level state shared by every test in the
  // run, so it is reset rather than inherited: a test that turned it on would
  // otherwise decide what the next one sees.
  reportCRMAvailability(false)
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

describe('ContactsView - moving contacts to another address book', () => {
  const WORK = 'https://cloud.test/carddav/u-1/work/'
  const HOME = 'https://cloud.test/carddav/u-1/home/'

  const card = (uid: string, book: string): Contact => ({
    uid,
    href: `https://cloud.test/carddav/u-1/${book}/${uid}.vcf`,
    displayName: uid,
    emails: [],
    phones: [],
    addresses: [],
    // The etag is part of the fixture because dropping it on a move is one of
    // the things being tested: without one here, that test asserts nothing.
    etag: `"etag-${uid}"`,
    raw: `BEGIN:VCARD\r\nUID:${uid}\r\nEND:VCARD`
  })

  /** Two books, one person in each, and a move that reports what it was told. */
  function withBooks(moveResults: Record<string, unknown>[] = []) {
    const moveContactsBatch = vi.fn(() => Promise.resolve(moveResults))
    carddav.impl = fakeCardDAV({
      addressBooks: ref([
        { href: WORK, displayName: 'Work' },
        { href: HOME, displayName: 'Home' }
      ]),
      defaultBook: ref({ href: WORK, displayName: 'Work' }),
      moveContactsBatch
    })
    store.setContacts([card('ada', 'work'), card('charles', 'home')])
    return moveContactsBatch
  }

  /** Select the first row and open the move dialog. */
  async function openMove(wrapper: ReturnType<typeof mountView>) {
    await wrapper.find('tbody input[type="checkbox"]').trigger('click')
    const button = wrapper
      .findAll('.selection-bar button')
      .find((b) => b.html().includes('folder-transfer'))!
    await button.trigger('click')
    return wrapper
  }

  it('offers no move at all when there is only one address book', async () => {
    // There is nowhere to move to, and a destination picker with one entry is
    // a button that cannot do anything.
    carddav.impl = fakeCardDAV({
      addressBooks: ref([{ href: WORK, displayName: 'Work' }])
    })
    store.setContacts([card('ada', 'work')])
    const wrapper = mountView()
    await wrapper.find('tbody input[type="checkbox"]').trigger('click')

    expect(
      wrapper.findAll('.selection-bar button').some((b) => b.html().includes('folder-transfer'))
    ).toBe(false)
  })

  it('defaults the destination to the book new contacts go to', async () => {
    withBooks()
    const wrapper = await openMove(mountView())

    expect((wrapper.find('#move-target').element as HTMLSelectElement).value).toBe(WORK)
  })

  it('does not default to the book being looked at, which would be a move to nowhere', async () => {
    // Offering "move these cards to where they already are" as the ready-made
    // action is a click that does nothing and reports that it did nothing.
    withBooks()
    route.value = { query: { book: '/carddav/u-1/work/' } }
    const wrapper = await openMove(mountView())

    expect((wrapper.find('#move-target').element as HTMLSelectElement).value).toBe(HOME)
  })

  it('moves the selected cards to the chosen book, sending the card as it came', async () => {
    const moveContactsBatch = withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` }])
    const wrapper = await openMove(mountView())
    await wrapper.find('#move-target').setValue(HOME)
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')

    expect(moveContactsBatch).toHaveBeenCalledWith(
      [
        {
          href: `${WORK}ada.vcf`,
          uid: 'ada',
          vcard: 'BEGIN:VCARD\r\nUID:ada\r\nEND:VCARD',
          etag: '"etag-ada"'
        }
      ],
      HOME,
      expect.any(Function)
    )
  })

  it('repoints the moved card at its new href in the store', async () => {
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` }])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(store.contacts.value.find((c) => c.uid === 'ada')!.href).toBe(`${HOME}ada.vcf`)
  })

  it('drops the etag of a moved card, because it belongs to the old resource', async () => {
    // Keeping it means the next edit sends an If-Match for a resource that no
    // longer exists, and the save fails as a conflict that is not one.
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` }])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(store.contacts.value.find((c) => c.uid === 'ada')!.etag).toBeUndefined()
  })

  it('tells the personal-CRM module the contact changed scope', async () => {
    // Its state is keyed by (book, contact), so without this the notes, dates
    // and debts stay behind, attached to a contact that is no longer there.
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` }])
    const wrapper = await openMove(mountView())
    await wrapper.find('#move-target').setValue(HOME)
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    // The destination comes from the picker, not from what the batch reports:
    // the scope the state is re-keyed to is the book the user chose.
    expect(moveState).toHaveBeenCalledWith(
      { book: '/carddav/u-1/work/', contact: 'ada' },
      { book: '/carddav/u-1/home/', contact: 'ada' }
    )
  })

  it('says the history travels before the move, not after', async () => {
    // The destination book looks like a fresh start, so somebody moving a
    // contact to get away from its history would find out by arriving with it.
    reportCRMAvailability(true)
    withBooks()
    const wrapper = await openMove(mountView())

    expect(wrapper.find('.move-note').text()).toContain('move with it')
  })

  it('promises nothing about history on a server with no CRM module', async () => {
    // Describing notes and reminders to a user whose server does not keep them
    // is describing a feature they do not have.
    reportCRMAvailability(false)
    withBooks()
    const wrapper = await openMove(mountView())

    expect(wrapper.find('.move-note').exists()).toBe(false)
  })

  it('says so when the card moved and its history did not follow', async () => {
    // The dialog has just promised the history travels. A failure that only
    // reaches the console turns that promise into a lie the user cannot see.
    moveState.mockResolvedValue('failed')
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` }])
    const wrapper = await openMove(mountView())
    await wrapper.find('#move-target').setValue(HOME)
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('stayed in the old address book')
  })

  it('stays quiet when there was no CRM module to move anything out of', async () => {
    // Nothing was lost: a server without the module has no history to carry,
    // and a warning here would be a problem invented for every such user.
    moveState.mockResolvedValue('unavailable')
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` }])
    const wrapper = await openMove(mountView())
    await wrapper.find('#move-target').setValue(HOME)
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await flushPromises()

    expect(wrapper.text()).not.toContain('stayed in the old address book')
  })

  it('does not re-key the state of a card that never moved', async () => {
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf`, error: new Error('nope') }])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(moveState).not.toHaveBeenCalled()
  })

  it('says a card was copied rather than moved, which is the one that leaves work to do', async () => {
    // "n contacts could not be moved" would be wrong in the direction that
    // matters: the card is in both books now, and somebody has to delete one.
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf`, copied: true }])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('copied but could not be removed')
  })

  it('leaves the card where it was when it was only copied', async () => {
    // It really is in both books. The old href is the half of the truth the
    // store can hold, and the notice is the other half.
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf`, copied: true }])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(store.contacts.value.find((c) => c.uid === 'ada')!.href).toBe(`${WORK}ada.vcf`)
  })

  it('leaves the card pointing at the source when it is in both books', async () => {
    // The same reason as the copied case next to it: the card really is in two
    // places, and the old href is the half of the truth the store can hold.
    // Rewriting it to the destination would hand the app's only handle to the
    // copy it is least sure about - the one it did not write and cannot read.
    //
    // Measured: this does not catch a mutant nothing else catches. Rewriting
    // the href fails the selection tests too, because the filter keys on href
    // and a rewritten one stops matching. That is exactly as true of the
    // copied case next door, which is pinned here anyway and deliberately: it
    // states the guarantee instead of leaning on where the selection filter
    // happens to look.
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf`, inBoth: true }])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(store.contacts.value.find((c) => c.uid === 'ada')!.href).toBe(`${WORK}ada.vcf`)
  })

  it('says a card was already there, which is not a failure', async () => {
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf`, exists: true }])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('already in that address book')
  })

  it('says a card refused at the destination is in both books, not that it is done', async () => {
    // The continuation of the copied case, not of the no-op one: the card is
    // at the destination and the original is still here. Calling that "already
    // in that address book" tells the user the move finished, which is how a
    // duplicate becomes permanent - the retry of a half-done move lands here
    // every time, because the PUT carries If-None-Match: * (#185).
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf`, inBoth: true }])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('in both address books')
    expect(wrapper.text()).not.toContain('already in that address book')
  })

  it('keeps a card that is in both books selected, so it can be dealt with', async () => {
    // Two outcomes, one selection: the clean move is finished with and the
    // duplicate is the only thing left to do. Losing the selection here loses
    // the only mark of which card needs a human.
    withBooks([
      { href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` },
      { href: `${WORK}charles.vcf`, toHref: `${HOME}charles.vcf`, inBoth: true }
    ])
    store.setContacts([card('ada', 'work'), card('charles', 'work')])
    const wrapper = mountView()
    await wrapper.find('thead input[type="checkbox"]').trigger('click')
    const button = wrapper
      .findAll('.selection-bar button')
      .find((b) => b.html().includes('folder-transfer'))!
    await button.trigger('click')
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('1 contact selected')
  })

  it('reports each outcome of a mixed batch separately', async () => {
    // Four states at once is not four degrees of one thing, and one summary
    // line would hide the ones that need a human. The two that do - a card in
    // both books and a card that would not leave - are also the two that read
    // most like the harmless one, which is what makes the collapsing tempting.
    withBooks([
      { href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` },
      { href: `${WORK}c2.vcf`, toHref: `${HOME}c2.vcf`, exists: true },
      { href: `${WORK}c3.vcf`, toHref: `${HOME}c3.vcf`, copied: true },
      { href: `${WORK}c4.vcf`, toHref: `${HOME}c4.vcf`, inBoth: true },
      { href: `${WORK}c5.vcf`, error: new Error('nope') }
    ])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    const notices = wrapper.findAll('.delete-error').map((n) => n.text())
    expect(notices).toHaveLength(4)
    expect(notices.join(' ')).toContain('already in that address book')
    expect(notices.join(' ')).toContain('copied but could not be removed')
    expect(notices.join(' ')).toContain('in both address books')
    expect(notices.join(' ')).toContain('could not be moved')
  })

  it('closes itself when every card moved', async () => {
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` }])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('#move-target').exists()).toBe(false)
  })

  it('stays open when something needs saying', async () => {
    withBooks([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf`, copied: true }])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('#move-target').exists()).toBe(true)
  })

  it('keeps only the cards that still need attention selected', async () => {
    // A clean move is done with and a card that was already there needs
    // nothing; the other two are what a retry or a reload is for.
    withBooks([
      { href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` },
      { href: `${WORK}charles.vcf`, toHref: `${HOME}charles.vcf`, copied: true }
    ])
    store.setContacts([card('ada', 'work'), card('charles', 'work')])
    const wrapper = mountView()
    await wrapper.find('thead input[type="checkbox"]').trigger('click')
    const button = wrapper
      .findAll('.selection-bar button')
      .find((b) => b.html().includes('folder-transfer'))!
    await button.trigger('click')
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('1 contact selected')
  })

  it('does not keep a card that was already at the destination selected', async () => {
    // This one is not waiting for anything: it is where the user wanted it.
    // The href does not change either, so it is the case that says the
    // selection is filtered by outcome and not by what moved.
    withBooks([
      { href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf`, exists: true },
      { href: `${WORK}charles.vcf`, toHref: `${HOME}charles.vcf`, copied: true }
    ])
    store.setContacts([card('ada', 'work'), card('charles', 'work')])
    const wrapper = mountView()
    await wrapper.find('thead input[type="checkbox"]').trigger('click')
    const button = wrapper
      .findAll('.selection-bar button')
      .find((b) => b.html().includes('folder-transfer'))!
    await button.trigger('click')
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('1 contact selected')
  })

  it('reports a batch that could not start at all as an error', async () => {
    carddav.impl = fakeCardDAV({
      addressBooks: ref([
        { href: WORK, displayName: 'Work' },
        { href: HOME, displayName: 'Home' }
      ]),
      defaultBook: ref({ href: WORK, displayName: 'Work' }),
      moveContactsBatch: vi.fn(() => Promise.reject(new Error('no token')))
    })
    store.setContacts([card('ada', 'work')])
    const wrapper = await openMove(mountView())
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.findAll('.delete-error')).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// Issue #180: deleting everything aborted on the first refused card, threw the
// count away, and left its remaining workers deleting after the dialog had
// already reported failure. The user saw an error beside a list that still had
// everybody in it, while the server had almost nobody left.
// ---------------------------------------------------------------------------

describe('ContactsView - deleting everything when the server refuses some of it', () => {
  it('reloads the list and says how many were refused', async () => {
    const loadContacts = vi.fn()
    const deleteAllContacts = vi.fn(() =>
      Promise.resolve({ deleted: 4, failed: [{ href: '/carddav/u-1/b1/c1.vcf', error: null }] })
    )
    carddav.impl = fakeCardDAV({ loadContacts, deleteAllContacts })
    store.setContacts([person('a', { displayName: 'Ana' })])
    const wrapper = mountView()

    await wrapper.find('.contacts-delete-all').trigger('click')
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await flushPromises()

    // The list is the one thing that must not keep lying: four of these are
    // gone on the server, so the view asks what is really there.
    expect(loadContacts).toHaveBeenCalled()
    expect(wrapper.find('.delete-error').text()).toBe('1 contact could not be deleted.')
    // Still open: closing it would hide the only report of what happened.
    expect(wrapper.find('.oc-modal').exists()).toBe(true)
  })

  it('counts the refusals rather than reporting one of them', async () => {
    // The plural form was never exercised: every test had exactly one failure,
    // so hard-coding the count to 1 changed nothing. A sweep mutant pinned to
    // that is how this hole was found, not a report.
    const loadContacts = vi.fn()
    const deleteAllContacts = vi.fn(() =>
      Promise.resolve({
        deleted: 1,
        failed: [
          { href: '/carddav/u-1/b1/c1.vcf', error: null },
          { href: '/carddav/u-1/b1/c2.vcf', error: null },
          { href: '/carddav/u-1/b1/c3.vcf', error: null }
        ]
      })
    )
    carddav.impl = fakeCardDAV({ loadContacts, deleteAllContacts })
    store.setContacts([person('a', { displayName: 'Ana' })])
    const wrapper = mountView()

    await wrapper.find('.contacts-delete-all').trigger('click')
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await flushPromises()

    expect(wrapper.find('.delete-error').text()).toBe('3 contacts could not be deleted.')
  })

  it('empties the list and closes only when everything went', async () => {
    const loadContacts = vi.fn()
    const deleteAllContacts = vi.fn(() => Promise.resolve({ deleted: 1, failed: [] }))
    carddav.impl = fakeCardDAV({ loadContacts, deleteAllContacts })
    store.setContacts([person('a', { displayName: 'Ana' })])
    const wrapper = mountView()

    await wrapper.find('.contacts-delete-all').trigger('click')
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await flushPromises()

    expect(store.contacts.value).toEqual([])
    expect(wrapper.find('.oc-modal').exists()).toBe(false)
    // Nothing to reload: the store is known to be empty because the server
    // confirmed every single delete.
    expect(loadContacts).not.toHaveBeenCalled()
  })
})
