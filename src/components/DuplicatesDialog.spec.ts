// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import type { Contact } from '../types/contact'
import type { DuplicateGroup } from '../utils/duplicates'

class ContactConflictError extends Error {
  constructor() {
    super('etag mismatch')
    this.name = 'ContactConflictError'
  }
}

const updateContact = vi.fn(() => Promise.resolve('"new-etag"'))
const deleteContactEntry = vi.fn(() => Promise.resolve())

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({ updateContact, deleteContactEntry, ContactConflictError })
}))

const { default: DuplicatesDialog } = await import('./DuplicatesDialog.vue')

const contact = (uid: string, name: string): Contact => ({
  uid,
  href: `https://cloud.example.com/carddav/u-1/book/${uid}.vcf`,
  etag: `"etag-${uid}"`,
  displayName: name,
  emails: [{ value: `${uid}@example.com`, type: 'home' }],
  phones: [],
  addresses: [],
  raw: `BEGIN:VCARD\r\nUID:${uid}\r\nFN:${name}\r\nEND:VCARD`
})

const groups = (): DuplicateGroup[] => [
  { key: 'ana', contacts: [contact('a1', 'Ana Pérez'), contact('a2', 'Ana Pérez')] },
  { key: 'bea', contacts: [contact('b1', 'Bea Ruiz'), contact('b2', 'Bea Ruiz')] }
]

/** The footer confirm button, which is "Merge all" while the list is shown. */
const confirm = (w: ReturnType<typeof mountWithGettext>) =>
  w.find('.oc-modal-body-actions-confirm')

const settle = async (w: ReturnType<typeof mountWithGettext>) => {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await w.vm.$nextTick()
}

beforeEach(() => {
  updateContact.mockClear()
  updateContact.mockResolvedValue('"new-etag"')
  deleteContactEntry.mockClear()
  deleteContactEntry.mockResolvedValue(undefined)
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:copy',
    revokeObjectURL: () => {}
  })
})

describe('DuplicatesDialog', () => {
  it('lists the groups it was given', () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })

    expect(wrapper.find('.oc-modal-title-text').text()).toBe('Duplicate contacts')
    expect(wrapper.text()).toContain('2 group(s) of duplicate contacts found')
  })

  it('does not merge anything on the first press of Merge all', async () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })

    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    // A merge deletes contacts and the server has no trash, so the first press
    // only asks. Merging here would make a single mis-click destructive.
    expect(updateContact).not.toHaveBeenCalled()
    expect(deleteContactEntry).not.toHaveBeenCalled()
    expect(wrapper.find('.oc-modal-title-text').text()).toBe('Merge all duplicates')
  })

  it('writes the merged contact before deleting the others', async () => {
    const order: string[] = []
    updateContact.mockImplementation(() => {
      order.push('update')
      return Promise.resolve('"new-etag"')
    })
    deleteContactEntry.mockImplementation(() => {
      order.push('delete')
      return Promise.resolve()
    })
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })

    await confirm(wrapper).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    // Deleting first and then failing to write loses the data outright, so the
    // order is the safety property, not an implementation detail.
    expect(order[0]).toBe('update')
    expect(order).toEqual(['update', 'delete', 'update', 'delete'])
  })

  it('deletes only the duplicates, never the contact it merged into', async () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })

    await confirm(wrapper).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    const written = updateContact.mock.calls.map((c) => (c as unknown as string[])[0])
    const deleted = deleteContactEntry.mock.calls.map((c) => (c as unknown as string[])[0])
    expect(deleted).toHaveLength(2)
    for (const href of deleted) expect(written).not.toContain(href)
  })

  it('stops and reports when the base contact changed on the server', async () => {
    updateContact.mockRejectedValueOnce(new ContactConflictError())
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })

    await confirm(wrapper).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    // The merge was computed from a contact that is no longer the stored one,
    // so nothing may be deleted on its behalf.
    expect(deleteContactEntry).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('changed on the server')
  })

  it('asks the parent to reload even when the run failed half way', async () => {
    // First group merges, second one fails. Two contacts are already gone from
    // the server at that point, so a parent that does not reload goes on
    // showing them and the next action on one of them 404s.
    updateContact
      .mockResolvedValueOnce('"new-etag"')
      .mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })

    await confirm(wrapper).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    expect(deleteContactEntry).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('merged')).toHaveLength(1)
    expect(wrapper.text()).toContain('boom')
  })

  it('goes back to the list instead of closing while confirming', async () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    await wrapper.find('.oc-modal-title-actions-cancel').trigger('click')
    await settle(wrapper)

    expect(wrapper.emitted('close')).toBeUndefined()
    expect(wrapper.find('.oc-modal-title-text').text()).toBe('Duplicate contacts')
  })
})
