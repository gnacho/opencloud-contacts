// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { mountWithGettext } from '../test-utils/mount'

// Mirrors the composable's return type, `exists` included: a mock whose shape
// has drifted from the real one makes every test about it meaningless.
const putContactsBatch = vi.fn(() =>
  Promise.resolve([] as { uid: string; href: string; error?: unknown; exists?: true }[])
)

// The dialog talks to the server through useCardDAV. Mocking the composable
// keeps the test about the dialog: what it sends, when it sends it, and what
// it shows afterwards.
vi.mock('../composables/useCardDAV', () => ({
  // `addressBooks` and `defaultBook` are read during setup to pick the import
  // destination, so they have to be refs: the dialog does not mount at all
  // without them.
  useCardDAV: () => ({
    putContactsBatch,
    addressBooks: ref<{ href: string; displayName: string }[]>([]),
    defaultBook: ref<{ href: string; displayName: string } | null>(null)
  })
}))

vi.mock('../composables/useContactStore', () => ({
  useContactStore: () => ({ knownGroups: { value: ['Work'] as string[] } })
}))

const { default: ImportDialog } = await import('./ImportDialog.vue')

/** A minimal Thunderbird export: the header row the parser expects, two rows. */
const CSV = [
  '"First Name","Last Name","Display Name","Primary Email"',
  '"Ana","Pérez","Ana Pérez","ana@example.com"',
  '"Bea","Ruiz","Bea Ruiz","bea@example.com"'
].join('\n')

