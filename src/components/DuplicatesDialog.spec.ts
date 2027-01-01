// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import { CardDAVError } from '../utils/carddav-error'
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
const confirm = (w: ReturnType<typeof mountWithGettext>) => w.find('.oc-modal-body-actions-confirm')

/** The per-group Merge button, one for each group in the list. */
const groupMerge = (w: ReturnType<typeof mountWithGettext>, i: number) =>
  w.findAll('.duplicate-group .group-actions button')[i]

/** Untick a row. Every box starts ticked, so a test that wants a partial
 *  selection takes boxes away rather than adding them.
 *
 *  Only `change` is fired, not `setValue`: the component keeps the selection
 *  itself and binds `:checked` one way, so it toggles on the event. Setting
 *  the value fires `change` too, and the box would come back ticked. */
const untick = async (w: ReturnType<typeof mountWithGettext>, i: number) =>
  await w.findAll('.dup-table input[type="checkbox"]')[i].trigger('change')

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
  it('reads a birthday as a date in the preview of what will be merged', async () => {
    // Same stored value and same defect as the contact sheet (#239).
    const withBirthday: DuplicateGroup[] = [
      {
        key: 'ana',
        contacts: [
          { ...contact('a1', 'Ana Pérez'), birthday: '19850504' },
          { ...contact('a2', 'Ana Pérez'), birthday: '--0504' }
        ]
      }
    ]
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: withBirthday })
    await wrapper.vm.$nextTick()

    // The preview is where every scalar field of every source is listed, so
    // nothing is discarded without the user having read it (#5).
    await groupMerge(wrapper, 0).trigger('click')
    await settle(wrapper)

    expect(wrapper.text()).toContain('Birthday: May 4, 1985')
    expect(wrapper.text()).toContain('Birthday: May 4')
    expect(wrapper.text()).not.toContain('19850504')
  })

  it('lists the groups it was given', () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })

    expect(wrapper.find('.oc-modal-title-text').text()).toBe('Duplicate contacts')
    expect(wrapper.text()).toContain('2 groups of duplicate contacts found')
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
      .mockRejectedValueOnce(new CardDAVError('PUT', 500, 'Internal Server Error'))
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })

    await confirm(wrapper).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    expect(deleteContactEntry).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('merged')).toHaveLength(1)
    expect(wrapper.text()).toContain('The server failed to answer (PUT 500 Internal Server Error)')
  })

  it('asks the parent to reload when the write landed and a delete did not', async () => {
    // The merge writes first and deletes second, so a failed delete leaves the
    // server already holding the merged card - the union of every duplicate's
    // emails, phones and addresses. The list still shows the card as it was
    // before, and nothing says otherwise unless the parent reloads (#191).
    deleteContactEntry.mockRejectedValueOnce(new CardDAVError('DELETE', 403, 'Forbidden'))
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })
    await wrapper.vm.$nextTick()

    await groupMerge(wrapper, 0).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    expect(updateContact).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('merged')).toHaveLength(1)
  })

  it('asks the parent to reload when Merge all wrote and a delete did not', async () => {
    // The flag that decides this used to be set after the deletes, so it said
    // "a group was merged" where the parent needs "the server was touched".
    // Those differ in exactly this case, which is why the existing half-way
    // test - a second group whose write failed - passes without it (#191).
    deleteContactEntry.mockRejectedValueOnce(new CardDAVError('DELETE', 403, 'Forbidden'))
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })
    await wrapper.vm.$nextTick()

    await confirm(wrapper).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    expect(updateContact).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('merged')).toHaveLength(1)
  })

  it('does not ask the parent to reload when the write never landed', async () => {
    // The other half of the flag added in #191, and the half nothing observed:
    // if the server was not touched, the list is still right and a reload is
    // noise. Without this, "emit on the way out" and "emit always" are the
    // same program.
    updateContact.mockRejectedValueOnce(new CardDAVError('PUT', 500, 'Internal Server Error'))
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })
    await wrapper.vm.$nextTick()

    await groupMerge(wrapper, 0).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    expect(deleteContactEntry).not.toHaveBeenCalled()
    expect(wrapper.emitted('merged')).toBeUndefined()
  })

  it('does not ask the parent to reload when Merge all wrote nothing', async () => {
    // First group's write fails, so the run ends having changed nothing. The
    // existing half-way test cannot see this: it fails the second group, by
    // which time the first has already been merged.
    updateContact.mockRejectedValueOnce(new CardDAVError('PUT', 500, 'Internal Server Error'))
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })
    await wrapper.vm.$nextTick()

    await confirm(wrapper).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    expect(deleteContactEntry).not.toHaveBeenCalled()
    expect(wrapper.emitted('merged')).toBeUndefined()
  })

  it('asks the parent to reload exactly once when a merge goes through', async () => {
    // One reload per merge: the count is the assertion, because emitting both
    // inside the run and on the way out passes every test that only checks
    // that something was emitted.
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })
    await wrapper.vm.$nextTick()

    await groupMerge(wrapper, 0).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    expect(wrapper.emitted('merged')).toHaveLength(1)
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

  it('says so and offers nothing to merge when there are no duplicates', () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: [] })

    // Reached by searching a book that has no duplicates in it. An empty list
    // with a live "Merge all" underneath reads as a dialog that failed to load.
    expect(wrapper.find('.no-duplicates').text()).toBe('No duplicate contacts found.')
    expect(confirm(wrapper).attributes('disabled')).toBeDefined()
  })

  it('needs two contacts ticked before a group can be merged', async () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })
    await wrapper.vm.$nextTick()

    expect(groupMerge(wrapper, 0).attributes('disabled')).toBeUndefined()
    await untick(wrapper, 0)

    // One contact is not a duplicate of anything. Merging it would rewrite a
    // card nobody asked to change, against an etag that may already be stale.
    expect(groupMerge(wrapper, 0).attributes('disabled')).toBeDefined()
  })

  it('previews one group before writing anything', async () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })
    await wrapper.vm.$nextTick()

    await groupMerge(wrapper, 0).trigger('click')
    await settle(wrapper)

    // The preview is the only place the user sees what the merge decided to
    // keep, and it has to come before the write, not after it.
    expect(wrapper.text()).toContain('Ana Pérez')
    expect(updateContact).not.toHaveBeenCalled()
    expect(deleteContactEntry).not.toHaveBeenCalled()
  })

  it('leaves a group with a single contact ticked out of Merge all', async () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })
    await wrapper.vm.$nextTick()

    // Second group reduced to one ticked contact: the user ruled the other out.
    await untick(wrapper, 2)

    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    // The count in the confirmation is the last thing the user reads before
    // contacts are deleted, so it has to be the number of groups that will
    // actually be merged, not the number on screen.
    expect(wrapper.text()).toContain('This will merge 1 group of duplicate contacts')

    await confirm(wrapper).trigger('click')
    await settle(wrapper)

    // One write, for the group that still has a merge in it. Writing the lone
    // card of the second group would be a save nobody asked for.
    expect(updateContact).toHaveBeenCalledTimes(1)
    const [href] = updateContact.mock.calls[0] as unknown as [string, string, string]
    expect(href).toContain('a1')
  })

  it('cannot be merged twice by pressing the button again', async () => {
    let release: () => void = () => {}
    updateContact.mockImplementationOnce(
      () => new Promise<string>((resolve) => (release = () => resolve('"new-etag"')))
    )
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })
    await wrapper.vm.$nextTick()

    await confirm(wrapper).trigger('click')
    await settle(wrapper)
    await confirm(wrapper).trigger('click')
    await vi.waitUntil(() => confirm(wrapper).attributes('disabled') !== undefined, {
      timeout: 2000
    })
    await confirm(wrapper).trigger('click')

    // The second run would delete against etags the first has already replaced,
    // and this dialog deletes.
    expect(updateContact).toHaveBeenCalledTimes(1)
    release()
  })

  it('closes from the list, where cancelling is not backing out of a merge', async () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: groups() })

    await wrapper.find('.oc-modal-title-actions-cancel').trigger('click')

    // Cancelling while confirming goes back a step, which is covered above.
    // From the list there is no step to go back to, so it has to close, or the
    // dialog cannot be dismissed at all.
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// Issue #77: these counts used to fake a plural with "(s)", which Spanish
// cannot absorb - "1 grupo(s) de contactos duplicados" also needs the verb in
// the singular ("se ha encontrado", not "se han encontrado"), and no suffix on
// the noun can do that. Asserted in Spanish because English is where the shape
// is least visible: "1 group(s)" reads as merely untidy.
// ---------------------------------------------------------------------------

