// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { mountWithGettext, textsOf, confirmation } from '../test-utils/mount'
import type { AddressBook, Contact } from '../types/contact'

const A = 'https://cloud.example/carddav/u-1/a/'
const B = 'https://cloud.example/carddav/u-1/b/'

const api = vi.hoisted(() => {
  const state: {
    addressBooks: AddressBook[]
    defaultBook: AddressBook
    setDefaultBook: ReturnType<typeof vi.fn>
    createAddressBook: ReturnType<typeof vi.fn>
    renameAddressBook: ReturnType<typeof vi.fn>
    deleteAddressBook: ReturnType<typeof vi.fn>
    loadContacts: ReturnType<typeof vi.fn>
    loading: { value: boolean }
    error: { value: unknown }
  } = {
    addressBooks: [
      { href: 'https://cloud.example/carddav/u-1/a/', displayName: 'Personal' },
      { href: 'https://cloud.example/carddav/u-1/b/', displayName: 'Work' }
    ],
    defaultBook: { href: 'https://cloud.example/carddav/u-1/a/', displayName: 'Personal' },
    setDefaultBook: vi.fn(),
    createAddressBook: vi.fn().mockResolvedValue('https://cloud.example/carddav/u-1/a/family/'),
    renameAddressBook: vi.fn().mockResolvedValue(undefined),
    deleteAddressBook: vi.fn().mockResolvedValue(undefined),
    loadContacts: vi.fn().mockResolvedValue(undefined),
    // Whether the cards are known at all, which is not the same question as
    // how many there are (#194).
    loading: { value: false },
    error: { value: null }
  }
  return state
})

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({
    addressBooks: api.addressBooks,
    defaultBook: api.defaultBook,
    setDefaultBook: api.setDefaultBook,
    createAddressBook: api.createAddressBook,
    renameAddressBook: api.renameAddressBook,
    deleteAddressBook: api.deleteAddressBook,
    loadContacts: api.loadContacts,
    loading: api.loading,
    error: api.error
  })
}))

// The count of contacts inside a book comes from the store, and the delete
// confirmation reads it, so a test has to be able to put cards in a book.
const stored = vi.hoisted(() => ({ contacts: { value: [] as Contact[] } }))

vi.mock('../composables/useContactStore', () => ({
  useContactStore: () => stored
}))

const AddressBookManager = (await import('./AddressBookManager.vue')).default

function buttonByText(wrapper: ReturnType<typeof mountWithGettext>, text: string) {
  const btn = wrapper.findAll('button').find((b) => b.text().replace(/\s+/g, ' ').trim() === text)
  expect(btn, `button "${text}"`).toBeTruthy()
  return btn!
}

beforeEach(() => {
  api.addressBooks = [
    { href: A, displayName: 'Personal' },
    { href: B, displayName: 'Work' }
  ]
  api.defaultBook = api.addressBooks[0]
  api.setDefaultBook.mockClear()
  api.createAddressBook.mockClear()
  api.renameAddressBook.mockClear()
  api.deleteAddressBook.mockClear()
  api.loadContacts.mockClear()
  api.loading.value = false
  api.error.value = null
  stored.contacts.value = []
})

/** A card living inside `book`, which is all `countIn` looks at. */
function cardIn(book: string, uid: string): Contact {
  return {
    uid,
    href: `${book}${uid}.vcf`,
    etag: `"${uid}"`,
    displayName: uid,
    emails: [],
    phones: [],
    addresses: [],
    raw: ''
  }
}

