// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { mountWithGettext, textsOf } from '../test-utils/mount'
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
    loadContacts: vi.fn().mockResolvedValue(undefined)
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
    loadContacts: api.loadContacts
  })
}))

vi.mock('../composables/useContactStore', () => ({
  useContactStore: () => ({ contacts: { value: [] as Contact[] } })
}))

const AddressBookManager = (await import('./AddressBookManager.vue')).default

function buttonByText(wrapper: ReturnType<typeof mountWithGettext>, text: string) {
  const btn = wrapper
    .findAll('button')
    .find((b) => b.text().replace(/\s+/g, ' ').trim() === text)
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
})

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