describe('DuplicatesDialog counts in Spanish', () => {
  const inSpanish = (groups: DuplicateGroup[]) =>
    mountWithGettext(DuplicatesDialog, { groups }, { language: 'es' })

  it('agrees noun and verb for a single group', () => {
    const wrapper = inSpanish([groups()[0]])

    expect(wrapper.text()).toContain('Se ha encontrado 1 grupo de contactos duplicados.')
    expect(wrapper.text()).not.toContain('grupo(s)')
  })

  it('switches both to the plural for several', () => {
    const wrapper = inSpanish(groups())

    expect(wrapper.text()).toContain('Se han encontrado 2 grupos de contactos duplicados.')
  })

  it('counts the contacts of a group on its merge button', () => {
    const wrapper = inSpanish(groups())

    expect(groupMerge(wrapper, 0).text()).toBe('Fusionar 2 contactos')
  })

  it('says it in the singular when only one is left ticked', async () => {
    const wrapper = inSpanish(groups())
    await untick(wrapper, 0)

    expect(groupMerge(wrapper, 0).text()).toBe('Fusionar 1 contacto')
  })
})

describe('DuplicatesDialog - two cards with the same UID', () => {
  const at = (file: string): Contact => ({
    ...contact('same', 'Ana'),
    href: `https://cloud.example.com/carddav/u-1/book/${file}.vcf`
  })
  const sameUid = (): DuplicateGroup[] => [{ key: 'ana', contacts: [at('one'), at('two')] }]

  it('deletes the other card when one group is merged', async () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: sameUid() })
    await groupMerge(wrapper, 0).trigger('click')
    await confirm(wrapper).trigger('click')
    await settle(wrapper)
    expect(deleteContactEntry.mock.calls).toEqual([[at('two').href, at('two').etag]])
  })

  it('deletes the other card on Merge all', async () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: sameUid() })
    await confirm(wrapper).trigger('click')
    await confirm(wrapper).trigger('click')
    await settle(wrapper)
    expect(deleteContactEntry.mock.calls).toEqual([[at('two').href, at('two').etag]])
  })

  it('ticks each card on its own', async () => {
    const wrapper = mountWithGettext(DuplicatesDialog, { groups: sameUid() })
    await untick(wrapper, 0)
    const boxes = wrapper.findAll<HTMLInputElement>('.dup-table input[type="checkbox"]')
    expect(boxes.map((b) => b.element.checked)).toEqual([false, true])
  })
})
