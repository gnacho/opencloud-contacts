// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, nextTick } from 'vue'

import ImportDialog from './ImportDialog.vue'
import { mountWithGettext } from '../test-utils/mount'

/**
 * An import is the only write in the app that can half succeed: fifty cards go
 * up and three come back refused. What matters is that the three are named
 * rather than swallowed, and that the list behind the dialog is reloaded
 * afterwards, because a contact that was created and is not shown is a
 * contact the user imports a second time.
 */

const putContactsBatch = vi.fn()

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({ putContactsBatch })
}))

vi.mock('../composables/useContactStore', () => ({
  useContactStore: () => ({ knownGroups: ref<string[]>(['Friends']) })
}))

const csv = (...rows: string[]) =>
  ['First Name,Last Name,Display Name,Primary Email', ...rows].join('\r\n')

const twoPeople = csv(
  'Ana,Pérez,Ana Pérez,ana@example.com',
  'Bruno,Díaz,Bruno Díaz,bruno@example.com'
)

async function mountDialog() {
  const wrapper = mountWithGettext(ImportDialog, {})
  await nextTick()
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountDialog>>

const confirm = (w: Wrapper) => w.find('.oc-modal-confirm')

/**
 * Hand the dialog a file the way the file input does. The component reads it
 * with a FileReader, which resolves on its own turn, so the caller waits for
 * the preview rather than for a tick.
 */
async function choose(w: Wrapper, text: string, name = 'contacts.csv') {
  const file = new File([text], name, { type: 'text/csv' })
  const input = w.find('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
  await vi.waitFor(() =>
    expect(w.find('.import-preview').exists() || w.find('.import-errors').exists()).toBe(true)
  )
}

/** A batch result shaped like the composable's: one entry per item, in order. */
type BatchResult = { error?: string }
const ok = (): BatchResult => ({})
const failed = (error: string): BatchResult => ({ error })

beforeEach(() => {
  vi.clearAllMocks()
  putContactsBatch.mockResolvedValue([ok(), ok()])
})

describe('ImportDialog', () => {
  it('mounts with nothing to import yet', async () => {
    const wrapper = await mountDialog()

    expect(wrapper.find('.oc-modal').exists()).toBe(true)
    expect(wrapper.find('.import-drop').exists()).toBe(true)
    // Nothing parsed, nothing to press.
    expect(confirm(wrapper).attributes('disabled')).toBeDefined()
  })

  it('previews what it read before writing any of it', async () => {
    const wrapper = await mountDialog()

    await choose(wrapper, twoPeople)

    expect(wrapper.find('.import-preview').text()).toContain('Ana Pérez')
    expect(wrapper.find('.import-preview').text()).toContain('Bruno Díaz')
    expect(putContactsBatch).not.toHaveBeenCalled()
    expect(confirm(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('takes the same file dropped on it', async () => {
    const wrapper = await mountDialog()
    const file = new File([twoPeople], 'contacts.csv', { type: 'text/csv' })

    await wrapper.find('.import-drop').trigger('drop', {
      dataTransfer: { files: [file] }
    })
    await vi.waitFor(() => expect(wrapper.find('.import-preview').exists()).toBe(true))

    expect(wrapper.find('.import-preview').text()).toContain('Ana Pérez')
  })

  it('writes one card per row when the import is confirmed', async () => {
    const wrapper = await mountDialog()
    await choose(wrapper, twoPeople)

    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(putContactsBatch).toHaveBeenCalledOnce())

    const items = putContactsBatch.mock.calls[0][0] as unknown[]
    expect(items).toHaveLength(2)
  })

  it('puts the chosen group on every imported card', async () => {
    const wrapper = await mountDialog()
    await choose(wrapper, twoPeople)

    await wrapper.find('.import-options input.oc-text-input').setValue('From Thunderbird')
    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(putContactsBatch).toHaveBeenCalledOnce())

    const items = putContactsBatch.mock.calls[0][0] as { vcard: string }[]
    const cards = items.map((i) => (typeof i === 'string' ? i : JSON.stringify(i)))
    // Importing a file and then being unable to find the batch again is the
    // thing the group is for.
    expect(cards.every((c) => c.includes('From Thunderbird'))).toBe(true)
  })

  it('names the rows the server refused instead of reporting a bare count', async () => {
    putContactsBatch.mockResolvedValueOnce([ok(), failed('409 Conflict')])
    const wrapper = await mountDialog()
    await choose(wrapper, twoPeople)

    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.import-errors').exists()).toBe(true))

    // "1 failed" out of fifty is not something a user can act on; the name is.
    const errors = wrapper.find('.import-errors').text()
    expect(errors).toContain('Bruno Díaz')
    expect(errors).toContain('409 Conflict')
    expect(errors).not.toContain('Ana Pérez')
  })

  it('still counts the import as finished when some rows failed', async () => {
    putContactsBatch.mockResolvedValueOnce([failed('409'), failed('409')])
    const wrapper = await mountDialog()
    await choose(wrapper, twoPeople)

    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.import-errors').exists()).toBe(true))

    // The dialog does not pretend it can be retried from here: it is done,
    // and the button no longer offers to run it again over the same rows.
    expect(confirm(wrapper).attributes('disabled')).toBeDefined()
  })

  it('reports a batch that failed as a whole rather than looking finished', async () => {
    putContactsBatch.mockRejectedValueOnce(new Error('Network error'))
    const wrapper = await mountDialog()
    await choose(wrapper, twoPeople)

    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.import-errors').exists()).toBe(true))

    expect(wrapper.find('.import-errors').text()).toContain('Network error')
  })

  it('asks for a reload on close once anything was written', async () => {
    const wrapper = await mountDialog()
    await choose(wrapper, twoPeople)
    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(putContactsBatch).toHaveBeenCalledOnce())
    await nextTick()

    await wrapper.find('.oc-modal-cancel').trigger('click')

    // `done` rather than `close`: the imported contacts are on the server and
    // not yet in the list, and a list that does not show them invites a
    // second import of the same file.
    expect(wrapper.emitted('done')).toHaveLength(1)
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('closes without a reload when nothing was imported', async () => {
    const wrapper = await mountDialog()
    await choose(wrapper, twoPeople)

    await wrapper.find('.oc-modal-cancel').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(wrapper.emitted('done')).toBeUndefined()
    expect(putContactsBatch).not.toHaveBeenCalled()
  })

  it('cannot be run twice over the same rows', async () => {
    let release: () => void = () => {}
    putContactsBatch.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve([ok(), ok()])))
    )
    const wrapper = await mountDialog()
    await choose(wrapper, twoPeople)

    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(confirm(wrapper).attributes('disabled')).toBeDefined())
    await confirm(wrapper).trigger('click')

    expect(putContactsBatch).toHaveBeenCalledOnce()
    release()
  })

  it('shows progress from the batch rather than guessing at it', async () => {
    let report: ((done: number) => void) | undefined
    let release: () => void = () => {}
    putContactsBatch.mockImplementationOnce((_items: unknown, onProgress: (n: number) => void) => {
      report = onProgress
      return new Promise((resolve) => (release = () => resolve([ok(), ok()])))
    })
    const wrapper = await mountDialog()
    await choose(wrapper, twoPeople)

    await confirm(wrapper).trigger('click')
    await vi.waitFor(() => expect(report).toBeTypeOf('function'))

    report!(1)
    await nextTick()
    expect(wrapper.find('.import-progress').text()).toContain('1')

    release()
  })

  it('says a file it could not parse is unusable instead of importing nothing quietly', async () => {
    const wrapper = await mountDialog()

    await choose(wrapper, 'not a csv at all', 'notes.txt')

    expect(wrapper.find('.import-errors').exists()).toBe(true)
    expect(confirm(wrapper).attributes('disabled')).toBeDefined()
    expect(putContactsBatch).not.toHaveBeenCalled()
  })

  it('lets the right file be chosen after the wrong one, and drops the complaint', async () => {
    const wrapper = await mountDialog()
    await choose(wrapper, 'not a csv at all', 'notes.txt')
    expect(wrapper.find('.import-errors').exists()).toBe(true)

    await choose(wrapper, twoPeople)
    // The complaint from the first file is still on screen while the second
    // is being read, so this waits for the preview itself.
    await vi.waitFor(() => expect(wrapper.find('.import-preview').exists()).toBe(true))

    // The picker is still on screen after a bad file, which is the only way
    // back from one, and the old complaint does not outlive the file it was
    // about.
    expect(wrapper.find('.import-preview').text()).toContain('Ana Pérez')
    expect(wrapper.find('.import-errors').exists()).toBe(false)
  })
})
