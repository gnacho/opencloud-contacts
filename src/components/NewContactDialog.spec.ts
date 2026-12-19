// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import { CardDAVError } from '../utils/carddav-error'

const putContact = vi.fn(() => Promise.resolve('https://cloud.example.com/carddav/u-1/book/x.vcf'))
const setContacts = vi.fn()

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({ putContact })
}))

vi.mock('../composables/useContactStore', () => ({
  useContactStore: () => ({
    contacts: { value: [] as unknown[] },
    knownGroups: { value: [] as string[] },
    setContacts
  })
}))

const { default: NewContactDialog } = await import('./NewContactDialog.vue')

const confirm = (w: ReturnType<typeof mountWithGettext>) => w.find('.oc-modal-body-actions-confirm')

/**
 * Types into the field the given label names, the way a user does: find the
 * label, follow its `for` to the control. A field whose label points nowhere
 * cannot be found this way, which is the point: the same association a screen
 * reader needs is the one the test relies on.
 */
async function fill(w: ReturnType<typeof mountWithGettext>, label: string, value: string) {
  const row = w.findAll('label').find((l) => l.text().includes(label))
  if (!row) throw new Error(`no label reading ${label}`)
  const id = row.attributes('for')
  if (!id) throw new Error(`the label ${label} is not associated with any control`)
  await w.find(`#${CSS.escape(id)}`).setValue(value)
}

/** Press the button whose label reads exactly this. */
const press = async (w: ReturnType<typeof mountWithGettext>, label: string) => {
  const button = w.findAll('button').find((b) => b.text().trim() === label)
  if (!button) throw new Error(`no button reading ${label}`)
  await button.trigger('click')
}

beforeEach(() => {
  putContact.mockClear()
  putContact.mockResolvedValue('https://cloud.example.com/carddav/u-1/book/x.vcf')
  setContacts.mockClear()
})

