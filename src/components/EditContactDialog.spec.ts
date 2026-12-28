// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import type { Contact } from '../types/contact'

/** The error the composable throws on a 412, re-created here because the test
 *  mocks the composable that owns it. */
class ContactConflictError extends Error {
  constructor() {
    super('etag mismatch')
    this.name = 'ContactConflictError'
  }
}

const updateContact = vi.fn(() => Promise.resolve('"new-etag"'))
const loadContacts = vi.fn(() => Promise.resolve())
const setContacts = vi.fn()

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({ updateContact, loadContacts, ContactConflictError })
}))

/** The list the dialog looks itself up in to write the save back. A test that
 *  needs the contact to be in it puts it here. */
const storeContacts = { value: [] as Contact[] }

vi.mock('../composables/useContactStore', () => ({
  useContactStore: () => ({
    contacts: storeContacts,
    knownGroups: { value: [] as string[] },
    setContacts
  })
}))

const { default: EditContactDialog } = await import('./EditContactDialog.vue')

/**
 * A contact carrying several things the form never renders: a middle name, a
 * department, a custom field and two unrecognized property lines. Saving must
 * not drop any of them.
 */
const contact = (over: Partial<Contact> = {}): Contact => ({
  uid: 'u-1',
  href: 'https://cloud.example.com/carddav/u-1/book/u-1.vcf',
  etag: '"old-etag"',
  displayName: 'Ana Pérez',
  firstName: 'Ana',
  lastName: 'Pérez',
  middleName: 'María',
  department: 'Sales',
  custom1: 'kept',
  emails: [{ value: 'ana@example.com', type: 'work' }],
  phones: [],
  addresses: [],
  raw: 'BEGIN:VCARD\r\nEND:VCARD',
  unrecognized: ['X-SPOUSE:Bea', 'IMPP:xmpp:ana@example.com'],
  ...over
})

beforeEach(() => {
  updateContact.mockClear()
  updateContact.mockResolvedValue('"new-etag"')
  loadContacts.mockClear()
  setContacts.mockClear()
  storeContacts.value = []
})

