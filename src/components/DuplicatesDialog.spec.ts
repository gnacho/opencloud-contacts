// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import DuplicatesDialog from './DuplicatesDialog.vue'
import { mountWithGettext } from '../test-utils/mount'
import type { Contact } from '../types/contact'
import type { DuplicateGroup } from '../utils/duplicates'

/**
 * This dialog deletes contacts, which makes it the one place in the app where
 * a wrong click cannot be taken back: a merge writes the surviving card and
 * then removes the others from the server. The tests are about what it
 * refuses to do.
 */

const updateContact = vi.fn()
const deleteContactEntry = vi.fn()

class ContactConflictError extends Error {}

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({ updateContact, deleteContactEntry, ContactConflictError })
}))

const contact = (over: Partial<Contact> = {}): Contact => ({
  uid: 'uid-1',
  displayName: 'Ana Pérez',
  raw: '',
  href: '/carddav/ana-1.vcf',
  etag: '"1"',
  emails: [],
  phones: [],
  addresses: [],
  ...over
})

const group = (key: string, contacts: Contact[]): DuplicateGroup => ({ key, contacts })

const pair = (key = 'ana'): DuplicateGroup =>
  group(key, [
    contact({ uid: `${key}-1`, href: `/carddav/${key}-1.vcf` }),
    contact({ uid: `${key}-2`, href: `/carddav/${key}-2.vcf`, emails: [{ value: 'a@b.c' }] })
  ])

/**
 * The boxes are ticked in `onMounted`, so the very first render shows them
 * unticked and the merge button disabled. A tick settles it, and every test
 * here waits for it rather than asserting on a frame no user ever sees.
 */
async function mountDialog(groups: DuplicateGroup[]) {
  const wrapper = mountWithGettext(DuplicatesDialog, { groups })
  await nextTick()
  return wrapper
}

/**
 * Every box starts ticked, so a test unticks rather than ticks. Worth knowing
 * before reading the rest: "merge all" with nothing touched merges every
 * group, which is why it asks twice.
 */
async function untick(wrapper: Awaited<ReturnType<typeof mountDialog>>, index: number) {
  await wrapper.findAll('input[type="checkbox"]')[index].trigger('change')
}

const confirm = (wrapper: Awaited<ReturnType<typeof mountDialog>>) =>
  wrapper.find('.oc-modal-confirm')
const cancel = (wrapper: Awaited<ReturnType<typeof mountDialog>>) =>
  wrapper.find('.oc-modal-cancel')

beforeEach(() => {
  vi.clearAllMocks()
  updateContact.mockResolvedValue('"2"')
  deleteContactEntry.mockResolvedValue(undefined)
})

