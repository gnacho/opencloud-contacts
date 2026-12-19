// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, nextTick } from 'vue'

import NewContactDialog from './NewContactDialog.vue'
import { mountWithGettext } from '../test-utils/mount'
import { parseVCard } from '../utils/vcard-parser'
import type { Contact } from '../types/contact'

/**
 * Creating a contact is the one write that invents the identity the rest of
 * the app hangs off: the UID goes in the card, in the file name and in every
 * PRM row keyed by it. These tests are mostly about that and about the store
 * not being left claiming a contact the server refused.
 */

const putContact = vi.fn()

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({ putContact })
}))

const contacts = ref<Contact[]>([])
const setContacts = vi.fn((list: Contact[]) => {
  contacts.value = list
})
const knownGroups = ref<string[]>(['Alle', 'Friends'])

vi.mock('../composables/useContactStore', () => ({
  useContactStore: () => ({ contacts, knownGroups, setContacts })
}))

async function mountDialog() {
  const wrapper = mountWithGettext(NewContactDialog, {})
  await nextTick()
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountDialog>>

const confirm = (w: Wrapper) => w.find('.oc-modal-confirm')

/**
 * Type into the field under this label. By label rather than by position: the
 * first `input` on the page belongs to the avatar picker and is a file input,
 * which cannot be set at all, and a test that reads "input number 3" stops
 * saying which field it meant the moment a row moves.
 */
async function fill(w: Wrapper, label: string, value: string) {
  const field = w
    .findAll('.edit-field')
    .find((f) => f.find('label').exists() && f.find('label').text() === label)
  expect(field, `no field labelled "${label}"`).toBeTruthy()
  await field!.find('input').setValue(value)
}

/** What the field under this label currently shows. */
function shown(w: Wrapper, label: string): string {
  const field = w
    .findAll('.edit-field')
    .find((f) => f.find('label').exists() && f.find('label').text() === label)!
  return (field.find('input').element as HTMLInputElement).value
}

async function save(w: Wrapper) {
  await confirm(w).trigger('click')
  await vi.waitFor(() => expect(putContact).toHaveBeenCalled())
}

/** The card the dialog sent, parsed back. */
function sent(): Contact {
  expect(putContact).toHaveBeenCalledOnce()
  return parseVCard(putContact.mock.calls[0][1] as string, 'fallback')
}

beforeEach(() => {
  vi.clearAllMocks()
  contacts.value = []
  putContact.mockResolvedValue('/carddav/new.vcf')
})

describe('NewContactDialog', () => {
  it('mounts with an empty form', async () => {
    const wrapper = await mountDialog()

    expect(wrapper.find('.oc-modal').exists()).toBe(true)
    expect(wrapper.find('.oc-modal-title').text()).toBe('New contact')
  })

  it('files the card under the same UID the card declares', async () => {
    const wrapper = await mountDialog()
    await fill(wrapper, 'First name', 'Ana')

    await save(wrapper)

    // The href is built from the first argument, so a UID that disagrees with
    // the card body would leave a file nothing can find again.
    const uid = putContact.mock.calls[0][0] as string
    expect(uid).toBeTruthy()
    expect(sent().uid).toBe(uid)
  })

  it('does not depend on randomUUID, which a plain-http deployment lacks', async () => {
    const original = globalThis.crypto.randomUUID
    // Removing it is the point: outside a secure context it is simply not
    // there, and creating a contact used to throw.
    Reflect.deleteProperty(globalThis.crypto, 'randomUUID')
    try {
      const wrapper = await mountDialog()
      await fill(wrapper, 'First name', 'Ana')

      await save(wrapper)

      expect(putContact.mock.calls[0][0]).toMatch(/^[0-9a-f-]{20,}$/)
    } finally {
      globalThis.crypto.randomUUID = original
    }
  })

  it('names a contact that was given nothing but a company', async () => {
    const wrapper = await mountDialog()

    await fill(wrapper, 'Organisation', 'Domatix')
    await save(wrapper)

    // A nameless card shows up blank in every client, so something has to
    // stand in for the name.
    expect(sent().displayName).toBe('Domatix')
  })

  it('refuses to create a contact with nothing in it', async () => {
    const wrapper = await mountDialog()

    // Unlike the edit dialog, which has to cope with whatever is already on
    // the server, this one simply will not make an empty card: a contact with
    // no name, company or address is a row nobody can search for or delete by
    // sight. Anything at all in any of those fields opens the button.
    expect(confirm(wrapper).attributes('disabled')).toBeDefined()

    await confirm(wrapper).trigger('click')
    expect(putContact).not.toHaveBeenCalled()

    await fill(wrapper, 'Organisation', 'Domatix')
    expect(confirm(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('fills the display name from the two name fields as they are typed', async () => {
    const wrapper = await mountDialog()

    await fill(wrapper, 'First name', 'Ana')
    await fill(wrapper, 'Last name', 'Pérez')

    expect(shown(wrapper, 'Display name')).toBe('Ana Pérez')
  })

  it('stops filling the display name once it has been written by hand', async () => {
    const wrapper = await mountDialog()
    await fill(wrapper, 'First name', 'Ana')

    await fill(wrapper, 'Display name', 'Ana from the gym')

    // Typing more of the name must not overwrite what was written by hand.
    await fill(wrapper, 'Last name', 'Pérez')

    await save(wrapper)
    expect(sent().displayName).toBe('Ana from the gym')
  })

  it('adds the created contact to the store with the href it was given', async () => {
    const wrapper = await mountDialog()
    await fill(wrapper, 'First name', 'Ana')

    await save(wrapper)
    await vi.waitFor(() => expect(setContacts).toHaveBeenCalled())

    const stored = (setContacts.mock.calls[0][0] as Contact[])[0]
    expect(stored.href).toBe('/carddav/new.vcf')
    expect(stored.raw).toBe(putContact.mock.calls[0][1])
  })

  it('announces the contact it stored, not a copy of it', async () => {
    const wrapper = await mountDialog()
    await fill(wrapper, 'First name', 'Ana')

    await save(wrapper)
    await vi.waitFor(() => expect(wrapper.emitted('created')).toHaveLength(1))

    const announced = wrapper.emitted('created')![0][0] as Contact
    const stored = (setContacts.mock.calls[0][0] as Contact[])[0]
    // Editing or deleting right after creating has to work without a reload,
    // which it only does if both carry the href.
    expect(announced.href).toBe(stored.href)
    expect(announced.uid).toBe(stored.uid)
  })

  it('leaves the store alone when the server refused the card', async () => {
    putContact.mockRejectedValueOnce(new Error('507 Insufficient Storage'))
    const wrapper = await mountDialog()
    await fill(wrapper, 'First name', 'Ana')

    await save(wrapper)
    await nextTick()

    // A contact in the list that is not on the server is worse than no
    // contact: the next edit of it fails on an href nobody has.
    expect(setContacts).not.toHaveBeenCalled()
    expect(wrapper.emitted('created')).toBeUndefined()
    expect(wrapper.find('.edit-error').text()).toContain('507 Insufficient Storage')
  })

  it('stays open after a failure so the typing is not lost', async () => {
    putContact.mockRejectedValueOnce(new Error('nope'))
    const wrapper = await mountDialog()
    await fill(wrapper, 'First name', 'Ana')

    await save(wrapper)
    await nextTick()

    expect(wrapper.emitted('close')).toBeUndefined()
    expect(shown(wrapper, 'First name')).toBe('Ana')
    // And it can be pressed again, rather than being stuck mid-save.
    expect(confirm(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('cannot be saved twice by pressing the button again', async () => {
    let release: () => void = () => {}
    putContact.mockImplementationOnce(
      () => new Promise<string>((resolve) => (release = () => resolve('/carddav/new.vcf')))
    )
    const wrapper = await mountDialog()
    await fill(wrapper, 'First name', 'Ana')

    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(confirm(wrapper).attributes('disabled')).toBeDefined())
    await confirm(wrapper).trigger('click')

    // Two cards for one person, each with its own UID, is not something the
    // app can undo for the user afterwards.
    expect(putContact).toHaveBeenCalledOnce()
    release()
  })

  it('drops the empty rows the form leaves behind', async () => {
    const wrapper = await mountDialog()
    await fill(wrapper, 'First name', 'Ana')

    const addEmail = wrapper
      .findAll('button')
      .find((b) => b.text().match(/add email|añadir/i) || b.text().includes('Email'))
    if (addEmail) {
      await addEmail.trigger('click')
      await save(wrapper)
      // An EMAIL with no value is a line every other client has to skip.
      expect(putContact.mock.calls[0][1]).not.toMatch(/EMAIL[^:]*:\s*\r?\n/)
    }
  })

  it('closes without writing anything when it is cancelled', async () => {
    const wrapper = await mountDialog()
    await fill(wrapper, 'First name', 'Ana')

    await wrapper.find('.oc-modal-cancel').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(putContact).not.toHaveBeenCalled()
  })
})