async function pickFile(
  wrapper: ReturnType<typeof mountWithGettext>,
  text: string,
  name = 'contacts.csv',
  type = 'text/csv'
) {
  const file = new File([text], name, { type })
  const input = wrapper.find('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
  // The component reads the file with FileReader, whose onload lands in a task
  // of its own. Waiting one macrotask was enough when this file ran alone and
  // not when the whole suite ran, which is the definition of a flaky test:
  // wait for the preview to exist instead of for a length of time.
  await vi.waitUntil(() => wrapper.find('.import-preview').exists(), { timeout: 2000 })
  await wrapper.vm.$nextTick()
}

beforeEach(() => {
  putContactsBatch.mockClear()
})

describe('ImportDialog', () => {
  it('renders the dialog title and its body', () => {
    const wrapper = mountWithGettext(ImportDialog)

    expect(wrapper.find('.oc-modal-title-text').text()).toBe('Import contacts')
    // The body comes from the `content` slot. If this is empty the dialog is
    // being mounted with nothing in it and no other assertion means anything.
    expect(wrapper.find('.oc-modal-body').text()).toContain(
      'Drag a vCard (.vcf) or Thunderbird CSV file here'
    )
  })

  it('refuses to import before a file has been parsed', () => {
    const wrapper = mountWithGettext(ImportDialog)

    const confirm = wrapper.find('.oc-modal-body-actions-confirm')
    expect(confirm.text()).toBe('Import')
    expect(confirm.attributes('disabled')).toBeDefined()
  })

  it('parses a picked file and offers its contacts for import', async () => {
    const wrapper = mountWithGettext(ImportDialog)

    await pickFile(wrapper, CSV)

    expect(wrapper.find('.oc-modal-body').text()).toContain('2 contacts found in file')
    expect(wrapper.find('.oc-modal-body-actions-confirm').attributes('disabled')).toBeUndefined()
  })

  it('uploads every parsed contact when confirmed', async () => {
    const wrapper = mountWithGettext(ImportDialog)
    await pickFile(wrapper, CSV)

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(putContactsBatch).toHaveBeenCalledTimes(1)
    const [items] = putContactsBatch.mock.calls[0] as unknown as [{ vcard: string }[]]
    expect(items).toHaveLength(2)
    // Sent as vCard, not as the CSV row: the builder is what the server gets.
    expect(items[0].vcard).toContain('BEGIN:VCARD')
  })

  it('says so when the file it was given has nobody in it', async () => {
    const wrapper = mountWithGettext(ImportDialog)
    const file = new File(['not a contact list'], 'notes.txt', { type: 'text/plain' })
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })

    await input.trigger('change')
    await vi.waitUntil(() => wrapper.find('.import-errors').exists(), { timeout: 2000 })

    // There is no preview to show, and the errors used to be rendered inside
    // the preview, so the dialog went back to the drop zone saying nothing:
    // indistinguishable from the click not having registered.
    expect(wrapper.find('.import-errors').text()).toContain('No contacts found')
    expect(wrapper.find('.oc-modal-body-actions-confirm').attributes('disabled')).toBeDefined()
    expect(putContactsBatch).not.toHaveBeenCalled()
  })

  it('lets the right file be picked after the wrong one', async () => {
    const wrapper = mountWithGettext(ImportDialog)
    const bad = new File(['not a contact list'], 'notes.txt', { type: 'text/plain' })
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [bad], configurable: true })
    await input.trigger('change')
    await vi.waitUntil(() => wrapper.find('.import-errors').exists(), { timeout: 2000 })

    await pickFile(wrapper, CSV)

    // The picker stays on screen after a bad file, which is the only way back
    // from one, and the complaint does not outlive the file it was about.
    expect(wrapper.find('.import-preview').text()).toContain('Ana Pérez')
    expect(wrapper.find('.import-errors').exists()).toBe(false)
  })

  it('closes when the dialog is cancelled', async () => {
    const wrapper = mountWithGettext(ImportDialog)

    await wrapper.find('.oc-modal-title-actions-cancel').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('offers a textual cancel action, not only the close icon', async () => {
    const wrapper = mountWithGettext(ImportDialog)

    // OcModal renders the footer Cancel button only when `show-cancel-action`
    // is set (design-system v8.3.0). This dialog used to pass a
    // `button-cancel-text`, which is not a prop at all, so it had no textual
    // cancel: the only way out was the × in the corner.
    const cancel = wrapper.find('.oc-modal-body-actions-cancel')
    expect(cancel.exists()).toBe(true)

    await cancel.trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('does not call a failed import completed, nor show a tick for it', async () => {
    // #177. The error that stopped the run is listed right above this block, so
    // a tick and the word "completed" under it have the dialog contradicting
    // itself on one screen. A fresh account with no address book is the way
    // most people meet this.
    const { NoAddressBookError } = await import('../utils/carddav-error')
    putContactsBatch.mockRejectedValueOnce(new NoAddressBookError())
    const wrapper = mountWithGettext(ImportDialog)
    await pickFile(wrapper, CSV)

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await vi.waitUntil(() => wrapper.find('.import-done').exists(), { timeout: 2000 })
    await wrapper.vm.$nextTick()

    const doneBlock = wrapper.find('.import-done')
    expect(doneBlock.text()).not.toContain('completed')
    expect(doneBlock.html()).not.toContain('checkbox-circle')
    // The reason stays on screen: this is about the summary, not the error.
    expect(wrapper.find('.import-errors').text()).toContain('No address book found')
  })

  it('reports a partial failure as the partial success it is', async () => {
    // Two contacts, one of them refused. Something was written, so the run did
    // complete - the count is what carries the bad news.
    putContactsBatch.mockResolvedValueOnce([
      { uid: 'a', href: '/b/a.vcf' },
      { uid: 'b', href: '/b/b.vcf', error: new Error('refused') }
    ])
    const wrapper = mountWithGettext(ImportDialog)
    await pickFile(wrapper, CSV)

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await vi.waitUntil(() => wrapper.find('.import-done').exists(), { timeout: 2000 })
    await wrapper.vm.$nextTick()

    const doneBlock = wrapper.find('.import-done')
    expect(doneBlock.text()).toContain('1 imported')
    expect(doneBlock.text()).toContain('1 errors')
    // Named, and named right: the list is built by index against the parsed
    // cards, so a report that pairs them up wrongly blames the contact that
    // went through and leaves the user looking at the wrong card.
    expect(wrapper.find('.import-errors').text()).toContain('Bea Ruiz')
    expect(wrapper.find('.import-errors').text()).not.toContain('Ana Pérez')
    expect(doneBlock.html()).toContain('checkbox-circle')
  })

  // -------------------------------------------------------------------------
  // Issue #200. `putContactsBatch` sends `If-None-Match: *`, so a 412 from it
  // means something is already there - not that the copy you read has moved
  // on, which is what `cardDAVMessage` says for a 412 and what it means for an
  // edit. Re-importing a backup is the normal way to reach this.
  // -------------------------------------------------------------------------

  it('says the contacts were already there instead of calling them errors', async () => {
    putContactsBatch.mockResolvedValueOnce([
      { uid: 'a', href: '/b/a.vcf', exists: true },
      { uid: 'b', href: '/b/b.vcf', exists: true }
    ])
    const wrapper = mountWithGettext(ImportDialog)
    await pickFile(wrapper, CSV)

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await vi.waitUntil(() => wrapper.find('.import-done').exists(), { timeout: 2000 })
    await wrapper.vm.$nextTick()

    const text = wrapper.find('.import-done').text().replace(/\s+/g, ' ')
    expect(text).toContain('already in that address book')
    expect(text).not.toContain('errors')
    // And nothing that sends the user round a loop that cannot help.
    expect(wrapper.text()).not.toContain('Reload the contacts and try again')
  })

  it('counts the ones already there apart from the ones it wrote', async () => {
    putContactsBatch.mockResolvedValueOnce([
      { uid: 'a', href: '/b/a.vcf' },
      { uid: 'b', href: '/b/b.vcf', exists: true }
    ])
    const wrapper = mountWithGettext(ImportDialog)
    await pickFile(wrapper, CSV)

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await vi.waitUntil(() => wrapper.find('.import-done').exists(), { timeout: 2000 })
    await wrapper.vm.$nextTick()

    const text = wrapper.find('.import-done').text().replace(/\s+/g, ' ')
    expect(text).toContain('1 imported, 0 errors')
    expect(text).toContain('1 contact was already in that address book')
  })

  it('still reports a real failure as an error, next to the ones already there', async () => {
    const { CardDAVError } = await import('../utils/carddav-error')
    putContactsBatch.mockResolvedValueOnce([
      { uid: 'a', href: '/b/a.vcf', exists: true },
      { uid: 'b', href: '/b/b.vcf', error: new CardDAVError('PUT', 507, 'Insufficient Storage') }
    ])
    const wrapper = mountWithGettext(ImportDialog)
    await pickFile(wrapper, CSV)

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await vi.waitUntil(() => wrapper.find('.import-done').exists(), { timeout: 2000 })
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('out of space')
    expect(wrapper.find('.import-done').text()).toContain('already in that address book')
  })

  it('reports a vCard file the same way it reports a CSV one', async () => {
    // The vCard branch was a copy of the CSV one and nothing exercised it, so
    // a miscount there was invisible: counting every result as imported left
    // the whole suite green. Both kinds now share one report (#200).
    const { CardDAVError } = await import('../utils/carddav-error')
    putContactsBatch.mockResolvedValueOnce([
      { uid: 'ada', href: '/b/ada.vcf' },
      { uid: 'bea', href: '/b/bea.vcf', exists: true },
      {
        uid: 'cid',
        href: '/b/cid.vcf',
        error: new CardDAVError('PUT', 507, 'Insufficient Storage')
      }
    ])
    const wrapper = mountWithGettext(ImportDialog)
    await pickFile(
      wrapper,
      ['ada', 'bea', 'cid']
        .map((n) => `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:${n}\r\nFN:${n}\r\nEND:VCARD`)
        .join('\r\n'),
      'contacts.vcf',
      'text/vcard'
    )

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await vi.waitUntil(() => wrapper.find('.import-done').exists(), { timeout: 2000 })
    await wrapper.vm.$nextTick()

    const text = wrapper.find('.import-done').text().replace(/\s+/g, ' ')
    expect(text).toContain('1 imported, 1 errors')
    expect(text).toContain('1 contact was already in that address book')
    // Named, so the user knows which card to go and look at.
    expect(wrapper.text()).toContain('cid: ')
    expect(wrapper.text()).toContain('out of space')
  })

  it('counts what the server took rather than subtracting the errors from the progress', async () => {
    // The count used to be `doneCount - errors.length`, wrapped in a Math.max
    // because that subtraction can go negative. Both numbers are on hand in the
    // results, so nothing has to be inferred: a global failure adds an error
    // without adding progress, and that is exactly when the old arithmetic
    // broke.
    putContactsBatch.mockResolvedValueOnce([
      { uid: 'a', href: '/b/a.vcf' },
      { uid: 'b', href: '/b/b.vcf' }
    ])
    const wrapper = mountWithGettext(ImportDialog)
    await pickFile(wrapper, CSV)

    await wrapper.find('.oc-modal-body-actions-confirm').trigger('click')
    await vi.waitUntil(() => wrapper.find('.import-done').exists(), { timeout: 2000 })
    await wrapper.vm.$nextTick()

    expect(wrapper.find('.import-done').text()).toContain('2 imported, 0 errors')
  })
})
