// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { flushPromises } from '@vue/test-utils'

import { mountWithGettext } from '../test-utils/mount'
import { PRMUnavailableError } from '../utils/prm-client'
import type { BookSummary, PRMReminder, PRMTask } from '../types/prm'

/**
 * The dashboard had no test. Its two writes - marking a reminder done and
 * completing a task - used to answer whether the module exists, and `CRMPage`
 * swaps its whole body for "The relationship features are off." the moment that
 * flag goes false. A 503 on either button took the entire dashboard away (#227).
 */

const available = ref<boolean | null>(true)
const userEnabled = ref(true)

vi.mock('@opencloud-eu/web-pkg', () => ({
  useRouter: () => ({ push: vi.fn() })
}))

vi.mock('../composables/useCRM', () => ({
  useCRM: () => ({ available, userEnabled, staleDays: ref(180) })
}))

vi.mock('../composables/useRecentContacts', () => ({
  useRecentContacts: () => ({ recent: ref<string[]>([]), touch: vi.fn() })
}))

/** `call` is the read path and answers the availability question; `write` must not. */
const call = vi.fn()
const write = vi.fn()

vi.mock('../composables/useCRMBook', () => ({
  useCRMBook: () => ({
    book: ref('/carddav/u-1/contacts/'),
    books: ref([{ href: '/carddav/u-1/contacts/', displayName: 'Contacts' }]),
    bookName: ref('Contacts'),
    people: ref(new Map([['ana-1', { uid: 'ana-1', displayName: 'Ana' }]])),
    peopleList: ref([{ uid: 'ana-1', displayName: 'Ana' }]),
    nameOf: (uid: string) => uid,
    ready: () => Promise.resolve(),
    call,
    write
  })
}))

const { default: HomeView } = await import('./HomeView.vue')

const DAY = 86400
const now = () => Math.floor(Date.now() / 1000)

const reminder: PRMReminder = {
  id: 1,
  book: '/carddav/u-1/contacts/',
  contact: 'ana-1',
  label: 'Llamar a Ana',
  frequency: 'yearly',
  recur_every: 1,
  year: null,
  month: 3,
  day: 4,
  // Inside the week, which is what puts it in the attention tab.
  next_at: now() + 2 * DAY,
  last_fired_at: null,
  date_id: null,
  created_at: 0,
  updated_at: 0
}

const task: PRMTask = {
  id: 7,
  book: '/carddav/u-1/contacts/',
  contact: 'ana-1',
  title: 'Comprar el regalo',
  due_at: now() + DAY,
  completed_at: null,
  created_at: 0,
  updated_at: 0
}

const summary: BookSummary = { book: '/carddav/u-1/contacts/', contacts: {} }

async function mountPage() {
  call.mockReset()
  call.mockImplementation(() => Promise.resolve([summary, [reminder], [task], [], []]))
  const wrapper = mountWithGettext(HomeView)
  await flushPromises()
  // The dashboard opens on the timeline; the two buttons live on the other tab.
  await wrapper.findAll('button.home-tab')[1].trigger('click')
  await flushPromises()
  return wrapper
}

type Page = Awaited<ReturnType<typeof mountPage>>

/** The row's own action button, by its label, so the contact chip is not it. */
function action(w: Page, text: string) {
  const button = w.findAll('li.home-att button').find((b) => b.text().trim() === text)
  expect(button, `no button labelled ${text}`).toBeDefined()
  return button!
}

beforeEach(() => {
  available.value = true
  userEnabled.value = true
  write.mockReset()
})

describe('HomeView - a write that does not go through (issue #227)', () => {
  it('keeps the dashboard when marking a reminder done answers 503', async () => {
    const wrapper = await mountPage()
    expect(wrapper.text()).toContain('Llamar a Ana')
    write.mockRejectedValueOnce(new PRMUnavailableError('HTTP 503'))

    await action(wrapper, 'Done').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Llamar a Ana')
    expect(wrapper.text()).not.toContain('The relationship features are off.')
  })

  it('keeps it when completing a task answers 503', async () => {
    const wrapper = await mountPage()
    expect(wrapper.text()).toContain('Comprar el regalo')
    write.mockRejectedValueOnce(new PRMUnavailableError('HTTP 503'))

    await action(wrapper, 'Complete').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Comprar el regalo')
    expect(wrapper.text()).not.toContain('The relationship features are off.')
  })

  it('keeps it when the request never left the browser', async () => {
    const wrapper = await mountPage()
    write.mockRejectedValueOnce(new PRMUnavailableError('Failed to fetch', 'network'))

    await action(wrapper, 'Done').trigger('click')
    await flushPromises()

    expect(wrapper.text()).not.toContain('The relationship features are off.')
  })

  it('writes through the path that does not answer for the module', async () => {
    const wrapper = await mountPage()
    write.mockResolvedValueOnce(undefined)

    await action(wrapper, 'Done').trigger('click')
    await flushPromises()

    expect(write).toHaveBeenCalledTimes(1)
  })

  it('completes a task through that path too', async () => {
    const wrapper = await mountPage()
    write.mockResolvedValueOnce(undefined)

    await action(wrapper, 'Complete').trigger('click')
    await flushPromises()

    expect(write).toHaveBeenCalledTimes(1)
  })

  it('completes a task with the field the server reads, not the one it returns', async () => {
    // `completed_at` is what a task comes back with; `completed` is what the
    // endpoint takes. Sending the first was answered 200 and discarded, so the
    // task stayed open (#233).
    const wrapper = await mountPage()
    write.mockResolvedValueOnce(undefined)

    await action(wrapper, 'Complete').trigger('click')
    await flushPromises()

    const api = { updateTask: vi.fn() }
    await (write.mock.calls[0][0] as (a: typeof api) => unknown)(api)
    expect(api.updateTask).toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({ completed: true })
    )
    expect(api.updateTask.mock.calls[0][1]).not.toHaveProperty('completed_at')
  })

  it('still says the features are off when the module really is', async () => {
    // The message keeps its owner: this is what it looks like once the reads
    // have answered.
    available.value = false
    call.mockReset()
    call.mockImplementation(() => Promise.resolve([summary, [], [], [], []]))
    const wrapper = mountWithGettext(HomeView)
    await flushPromises()

    expect(wrapper.text()).toContain('The relationship features are off.')
    expect(wrapper.find('.home-tabs').exists()).toBe(false)
  })
})