describe('EditContactDialog', () => {
  it('opens on the contact it was given', () => {
    const wrapper = mountWithGettext(EditContactDialog, { contact: contact() })

    expect(wrapper.find('.oc-modal-title-text').text()).toBe('Edit contact')
    const values = wrapper.findAll('input').map((i) => (i.element as HTMLInputElement).value)
    expect(values).toContain('Ana Pérez')
    expect(values).toContain('ana@example.com')
  })

  it('writes to the contact own href with its etag as the precondition', async () => {
    const wrapper = mountWithGettext(EditContactDialog, { contact: contact() })

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(updateContact).toHaveBeenCalledTimes(1)
    const [href, , etag] = updateContact.mock.calls[0] as unknown as [string, string, string]
    expect(href).toBe('https://cloud.example.com/carddav/u-1/book/u-1.vcf')
    // Without the etag the update is unconditional and silently overwrites a
    // change made elsewhere, which is the whole point of the 412 path below.
    expect(etag).toBe('"old-etag"')
  })

  /** Save and return the BDAY line of the card that was uploaded. */
  async function savedBirthday(wrapper: ReturnType<typeof mountWithGettext>) {
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    const [, vcard] = updateContact.mock.calls[0] as unknown as [string, string, string]
    return vcard.split('\r\n').find((line) => line.startsWith('BDAY')) ?? 'no BDAY line'
  }

  it('shows the day and month of a birthday whose year is not known', () => {
    // A date input cannot say "no year", so the field rendered blank for a
    // contact who has a birthday and the user could not see or fix it (#244).
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({ birthday: '--0504' })
    })

    const input = wrapper.find('input[type="date"]').element as HTMLInputElement
    expect(input.value).toBe(`${new Date().getFullYear()}-05-04`)
    expect((wrapper.find('.edit-check input').element as HTMLInputElement).checked).toBe(true)
  })

  it('does not turn the stand-in year into a real one on save', async () => {
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({ birthday: '--0504' })
    })

    expect(await savedBirthday(wrapper)).toBe('BDAY:--0504')
  })

  it('keeps the year unknown when the date is edited but the box is left ticked', async () => {
    // The old behaviour lost the birthday entirely as soon as the field was
    // touched, because the blank input saved as an empty value.
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({ birthday: '--0504' })
    })

    await wrapper.find('input[type="date"]').setValue(`${new Date().getFullYear()}-07-09`)

    expect(await savedBirthday(wrapper)).toBe('BDAY:--0709')
  })

  it('lets the user say the year of a known birthday is not known after all', async () => {
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({ birthday: '19850504' })
    })

    expect((wrapper.find('.edit-check input').element as HTMLInputElement).checked).toBe(false)
    await wrapper.find('.edit-check input').setValue(true)

    expect(await savedBirthday(wrapper)).toBe('BDAY:--0504')
  })

  it('leaves a known birthday alone', async () => {
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({ birthday: '19850504' })
    })

    expect((wrapper.find('input[type="date"]').element as HTMLInputElement).value).toBe(
      '1985-05-04'
    )
    expect(await savedBirthday(wrapper)).toBe('BDAY:19850504')
  })

  it('does not insert dashes into a birthday that is not a date', async () => {
    // Opening a contact and saving, without touching the field, used to rewrite
    // `san juan` as `san -ju-an`: the check was eight characters, not eight
    // digits (#245).
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({ birthday: 'san juan' })
    })

    expect(await savedBirthday(wrapper)).toBe('BDAY:san juan')
  })

  it('does not throw away a birthday that is not a date at all', async () => {
    // BDAY is allowed to carry free text, and the builder writes it through, so
    // the field is not empty and the checkbox is offered. Ticking it cannot be
    // the thing that deletes what the card says.
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({ birthday: 'san juan' })
    })

    await wrapper.find('.edit-check input').setValue(true)

    expect(await savedBirthday(wrapper)).toBe('BDAY:san juan')
  })

  it('does not offer the checkbox when there is no birthday to qualify', () => {
    const wrapper = mountWithGettext(EditContactDialog, { contact: contact() })

    expect(wrapper.find('.edit-check').exists()).toBe(false)
  })

  it('still deletes a birthday the user clears', async () => {
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({ birthday: '--0504' })
    })

    await wrapper.find('input[type="date"]').setValue('')

    expect(await savedBirthday(wrapper)).toBe('no BDAY line')
  })

  it('keeps the fields the form does not show', async () => {
    const wrapper = mountWithGettext(EditContactDialog, { contact: contact() })

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))

    const [, vcard] = updateContact.mock.calls[0] as unknown as [string, string, string]
    // None of these four has an input in this dialog. Saving a contact edited
    // here must not be the thing that erases them from the server.
    expect(vcard).toContain('X-SPOUSE:Bea')
    expect(vcard).toContain('IMPP:xmpp:ana@example.com')
    expect(vcard).toContain('María')
    expect(vcard).toContain('Sales')
  })

  it('keeps an address that only has a post office box or a flat number', async () => {
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({
        addresses: [
          { poBox: 'Apartado 42', type: 'WORK' },
          { extended: 'Piso 3 puerta B', type: 'HOME' },
          { street: 'Calle Mayor 1', city: 'Madrid', postalCode: '28001', country: 'ES' }
        ]
      })
    })

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))

    const [, vcard] = updateContact.mock.calls[0] as unknown as [string, string, string]
    // This dialog has no address fields at all: it copies them in and writes
    // them back. Two of these three used to be filtered out on the way back,
    // so editing a phone number deleted addresses the user never saw (#218).
    expect(vcard).toContain('Apartado 42')
    expect(vcard).toContain('Piso 3 puerta B')
    expect(vcard).toContain('Calle Mayor 1')
    expect(vcard.split(/\r?\n/).filter((l) => l.startsWith('ADR'))).toHaveLength(3)
  })

  it('drops an address with nothing in it', async () => {
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({ addresses: [{ type: 'HOME' }, { street: 'Calle Mayor 1' }] })
    })

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))

    const [, vcard] = updateContact.mock.calls[0] as unknown as [string, string, string]
    // The other half: `ADR;TYPE=HOME:;;;;;;` says nothing and writing it back
    // every time would grow the card with empty properties.
    expect(vcard.split(/\r?\n/).filter((l) => l.startsWith('ADR'))).toHaveLength(1)
  })

  it('reports a conflict instead of reporting a save', async () => {
    updateContact.mockRejectedValueOnce(new ContactConflictError())
    const wrapper = mountWithGettext(EditContactDialog, { contact: contact() })

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.vm.$nextTick()

    // The contact on the server is not the one that was loaded, so the save
    // did not happen and the dialog must not pretend it did.
    expect(wrapper.emitted('saved')).toBeUndefined()
    expect(wrapper.text()).toContain('changed on the server or on another device')
    expect(wrapper.find('.reload-btn').exists()).toBe(true)
  })

  it('reloads from the server when the conflict offer is taken', async () => {
    updateContact.mockRejectedValueOnce(new ContactConflictError())
    const wrapper = mountWithGettext(EditContactDialog, { contact: contact() })
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.vm.$nextTick()

    await wrapper.find('.reload-btn').trigger('click')

    expect(loadContacts).toHaveBeenCalledTimes(1)
  })

  it('closes without saving when cancelled', async () => {
    const wrapper = mountWithGettext(EditContactDialog, { contact: contact() })

    await wrapper.find('.oc-modal-title-actions-cancel').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(updateContact).not.toHaveBeenCalled()
  })

  it('keeps a photo it never displayed when the contact is saved untouched', async () => {
    // A photo the parser declines to model - a URL, a second one, base64 it
    // cannot read - is preserved as a raw line and never reaches the picture
    // field, which therefore opens empty. Opening such a contact and pressing
    // Save is not an edit, and used to delete the photo.
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({
        photoUrl: undefined,
        unrecognized: ['PHOTO;VALUE=URI:https://example.com/face.jpg']
      })
    })

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))

    const [, vcard] = updateContact.mock.calls[0] as unknown as [string, string, string]
    expect(vcard).toContain('PHOTO;VALUE=URI:https://example.com/face.jpg')
  })

  it('takes the preserved photos along when the displayed one is removed', async () => {
    // Here the empty field is a removal: the user saw a picture and cleared
    // it, so a hidden one left behind would put a different face on the
    // contact at the next read.
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({
        photoUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        unrecognized: ['PHOTO;VALUE=URI:https://example.com/face.jpg']
      })
    })

    await wrapper.findComponent({ name: 'avatar-upload' }).vm.$emit('update:modelValue', '')
    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))

    const [, vcard] = updateContact.mock.calls[0] as unknown as [string, string, string]
    expect(vcard).not.toContain('PHOTO')
  })

  it('cannot be saved twice by pressing the button again', async () => {
    let release: () => void = () => {}
    updateContact.mockImplementationOnce(
      () => new Promise<string>((resolve) => (release = () => resolve('"new-etag"')))
    )
    const wrapper = mountWithGettext(EditContactDialog, { contact: contact() })
    const confirm = () => wrapper.find('.oc-modal-body-actions-confirm')

    await confirm().trigger('click')
    await vi.waitUntil(() => confirm().attributes('disabled') !== undefined, { timeout: 2000 })
    await confirm().trigger('click')

    // Two PUTs of the same card race each other, and the second carries an
    // etag the first has already replaced.
    expect(updateContact).toHaveBeenCalledTimes(1)
    release()
  })

  it('stores the etag the save returned, not the one it sent', async () => {
    const stored = contact()
    storeContacts.value = [stored]
    const wrapper = mountWithGettext(EditContactDialog, { contact: stored })

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await vi.waitUntil(() => setContacts.mock.calls.length > 0, { timeout: 2000 })

    // Keeping the old etag makes the next save of the same contact fail with a
    // 412 the user cannot explain, having changed nothing in between.
    const list = setContacts.mock.calls[0][0] as Contact[]
    expect(list.find((c) => c.uid === 'u-1')?.etag).toBe('"new-etag"')
  })

  it('names every field it labels', () => {
    const wrapper = mountWithGettext(EditContactDialog, { contact: contact() })

    const labels = wrapper.findAll('label')
    expect(labels.length).toBeGreaterThan(0)
    for (const label of labels) {
      const id = label.attributes('for')
      // A <label> that neither carries `for` nor wraps its control is
      // decorative text: clicking it focuses nothing and a screen reader
      // announces the field as unlabelled. Every label here had that defect.
      expect(id, `unassociated label: ${label.text()}`).toBeTruthy()
      expect(wrapper.find(`#${CSS.escape(id as string)}`).exists()).toBe(true)
    }
  })

  it('keeps a typed website typed when the user saves without touching it', async () => {
    // The editor used to hold websites as plain strings, which made a save a
    // one-way door for `URL;TYPE=HOME` and for any parameter the app does not
    // model (#268).
    const wrapper = mountWithGettext(EditContactDialog, {
      contact: contact({
        websites: [{ value: 'https://ana.example', type: 'HOME', extraParams: ['X-KEEP=1'] }]
      })
    })

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    const [, vcard] = updateContact.mock.calls[0] as unknown as [string, string, string]
    expect(vcard).toContain('URL;TYPE=HOME;X-KEEP=1:https://ana.example')
  })
})