describe('NewContactDialog', () => {
  it('cannot be confirmed while the form is empty', () => {
    const wrapper = mountWithGettext(NewContactDialog)

    expect(wrapper.find('.oc-modal-title-text').text()).toBe('New contact')
    // A contact with no name and no address is not a contact; letting the
    // button through would write a card called "Unknown" to the server.
    expect(confirm(wrapper).attributes('disabled')).toBeDefined()
  })

  it('becomes confirmable once there is something to save', async () => {
    const wrapper = mountWithGettext(NewContactDialog)

    await fill(wrapper, 'First name', 'Ana')

    expect(confirm(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('derives the display name from the name parts when none was typed', async () => {
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'First name', 'Ana')
    await fill(wrapper, 'Last name', 'Pérez')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => putContact.mock.calls.length > 0, { timeout: 2000 })

    const [, vcard] = putContact.mock.calls[0] as unknown as [string, string]
    // FN is mandatory in both vCard versions (RFC 2426 3.1.1), so it has to be
    // derived rather than left to the server to reject.
    expect(vcard).toContain('FN:Ana Pérez')
    expect(vcard).toContain('N:Pérez;Ana;;;')
  })

  it('files the contact under no group at all', async () => {
    // A group name is data, not interface: a translated default writes
    // CATEGORIES:Todos on a Spanish install and CATEGORIES:All on an English
    // one, for the same contact, and that value travels to every other client
    // through the vCard. CardDAV requires no group, so the default is none and
    // the user adds one deliberately.
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'First name', 'Ana')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => putContact.mock.calls.length > 0, { timeout: 2000 })

    const [, vcard] = putContact.mock.calls[0] as unknown as [string, string]
    expect(vcard).not.toContain('CATEGORIES')
  })

  it('offers no prefilled group row, so nothing is written by inaction', () => {
    // The group repeater renders one input per entry in the form, so a default
    // entry is also a visible row the user has to notice and delete.
    const wrapper = mountWithGettext(NewContactDialog)
    expect(wrapper.findAll('input[list="known-groups-new"]')).toHaveLength(0)
  })

  it('reports a failed write instead of pretending the contact exists', async () => {
    putContact.mockRejectedValueOnce(new CardDAVError('PUT', 507, 'Insufficient Storage'))
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'First name', 'Ana')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => wrapper.text().includes('out of space'), { timeout: 2000 })

    expect(wrapper.emitted('created')).toBeUndefined()
    expect(setContacts).not.toHaveBeenCalled()
  })

  it('stores the contact with the href the server gave it', async () => {
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'First name', 'Ana')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => setContacts.mock.calls.length > 0, { timeout: 2000 })

    const [list] = setContacts.mock.calls[0] as unknown as [{ href?: string }[]]
    // Without the href the row is in the list but Edit and Delete have nothing
    // to act on until a full reload happens.
    expect(list[0].href).toBe('https://cloud.example.com/carddav/u-1/book/x.vcf')
    expect(wrapper.emitted('created')).toHaveLength(1)
  })

  it('names every field it labels', () => {
    const wrapper = mountWithGettext(NewContactDialog)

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

  it('files the card under the same uid the card declares', async () => {
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'First name', 'Ana')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => putContact.mock.calls.length > 0, { timeout: 2000 })

    const [uid, vcard] = putContact.mock.calls[0] as unknown as [string, string]
    // The file name and the UID inside are two separate arguments here, and
    // the rest of the app keys contacts off the UID while CardDAV keys them
    // off the path. A card filed under a different uid than it declares is
    // findable by neither.
    expect(uid).toBeTruthy()
    expect(vcard).toContain(`UID:${uid}`)
  })

  it('names a contact that was given nothing but a company', async () => {
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'Organisation', 'Domatix')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => putContact.mock.calls.length > 0, { timeout: 2000 })

    const [, vcard] = putContact.mock.calls[0] as unknown as [string, string]
    // A supplier with no contact person is an ordinary entry in an address
    // book, and FN is mandatory, so the company name has to fill it rather
    // than the card going out as "Unknown".
    expect(vcard).toContain('FN:Domatix')
  })

  it('stops filling the display name once it has been written by hand', async () => {
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'Display name', 'Dr. Ana Pérez')
    await fill(wrapper, 'First name', 'Ana')
    await fill(wrapper, 'Last name', 'Pérez')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => putContact.mock.calls.length > 0, { timeout: 2000 })

    const [, vcard] = putContact.mock.calls[0] as unknown as [string, string]
    // The derived name is a convenience, not a correction. Overwriting what
    // the user typed is how a title or a middle name silently disappears.
    expect(vcard).toContain('FN:Dr. Ana Pérez')
  })

  it('drops the empty rows the form leaves behind', async () => {
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'First name', 'Ana')
    await press(wrapper, 'Add email')
    await press(wrapper, 'Add phone')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => putContact.mock.calls.length > 0, { timeout: 2000 })

    const [, vcard] = putContact.mock.calls[0] as unknown as [string, string]
    // Pressing Add and then changing your mind is normal. An empty EMAIL or
    // TEL line is a property with no value, which other clients show as a
    // blank row the user cannot delete from here.
    expect(vcard).not.toContain('EMAIL')
    expect(vcard).not.toContain('TEL')
  })

  it('cannot be saved twice by pressing the button again', async () => {
    let release: () => void = () => {}
    putContact.mockImplementationOnce(
      () => new Promise<string>((resolve) => (release = () => resolve('/carddav/x.vcf')))
    )
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'First name', 'Ana')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => confirm(wrapper).attributes('disabled') !== undefined, {
      timeout: 2000
    })
    await confirm(wrapper).trigger('click')

    // Two PUTs with two different uids leave the contact in the book twice,
    // and the duplicate has to be found and merged by hand afterwards.
    expect(putContact).toHaveBeenCalledTimes(1)
    release()
  })

  it('stays open after a failure so the typing is not lost', async () => {
    putContact.mockRejectedValueOnce(new CardDAVError('PUT', 507, 'Insufficient Storage'))
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'First name', 'Ana')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => wrapper.text().includes('out of space'), { timeout: 2000 })

    // Closing on failure throws away everything that was typed, and the error
    // would be reported over a screen the user can no longer act on.
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(confirm(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('announces the contact it stored, not a copy without the href', async () => {
    const wrapper = mountWithGettext(NewContactDialog)
    await fill(wrapper, 'First name', 'Ana')

    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => (wrapper.emitted('created') ?? []).length > 0, { timeout: 2000 })

    const [created] = wrapper.emitted('created')![0] as [{ href?: string; raw?: string }]
    // The parent navigates to what it is handed. Without the href and the raw
    // card it navigates to a contact that cannot be edited until a reload.
    expect(created.href).toBe('https://cloud.example.com/carddav/u-1/book/x.vcf')
    expect(created.raw).toContain('BEGIN:VCARD')
  })
})
