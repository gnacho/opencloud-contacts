// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, nextTick } from 'vue'

import EditContactDialog from './EditContactDialog.vue'
import { mountWithGettext } from '../test-utils/mount'
import { parseVCard } from '../utils/vcard-parser'
import type { Contact } from '../types/contact'

/**
 * The save path: everything this dialog writes back goes through one PUT of a
 * whole vCard, so what the form does not carry is what the server loses. The
 * tests are about what survives a save nobody meant to be an edit.
 */

const updateContact = vi.fn()
const loadContacts = vi.fn()

class ContactConflictError extends Error {}

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({ updateContact, loadContacts, ContactConflictError })
}))

const contacts = ref<Contact[]>([])
const setContacts = vi.fn((list: Contact[]) => {
  contacts.value = list
})

vi.mock('../composables/useContactStore', () => ({
  useContactStore: () => ({ contacts, setContacts })
}))

const card = (...lines: string[]): string =>
  ['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD'].join('\r\n')

/** A contact as the app holds it: parsed from a real card, with its href. */
function fromCard(raw: string): Contact {
  return { ...parseVCard(raw, 'fallback'), href: '/carddav/one.vcf', etag: '"1"', raw }
}

const simple = () =>
  fromCard(card('FN:Ana Pérez', 'EMAIL;TYPE=INTERNET:ana@example.com', 'UID:uid-1'))