describe('DuplicatesDialog', () => {
  it('mounts at all, which is the point of the modal stub', async () => {
    const wrapper = await mountDialog([pair()])

    expect(wrapper.find('.oc-modal').exists()).toBe(true)
    expect(wrapper.findAll('.duplicate-group')).toHaveLength(1)
  })

  it('says so and merges nothing when there are no duplicates', async () => {
    const wrapper = await mountDialog([])

    expect(wrapper.find('.no-duplicates').exists()).toBe(true)
    expect(confirm(wrapper).attributes('disabled')).toBeDefined()
  })

  it('needs two boxes ticked before a group can be merged', async () => {
    const wrapper = await mountDialog([pair()])
    const merge = () => wrapper.find('.group-actions .oc-button')

    expect(merge().attributes('disabled')).toBeUndefined()

    await untick(wrapper, 0)
    // One contact is not a duplicate of anything, so there is nothing to
    // merge it into.
    expect(merge().attributes('disabled')).toBeDefined()

    await untick(wrapper, 0)
    expect(merge().attributes('disabled')).toBeUndefined()
  })

  it('asks a second time before merging everything', async () => {
    const wrapper = await mountDialog([pair()])

    // The first press of "Merge all" only moves to the confirmation: one
    // press must never be enough to delete somebody's contacts.
    await confirm(wrapper).trigger('click')
    expect(updateContact).not.toHaveBeenCalled()
    expect(deleteContactEntry).not.toHaveBeenCalled()

    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(updateContact).toHaveBeenCalledOnce())
  })

  it('backs out of the confirmation without touching anything', async () => {
    const wrapper = await mountDialog([pair()])
    await confirm(wrapper).trigger('click')

    await cancel(wrapper).trigger('click')

    expect(wrapper.emitted('close')).toBeUndefined()
    expect(updateContact).not.toHaveBeenCalled()
    expect(deleteContactEntry).not.toHaveBeenCalled()
    // Back on the list, with the groups still there.
    expect(wrapper.findAll('.duplicate-group')).toHaveLength(1)
  })

  it('closes from the list, where cancelling is not backing out of anything', async () => {
    const wrapper = await mountDialog([pair()])

    await cancel(wrapper).trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('never deletes the contact it just wrote the merge into', async () => {
    const wrapper = await mountDialog([pair()])
    await confirm(wrapper).trigger('click')
    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(updateContact).toHaveBeenCalledOnce())

    const written = updateContact.mock.calls[0][0] as string
    const deleted = deleteContactEntry.mock.calls.map((c) => c[0] as string)

    expect(deleted).not.toContain(written)
    expect(deleted).toHaveLength(1)
  })

  it('deletes only the duplicates that were ticked', async () => {
    const three = group('ana', [
      contact({ uid: 'ana-1', href: '/carddav/ana-1.vcf' }),
      contact({ uid: 'ana-2', href: '/carddav/ana-2.vcf' }),
      contact({ uid: 'ana-3', href: '/carddav/ana-3.vcf' })
    ])
    const wrapper = await mountDialog([three])

    await untick(wrapper, 2)

    await confirm(wrapper).trigger('click')
    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(updateContact).toHaveBeenCalledOnce())

    // The third was left alone on screen, so it has to be left alone on the
    // server: a merge of two is not a merge of the group.
    const deleted = deleteContactEntry.mock.calls.map((c) => c[0] as string)
    expect(deleted).toEqual(['/carddav/ana-2.vcf'])
  })

  it('skips a group with one contact left instead of merging it whole', async () => {
    const wrapper = await mountDialog([pair('ana'), pair('bruno')])

    // One ticked contact in the second group: there is something to merge
    // there as far as the loop is concerned, and a card written on its own is
    // a save nobody asked for, over an etag that may already be stale.
    await untick(wrapper, 2)

    await confirm(wrapper).trigger('click')
    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(updateContact).toHaveBeenCalledOnce())

    expect(updateContact.mock.calls[0][0]).toBe('/carddav/ana-1.vcf')
    expect(deleteContactEntry).toHaveBeenCalledOnce()
  })

  it('does not delete anything from a group whose merge failed to save', async () => {
    updateContact.mockRejectedValueOnce(new Error('503 from the server'))
    const wrapper = await mountDialog([pair()])
    await confirm(wrapper).trigger('click')
    await confirm(wrapper).trigger('click')

    await vi.waitFor(() => expect(wrapper.find('.merge-error').exists()).toBe(true))
    // The surviving card was never written, so the others are still the only
    // copies of that data.
    expect(deleteContactEntry).not.toHaveBeenCalled()
    expect(wrapper.find('.merge-error').text()).toContain('503 from the server')
  })

  it('tells the user to reload when the card changed under the merge', async () => {
    updateContact.mockRejectedValueOnce(new ContactConflictError('412'))
    const wrapper = await mountDialog([pair()])
    await confirm(wrapper).trigger('click')
    await confirm(wrapper).trigger('click')

    await vi.waitFor(() => expect(wrapper.find('.merge-error').exists()).toBe(true))
    expect(deleteContactEntry).not.toHaveBeenCalled()
    // A conflict is not a failure to report as one: merging over it would
    // erase whatever the other client had just written.
    expect(wrapper.find('.merge-error').text()).not.toBe('412')
  })

  it('keeps the confirm button pressed once while a merge is running', async () => {
    let release: () => void = () => {}
    updateContact.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          release = () => resolve('"2"')
        })
    )
    const wrapper = await mountDialog([pair()])
    await confirm(wrapper).trigger('click')
    await confirm(wrapper).trigger('click')

    await vi.waitFor(() => expect(confirm(wrapper).attributes('disabled')).toBeDefined())
    await confirm(wrapper).trigger('click')
    expect(updateContact).toHaveBeenCalledOnce()

    release()
  })

  it('reports the merge upwards so the list behind it is reloaded', async () => {
    const wrapper = await mountDialog([pair()])
    await confirm(wrapper).trigger('click')
    await confirm(wrapper).trigger('click')

    await vi.waitFor(() => expect(wrapper.emitted('merged')).toHaveLength(1))
  })

  it('previews a single group before writing anything', async () => {
    const wrapper = await mountDialog([pair()])

    await wrapper.find('.group-actions .oc-button').trigger('click')

    // The preview is a screen, not a request: nothing has been written yet.
    expect(updateContact).not.toHaveBeenCalled()
    expect(wrapper.find('.duplicate-group').exists()).toBe(false)

    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(updateContact).toHaveBeenCalledOnce())
    expect(deleteContactEntry).toHaveBeenCalledOnce()
  })
})