describe('AddressBookManager', () => {
  it('lists the books and marks the default', () => {
    const wrapper = mountWithGettext(AddressBookManager)
    expect(textsOf(wrapper, '.abm-name')).toEqual(['Personal', 'Work'])
    expect(textsOf(wrapper, '.abm-default')).toEqual(['Default'])
  })

  it('creates a book with the typed name', async () => {
    const wrapper = mountWithGettext(AddressBookManager)
    await wrapper.find('input[placeholder="New address book name"]').setValue('Family')
    await buttonByText(wrapper, 'Add').trigger('click')

    expect(api.createAddressBook).toHaveBeenCalledWith('Family')
    expect(api.loadContacts).toHaveBeenCalled()
  })

  it('sets a book as the default', async () => {
    const wrapper = mountWithGettext(AddressBookManager)
    await buttonByText(wrapper, 'Set as default').trigger('click')

    expect(api.setDefaultBook).toHaveBeenCalledWith({ href: B, displayName: 'Work' })
  })

  it('renames a book through PROPPATCH', async () => {
    const wrapper = mountWithGettext(AddressBookManager)
    await buttonByText(wrapper, 'Rename').trigger('click')
    await wrapper.find('.abm-rename input').setValue('Friends')
    await buttonByText(wrapper, 'Save').trigger('click')

    expect(api.renameAddressBook).toHaveBeenCalledWith(A, 'Friends')
  })

  it('refuses to delete the last remaining book', () => {
    api.addressBooks = [{ href: A, displayName: 'Personal' }]
    const wrapper = mountWithGettext(AddressBookManager)

    const del = wrapper.findAll('button').find((b) => b.text().trim() === 'Delete')!
    expect(del.attributes('disabled')).toBeDefined()
  })

  it('exports a book as a vCard file', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:mock')
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL: vi.fn() })

    const wrapper = mountWithGettext(AddressBookManager)
    await buttonByText(wrapper, 'Export').trigger('click')

    expect(createObjectURL).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

// ---------------------------------------------------------------------------
// Issue #74. Deleting a book takes its cards with it, and the question used to
// be a `window.confirm`: one string for the whole thing, an OK button in the
// browser's language, and the tab frozen until it was answered. The count was
// written straight into that string, which is how "and its 1 contacts" became
// reachable - with `n > 0` as the only guard, one contact reads as a plural.
// ---------------------------------------------------------------------------

describe('AddressBookManager - deleting a book', () => {
  const deleteButtonFor = (wrapper: ReturnType<typeof mountWithGettext>, i: number) =>
    wrapper.findAll('.abm-row').at(i)!.find('.abm-delete')

  it('asks in the app dialog and deletes nothing until it is confirmed', async () => {
    const wrapper = mountWithGettext(AddressBookManager)

    await deleteButtonFor(wrapper, 1).trigger('click')

    expect(confirmation(wrapper).question).toBe('Delete the address book "Work"?')
    expect(api.deleteAddressBook).not.toHaveBeenCalled()

    await confirmation(wrapper).accept()
    expect(api.deleteAddressBook).toHaveBeenCalledWith(B)
  })

  it('keeps the book when the question is declined', async () => {
    const wrapper = mountWithGettext(AddressBookManager)

    await deleteButtonFor(wrapper, 1).trigger('click')
    await confirmation(wrapper).decline()

    expect(api.deleteAddressBook).not.toHaveBeenCalled()
  })

  it('says nothing about contacts when the book is empty', async () => {
    const wrapper = mountWithGettext(AddressBookManager)

    await deleteButtonFor(wrapper, 1).trigger('click')

    expect(confirmation(wrapper).detail).toBeNull()
  })

  it('counts one contact as one, not as "1 contacts"', async () => {
    stored.contacts.value = [cardIn(B, 'c1')]
    const wrapper = mountWithGettext(AddressBookManager)

    await deleteButtonFor(wrapper, 1).trigger('click')

    expect(confirmation(wrapper).detail).toBe(
      '1 contact will be deleted with it. This cannot be undone.'
    )
  })

  it('counts several contacts in the plural', async () => {
    stored.contacts.value = [cardIn(B, 'c1'), cardIn(B, 'c2'), cardIn(A, 'c3')]
    const wrapper = mountWithGettext(AddressBookManager)

    await deleteButtonFor(wrapper, 1).trigger('click')

    // The card in the other book is not counted with them.
    expect(confirmation(wrapper).detail).toBe(
      '2 contacts will be deleted with it. This cannot be undone.'
    )
  })

  it('says it in Spanish, which the browser dialog could not do', async () => {
    stored.contacts.value = [cardIn(B, 'c1')]
    const wrapper = mountWithGettext(AddressBookManager, {}, { language: 'es' })

    await deleteButtonFor(wrapper, 1).trigger('click')

    expect(confirmation(wrapper).question).toBe('¿Eliminar la libreta "Work"?')
    expect(confirmation(wrapper).detail).toBe(
      'También se eliminará 1 contacto. Esto no se puede deshacer.'
    )
  })
})

// ---------------------------------------------------------------------------
// Issue #93: the badge next to each book counted its cards with a single form,
// so a book with one card read "1 contacts". Zero is normal here too, and
// gettext answers a zero with the plural, which is what both languages want.
// ---------------------------------------------------------------------------

describe('AddressBookManager - the card count of a book', () => {
  const countOf = (cards: number, language: 'en' | 'es' = 'en') => {
    stored.contacts.value = Array.from({ length: cards }, (_, i) => cardIn(B, `c${i}`))
    return mountWithGettext(AddressBookManager, {}, { language })
      .findAll('.abm-count')
      .at(1)!
      .text()
  }

  it('says one contact, not "1 contacts"', () => {
    expect(countOf(1)).toBe('1 contact')
    expect(countOf(1, 'es')).toBe('1 contacto')
  })

  it('still says contacts for more than one', () => {
    expect(countOf(4)).toBe('4 contacts')
    expect(countOf(4, 'es')).toBe('4 contactos')
  })

  it('says zero in the plural, which is right in both languages', () => {
    expect(countOf(0)).toBe('0 contacts')
    expect(countOf(0, 'es')).toBe('0 contactos')
  })
})

// ---------------------------------------------------------------------------
// Issue #194. Discovery and listing are two requests. A REPORT that fails
// leaves the books in the store with no cards behind them, and `loading` back
// to false - so "this book holds nothing" and "nobody knows what this book
// holds" look identical to every path that reads the count.
// ---------------------------------------------------------------------------

describe('AddressBookManager - when the contacts are not known', () => {
  /** Books discovered, cards never listed: the state a failed REPORT leaves. */
  function unloaded() {
    stored.contacts.value = []
    api.error.value = new Error('REPORT failed')
  }

  const deleteButtonFor = (wrapper: ReturnType<typeof mountWithGettext>, i: number) =>
    wrapper.findAll('.abm-row').at(i)!.find('.abm-delete')

  it('does not call a book empty when its contacts were never loaded', () => {
    unloaded()
    const wrapper = mountWithGettext(AddressBookManager)

    expect(textsOf(wrapper, '.abm-count')).not.toContain('0 contacts')
  })

  it('does not count while the contacts are still loading either', () => {
    // The other half of "known": a reload in flight is not an empty book.
    // Without this, dropping `loading` from the check changes nothing visible.
    stored.contacts.value = []
    api.loading.value = true
    const wrapper = mountWithGettext(AddressBookManager)

    expect(textsOf(wrapper, '.abm-count')).toEqual([])
  })

  it('still says a delete cannot be undone when the count is unknown', async () => {
    // The warning used to hang off `n > 0`, so an unknown count was asked
    // about as if the book were empty: a question that sounds harmless about
    // the one operation that cannot be taken back.
    unloaded()
    const wrapper = mountWithGettext(AddressBookManager)

    await deleteButtonFor(wrapper, 0).trigger('click')
    await wrapper.vm.$nextTick()

    const asked = confirmation(wrapper)
    expect(asked?.detail).toBeTruthy()
    expect(asked?.detail).toContain('cannot be undone')
  })

  it('puts no number in a warning it cannot count', async () => {
    unloaded()
    const wrapper = mountWithGettext(AddressBookManager)

    await deleteButtonFor(wrapper, 0).trigger('click')
    await wrapper.vm.$nextTick()

    expect(confirmation(wrapper)?.detail).not.toMatch(/\d/)
  })

  it('refuses to export a book instead of handing back an empty file', async () => {
    // Export is what a careful user does right before deleting. An empty .vcf
    // is worse than an error: it looks like a backup.
    unloaded()
    const createObjectURL = vi.fn().mockReturnValue('blob:mock')
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL: vi.fn() })
    const wrapper = mountWithGettext(AddressBookManager)

    await buttonByText(wrapper, 'Export').trigger('click')
    await wrapper.vm.$nextTick()

    expect(createObjectURL).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Could not load contacts')
    vi.unstubAllGlobals()
  })

  it('counts and exports normally once the contacts are there', async () => {
    // The control: nothing above may cost the working case.
    stored.contacts.value = [cardIn(A, 'c1'), cardIn(A, 'c2')]
    const createObjectURL = vi.fn().mockReturnValue('blob:mock')
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL: vi.fn() })
    const wrapper = mountWithGettext(AddressBookManager)

    expect(textsOf(wrapper, '.abm-count')).toEqual(['2 contacts', '0 contacts'])
    await buttonByText(wrapper, 'Export').trigger('click')
    expect(createObjectURL).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

// ---------------------------------------------------------------------------
// Issue #194, second half. Five mutants of `exportBook` - export nothing,
// export everything, export the other books, fix the file name, drop the file
// name sanitiser - all survived the full suite. The only test there asserted
// that `URL.createObjectURL` had been called, never what was in the blob.
// ---------------------------------------------------------------------------

describe('AddressBookManager - what an export actually contains', () => {
  let exported = ''

  /**
   * Captures the blob and the anchor the export builds. `createElement` is
   * delegated for every tag but the anchor: replacing it wholesale breaks
   * mounting, which needs real elements to append.
   */
  function captureExport() {
    exported = ''
    const link = { href: '', download: '', click: vi.fn() }
    class FakeBlob {
      constructor(parts: string[]) {
        exported = parts.join('')
      }
    }
    vi.stubGlobal('Blob', FakeBlob)
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:mock', revokeObjectURL: vi.fn() })
    const real = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
      tag === 'a' ? (link as unknown as HTMLElement) : real(tag)
    )
    return link
  }

  /** The Export button of one row, by its label rather than its position. */
  const exportButtonFor = (wrapper: ReturnType<typeof mountWithGettext>, i: number) =>
    wrapper
      .findAll('.abm-row')
      .at(i)!
      .findAll('button')
      .find((b) => b.text().replace(/\s+/g, ' ').trim() === 'Export')!

  it('exports the cards of that book and none of the others', async () => {
    stored.contacts.value = [cardIn(A, 'mine-1'), cardIn(A, 'mine-2'), cardIn(B, 'theirs')]
    const wrapper = mountWithGettext(AddressBookManager)
    captureExport()

    await exportButtonFor(wrapper, 0).trigger('click')

    expect(exported).toContain('mine-1')
    expect(exported).toContain('mine-2')
    expect(exported).not.toContain('theirs')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('names the file after the book it exported', async () => {
    stored.contacts.value = [cardIn(B, 'c1')]
    const wrapper = mountWithGettext(AddressBookManager)
    const anchor = captureExport()

    await exportButtonFor(wrapper, 1).trigger('click')

    expect(anchor.download).toBe('Work.vcf')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('keeps a book name with a slash in it out of the file name', async () => {
    api.addressBooks = [
      { href: A, displayName: 'Home/Work: "mixed"' },
      { href: B, displayName: 'Work' }
    ]
    stored.contacts.value = [cardIn(A, 'c1')]
    const wrapper = mountWithGettext(AddressBookManager)
    const anchor = captureExport()

    await exportButtonFor(wrapper, 0).trigger('click')

    expect(anchor.download).toBe('Home_Work_ _mixed_.vcf')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
})