async function mountDialog(contact: Contact) {
  const wrapper = mountWithGettext(EditContactDialog, { contact })
  await nextTick()
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountDialog>>

const confirm = (w: Wrapper) => w.find('.oc-modal-confirm')

/** The vCard the dialog sent, parsed back into a contact. */
function sent(): Contact {
  expect(updateContact).toHaveBeenCalledOnce()
  return parseVCard(updateContact.mock.calls[0][1] as string, 'fallback')
}

async function save(w: Wrapper) {
  await confirm(w).trigger('click')
  await vi.waitFor(() => expect(updateContact).toHaveBeenCalled())
}

beforeEach(() => {
  vi.clearAllMocks()
  contacts.value = []
  updateContact.mockResolvedValue('"2"')
  loadContacts.mockResolvedValue(undefined)
})

describe('EditContactDialog', () => {
  it('mounts and shows the contact in the form', async () => {
    const wrapper = await mountDialog(simple())

    expect(wrapper.find('.oc-modal').exists()).toBe(true)
    expect(wrapper.find('.oc-modal-title').text()).toBe('Edit contact')
    const values = wrapper.findAll('input').map((i) => (i.element as HTMLInputElement).value)
    expect(values).toContain('ana@example.com')
  })

  it('keeps a photo it never showed when the contact is saved untouched', async () => {
    // Opening a card and pressing Save is not an edit, and used to delete the
    // photo the parser had declined to display.
    const contact = fromCard(
      card('FN:Ana Pérez', 'PHOTO;VALUE=URI:https://example.com/face.jpg', 'UID:uid-1')
    )
    const wrapper = await mountDialog(contact)

    await save(wrapper)

    expect(updateContact.mock.calls[0][1]).toContain('PHOTO;VALUE=URI:https://example.com/face.jpg')
  })

  it('takes the preserved photos along when the shown one is removed', async () => {
    // Here the empty field IS a removal: the user saw a picture and cleared
    // it, so leaving a hidden one behind would put a face back on the contact.
    const contact = fromCard(
      card(
        'FN:Ana Pérez',
        'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRg==',
        'PHOTO;VALUE=URI:https://example.com/face.jpg',
        'UID:uid-1'
      )
    )
    expect(contact.photoUrl).toBeTruthy()
    const wrapper = await mountDialog(contact)

    await wrapper.findComponent({ name: 'avatar-upload' }).vm.$emit('update:modelValue', '')
    await save(wrapper)

    expect(updateContact.mock.calls[0][1]).not.toContain('PHOTO')
  })

  it('keeps the preferred flag and the deeper ORG levels', async () => {
    const contact = fromCard(
      card(
        'FN:Ana Pérez',
        'EMAIL;TYPE=INTERNET,PREF:ana@example.com',
        'TEL;TYPE=CELL:+34600000000',
        'ORG:Company;Department;Team',
        'UID:uid-1'
      )
    )
    const wrapper = await mountDialog(contact)

    await save(wrapper)
    const out = sent()

    expect(out.emails[0].pref).toBe(true)
    expect(out.orgUnits).toEqual(['Team'])
  })

  it('keeps the properties it does not model at all', async () => {
    const contact = fromCard(
      card('FN:Ana Pérez', 'item1.X-ABLABEL:Work direct', 'REV:20260102T030405Z', 'UID:uid-1')
    )
    const wrapper = await mountDialog(contact)

    await save(wrapper)

    expect(updateContact.mock.calls[0][1]).toContain('item1.X-ABLABEL:Work direct')
  })

  it('sends the etag it read, so a change underneath is caught', async () => {
    const wrapper = await mountDialog(simple())

    await save(wrapper)

    expect(updateContact.mock.calls[0][0]).toBe('/carddav/one.vcf')
    expect(updateContact.mock.calls[0][2]).toBe('"1"')
  })

  it('writes an edited field and leaves the rest of the card alone', async () => {
    const contact = fromCard(
      card('FN:Ana Pérez', 'EMAIL;TYPE=INTERNET:ana@example.com', 'NOTE:Met at work', 'UID:uid-1')
    )
    const wrapper = await mountDialog(contact)

    const email = wrapper
      .findAll('input')
      .find((i) => (i.element as HTMLInputElement).value === 'ana@example.com')!
    await email.setValue('ana@new.example.com')

    await save(wrapper)
    const out = sent()

    expect(out.emails[0].value).toBe('ana@new.example.com')
    expect(out.note).toBe('Met at work')
  })

  it('tells the user to reload when the card changed under the edit', async () => {
    updateContact.mockRejectedValueOnce(new ContactConflictError('412'))
    const wrapper = await mountDialog(simple())

    await save(wrapper)
    await nextTick()

    // A conflict is not an error to shrug at: saving over it erases whatever
    // the phone or the other tab had just written.
    expect(wrapper.find('.reload-btn').exists()).toBe(true)
    expect(wrapper.find('.edit-error').text()).toContain('changed on the server')
    expect(wrapper.emitted('saved')).toBeUndefined()
    expect(setContacts).not.toHaveBeenCalled()
  })

  it('replaces the stale copy and closes when the conflict is resolved', async () => {
    updateContact.mockRejectedValueOnce(new ContactConflictError('412'))
    const wrapper = await mountDialog(simple())
    await save(wrapper)
    await nextTick()

    await wrapper.find('.reload-btn').trigger('click')
    await vi.waitFor(() => expect(wrapper.emitted('close')).toHaveLength(1))

    expect(loadContacts).toHaveBeenCalledOnce()
  })

  it('shows a plain failure as itself, without offering a reload', async () => {
    updateContact.mockRejectedValueOnce(new Error('507 Insufficient Storage'))
    const wrapper = await mountDialog(simple())

    await save(wrapper)
    await nextTick()

    expect(wrapper.find('.edit-error').text()).toContain('507 Insufficient Storage')
    expect(wrapper.find('.reload-btn').exists()).toBe(false)
  })

  it('cannot be saved twice by pressing the button again', async () => {
    let release: () => void = () => {}
    updateContact.mockImplementationOnce(
      () => new Promise<string>((resolve) => (release = () => resolve('"2"')))
    )
    const wrapper = await mountDialog(simple())

    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(confirm(wrapper).attributes('disabled')).toBeDefined())
    await confirm(wrapper).trigger('click')

    expect(updateContact).toHaveBeenCalledOnce()
    release()
  })

  it('puts the saved contact back in the store, raw and etag included', async () => {
    const contact = simple()
    contacts.value = [contact]
    const wrapper = await mountDialog(contact)

    await save(wrapper)
    await vi.waitFor(() => expect(setContacts).toHaveBeenCalled())

    const stored = (setContacts.mock.calls[0][0] as Contact[])[0]
    expect(stored.etag).toBe('"2"')
    expect(stored.raw).toBe(updateContact.mock.calls[0][1])
  })

  it('closes without saving when it is cancelled', async () => {
    const wrapper = await mountDialog(simple())

    await wrapper.find('.oc-modal-cancel').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(updateContact).not.toHaveBeenCalled()
  })

  it('derives a display name rather than saving an unnamed contact', async () => {
    const contact = fromCard(card('FN:Ana Pérez', 'UID:uid-1'))
    const wrapper = await mountDialog(contact)

    const name = wrapper
      .findAll('input')
      .find((i) => (i.element as HTMLInputElement).value === 'Ana Pérez')!
    await name.setValue('')

    await save(wrapper)

    // An empty FN is a contact that shows up blank in every client, so the
    // dialog falls back to whatever else identifies the person.
    expect(sent().displayName).not.toBe('')
  })
})
