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

vi.mock('../composables/useContactStore', () => ({
  useContactStore: () => ({
    contacts: { value: [] as Contact[] },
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
})
