// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { flushPromises } from '@vue/test-utils'

import { mountWithGettext } from '../test-utils/mount'
import { PRMUnavailableError } from '../utils/prm-client'
import type { PRMReminder } from '../types/prm'

/**
 * The page had no test. Both of its writes - creating a reminder and marking
 * one done - used to answer whether the module exists, and `CRMPage` swaps its
 * whole body for "The relationship features are off." the moment that flag goes
 * false. A 503 took the page away along with the text in the form (#227).
 *
 * Mounted for real: what has to hold is that the page and the typed text are
 * still on screen after a save that did not go through, which is a question
 * about what is rendered.
 */

const available = ref<boolean | null>(true)
const userEnabled = ref(true)

vi.mock('@opencloud-eu/web-pkg', () => ({
  useRouter: () => ({ push: vi.fn() })
}))

vi.mock('../composables/useCRM', () => ({
  useCRM: () => ({ available, userEnabled })
}))

/** `call` is the read path and answers the availability question; `write` must not. */
const call = vi.fn()
const write = vi.fn()

vi.mock('../composables/useCRMBook', () => ({
  useCRMBook: () => ({
    book: ref('/carddav/u-1/contacts/'),
    books: ref([{ href: '/carddav/u-1/contacts/', displayName: 'Contacts' }]),
    peopleList: ref([{ uid: 'ana-1', displayName: 'Ana' }]),
    nameOf: (uid: string) => uid,
    ready: () => Promise.resolve(),
    call,
    write
  })
}))

const { default: RemindersView } = await import('./RemindersView.vue')

const DAY = 86400
const soon = () => Math.floor(Date.now() / 1000) + 10 * DAY

const reminder = (over: Partial<PRMReminder> = {}): PRMReminder => ({
  id: 1,
  book: '/carddav/u-1/contacts/',
  contact: 'ana-1',
  label: 'Llamar a Ana',
  frequency: 'yearly',
  recur_every: 1,
  year: null,
  month: 3,
  day: 4,
  next_at: soon(),
  last_fired_at: null,
  date_id: null,
  created_at: 0,
  updated_at: 0,
  ...over
})

async function mountPage(list: PRMReminder[] = [reminder()]) {
  call.mockReset()
  call.mockImplementation(() => Promise.resolve(list))
  const wrapper = mountWithGettext(RemindersView)
  await flushPromises()
  return wrapper
}

type Page = Awaited<ReturnType<typeof mountPage>>

const labelInput = (w: Page) => w.find('form.rem-form input[type="text"]')

async function fillAndSubmit(w: Page) {
  await w.find('form.rem-form select').setValue('ana-1')
  await labelInput(w).setValue('Felicitar a Ana')
  await w.find('form.rem-form').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  available.value = true
  userEnabled.value = true
  write.mockReset()
})

describe('RemindersView - a write that does not go through (issue #227)', () => {
  it('keeps the page and the typed text when creating answers 503', async () => {
    const wrapper = await mountPage()
    write.mockRejectedValueOnce(new PRMUnavailableError('HTTP 503'))

    await fillAndSubmit(wrapper)

    expect(wrapper.find('form.rem-form').exists()).toBe(true)
    expect((labelInput(wrapper).element as HTMLInputElement).value).toBe('Felicitar a Ana')
    expect(wrapper.text()).not.toContain('The relationship features are off.')
  })

  it('keeps them when the request never left the browser', async () => {
    const wrapper = await mountPage()
    write.mockRejectedValueOnce(new PRMUnavailableError('Failed to fetch', 'network'))

    await fillAndSubmit(wrapper)

    expect((labelInput(wrapper).element as HTMLInputElement).value).toBe('Felicitar a Ana')
    expect(wrapper.text()).not.toContain('The relationship features are off.')
  })

  it('creates through the path that does not answer for the module', async () => {
    const wrapper = await mountPage()
    write.mockResolvedValueOnce({ id: 2 })

    await fillAndSubmit(wrapper)

    expect(write).toHaveBeenCalledTimes(1)
  })

  it('clears what was typed once the reminder is on the server', async () => {
    const wrapper = await mountPage()
    write.mockResolvedValueOnce({ id: 2 })

    await fillAndSubmit(wrapper)

    expect((labelInput(wrapper).element as HTMLInputElement).value).toBe('')
  })

  it('keeps the list on screen when marking one done answers 503', async () => {
    // The reminder is still due: taking the page away would hide every other
    // one as well, over a request that can be made again.
    const wrapper = await mountPage()
    expect(wrapper.text()).toContain('Llamar a Ana')
    write.mockRejectedValueOnce(new PRMUnavailableError('HTTP 503'))

    await wrapper.find('li.rem-item button.oc-button').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Llamar a Ana')
    expect(wrapper.text()).not.toContain('The relationship features are off.')
  })

  it('marks one done through the path that does not answer for the module', async () => {
    const wrapper = await mountPage()
    write.mockResolvedValueOnce(undefined)

    await wrapper.find('li.rem-item button.oc-button').trigger('click')
    await flushPromises()

    expect(write).toHaveBeenCalledTimes(1)
  })

  it('still says the features are off when the module really is', async () => {
    // The message keeps its owner: this is what it looks like once the reads
    // have answered.
    available.value = false
    const wrapper = await mountPage([])

    expect(wrapper.text()).toContain('The relationship features are off.')
    expect(wrapper.find('form.rem-form').exists()).toBe(false)
  })
})
