// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { flushPromises } from '@vue/test-utils'

import { mountWithGettext } from '../test-utils/mount'

/**
 * The journal view had no spec, and it is the one page of this app whose screen
 * holds text the user has not saved yet. A read that answered 503 - clicking a
 * year, for instance - used to print "The journal needs the relationship
 * module, which this instance does not run." over the composer and everything
 * in it, which is both a lie about the instance and a loss of writing (#230).
 *
 * The composable is the real one here: what is being measured is the chain from
 * an HTTP status to what stays on the screen.
 */

const BOOK = '/carddav/u-1/contacts/'

vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'tok' }),
  useRouter: () => ({ push: vi.fn() })
}))

vi.mock('../composables/useContactStore', () => ({
  useContactStore: () => ({
    contacts: ref([{ uid: 'ana-1', displayName: 'Ana', href: `${BOOK}ana.vcf` }])
  })
}))

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({ loadContacts: () => Promise.resolve(), bookNames: ref(new Map()) })
}))

const { default: JournalView } = await import('../views/JournalView.vue')

const entry = (id: number) => ({
  id,
  book: BOOK,
  date: { year: 2026, month: 3, day: 14 },
  title: `entry ${id}`,
  body: '',
  mentions: [] as string[],
  created_at: 1,
  updated_at: 1
})

/** Answers per endpoint; the query is never what these tests are about. */
function route(replies: Record<string, { status: number; body?: unknown }>) {
  return ((url: string, init: RequestInit = {}) => {
    void init
    const path = new URL(url).pathname.replace('/index.php/apps/prm/api/v1/', '')
    const reply = replies[path] ?? { status: 200, body: [] }
    const payload = reply.body === undefined ? '' : JSON.stringify(reply.body)
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      json: () => Promise.resolve(JSON.parse(payload)),
      text: () => Promise.resolve(payload)
    } as Response)
  }) as unknown as typeof fetch
}

const filled = {
  journal: { status: 200, body: [entry(1)] },
  'journal/periods': {
    status: 200,
    body: [
      { year: 2026, entries: 1 },
      { year: 2025, entries: 7 }
    ]
  }
}

const everything = (status: number) => ({
  journal: { status },
  'journal/periods': { status }
})

const NOT_INSTALLED = 'The journal needs the relationship module, which this instance does not run.'
const TYPED = 'Hoy he estado con Ana en el hospital, y quiero recordar lo que me dijo.'

async function loadedJournal() {
  vi.stubGlobal('fetch', route(filled))
  const wrapper = mountWithGettext(JournalView)
  await flushPromises()
  return wrapper
}

type Page = Awaited<ReturnType<typeof loadedJournal>>

const composer = (w: Page) => w.find('textarea')

/** Type an entry and then click the oldest year in the navigation. */
async function typeAndNavigate(w: Page, status: number) {
  await composer(w).setValue(TYPED)
  vi.stubGlobal('fetch', route(everything(status)))
  const years = w.findAll('.jr-period')
  await years[years.length - 1].trigger('click')
  await flushPromises()
}

describe('JournalView - a read that fails (issue #230)', () => {
  it('keeps the composer and its text when a year answers 503', async () => {
    const wrapper = await loadedJournal()

    await typeAndNavigate(wrapper, 503)

    expect(composer(wrapper).exists()).toBe(true)
    expect((composer(wrapper).element as HTMLTextAreaElement).value).toBe(TYPED)
  })

  it('does not say the instance has no journal over it', async () => {
    const wrapper = await loadedJournal()

    await typeAndNavigate(wrapper, 503)

    // The module is installed and running: it answered.
    expect(wrapper.text()).not.toContain(NOT_INSTALLED)
  })

  it('keeps them when the request never arrives', async () => {
    const wrapper = await loadedJournal()
    await composer(wrapper).setValue(TYPED)
    vi.stubGlobal('fetch', (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch)

    const years = wrapper.findAll('.jr-period')
    await years[years.length - 1].trigger('click')
    await flushPromises()

    expect((composer(wrapper).element as HTMLTextAreaElement).value).toBe(TYPED)
    expect(wrapper.text()).not.toContain(NOT_INSTALLED)
  })

  it('shows the failure, with a way to try again', async () => {
    const wrapper = await loadedJournal()

    await typeAndNavigate(wrapper, 503)

    // Silence here would be a journal that just stopped answering its own
    // navigation.
    expect(wrapper.find('.jr-error').exists()).toBe(true)
  })

  it('draws the page on a first read that failed, instead of nothing at all', async () => {
    // `available` is still unknown in this case: no answer about the module
    // ever arrived, and the page used to render neither the body nor the error.
    vi.stubGlobal('fetch', route(everything(503)))
    const wrapper = mountWithGettext(JournalView)
    await flushPromises()

    expect(wrapper.find('.jr-error').exists()).toBe(true)
    expect(wrapper.text()).not.toContain(NOT_INSTALLED)
  })

  it('still says the module is not installed on a 404', async () => {
    // The common case, unchanged: the module ships disabled, and saying so
    // plainly is better than an empty journal that looks like lost writing.
    vi.stubGlobal('fetch', route(everything(404)))
    const wrapper = mountWithGettext(JournalView)
    await flushPromises()

    expect(wrapper.text()).toContain(NOT_INSTALLED)
    expect(wrapper.find('textarea').exists()).toBe(false)
  })
})
