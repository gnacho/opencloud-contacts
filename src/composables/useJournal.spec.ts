import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { JournalInput } from '../types/prm'

// Same reason as usePRM's test: the composable only needs the access token,
// and the real package drags the whole web runtime in.
vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'tok' })
}))

const { useJournal } = await import('./useJournal')
const { PRMRequestError } = await import('../utils/prm-client')
const { StaleAfterWriteError } = await import('../utils/prm-error')

const BOOK = '/carddav/u-1/contacts/'

interface Reply {
  status: number
  body?: unknown
}

const entry = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  book: BOOK,
  date: { year: 2026, month: 3, day: 14 },
  title: `entry ${id}`,
  body: '',
  mentions: [] as string[],
  created_at: 1,
  updated_at: 1,
  ...over
})

/** A valid entry, since what these tests measure is never its contents. */
const entryInput = (): JournalInput => ({
  date: { year: 2026, month: 3, day: 14 },
  title: 'nueva',
  body: '',
  mentions: []
})

/** Records every request and answers per endpoint, ignoring the query. */
function route(replies: Record<string, Reply>, fallback: Reply = { status: 200, body: [] }) {
  const calls: string[] = []
  const urls: string[] = []
  const bodies: string[] = []
  const impl = ((url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname.replace('/index.php/apps/prm/api/v1/', '')
    calls.push(`${init.method ?? 'GET'} ${path}`)
    urls.push(url)
    if (init.body) bodies.push(init.body as string)
    // A key can name the method ("GET journal") when a test needs the write and
    // the read of one endpoint to answer differently.
    const reply = replies[`${init.method ?? 'GET'} ${path}`] ?? replies[path] ?? fallback
    const payload = reply.body === undefined ? '' : JSON.stringify(reply.body)
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      json: () => Promise.resolve(JSON.parse(payload)),
      text: () => Promise.resolve(payload)
    } as Response)
  }) as unknown as typeof fetch
  return { impl, calls, urls, bodies }
}

const filled: Record<string, Reply> = {
  journal: { status: 200, body: [entry(1), entry(2)] },
  'journal/periods': {
    status: 200,
    body: [
      { year: 2026, entries: 2 },
      { year: 2025, entries: 7 }
    ]
  }
}

beforeEach(() => {
  vi.stubGlobal('window', { location: { origin: 'https://cloud.example.com' } })
})

describe('useJournal', () => {
  it('starts out not knowing whether the module is there', () => {
    const journal = useJournal()
    // Not false: "unknown" must not render as "this instance has no journal",
    // which is a sentence about somebody's writing.
    expect(journal.available.value).toBeNull()
  })

  it('reads the entries and the year index together', async () => {
    const { impl, calls } = route(filled)
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)

    expect(journal.entries.value).toHaveLength(2)
    expect(journal.periods.value).toHaveLength(2)
    // The year list is the navigation: entries shown before the years are
    // known leave no way out of the period they landed on.
    expect(calls).toContain('GET journal/periods')
    expect(journal.available.value).toBe(true)
  })

  it('hides itself when the module is not installed', async () => {
    const { impl } = route({}, { status: 404, body: { error: 'not found' } })
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)

    // Shipping disabled is normal, so it is not an error to report.
    expect(journal.available.value).toBe(false)
    expect(journal.error.value).toBeNull()
    expect(journal.entries.value).toHaveLength(0)
  })

  /**
   * This used to hide the journal as well, on the grounds that "there is
   * nothing to show either way". That premise was measured and does not hold
   * (#230): hiding it is not silence, `JournalView` prints "The journal needs
   * the relationship module, which this instance does not run." over whatever
   * was in the composer, and the rest of the app says "Could not load contacts"
   * to the same dropped connection. One feature claiming it was never
   * installed, while the app around it reports a failed request, is the
   * incoherence rather than the error being shown.
   */
  it('does not claim the instance has no journal when the network is down', async () => {
    vi.stubGlobal('fetch', (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch)
    const journal = useJournal()
    await journal.open(BOOK)

    expect(journal.available.value).not.toBe(false)
    expect(journal.error.value).not.toBeNull()
  })

  it('does not claim it either when the backend answers 503', async () => {
    // RFC 9110 §15.6.4: a temporary condition, with the server expected back.
    const { impl } = route({}, { status: 503 })
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)

    expect(journal.available.value).not.toBe(false)
    expect(journal.error.value).not.toBeNull()
  })

  it('keeps the entries it had when a later read answers 503', async () => {
    const { impl } = route(filled)
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)
    expect(journal.entries.value).toHaveLength(2)

    // Navigating to a year, with the composer holding whatever was typed.
    vi.stubGlobal('fetch', route({}, { status: 503 }).impl)
    await journal.applyFilter({ year: 2025 })

    expect(journal.available.value).not.toBe(false)
    expect(journal.entries.value).toHaveLength(2)
  })

  it('still hides itself when the module is not installed, 404 and all', async () => {
    // The common case, unchanged: the module ships disabled.
    const { impl } = route({}, { status: 404, body: { error: 'not found' } })
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)

    expect(journal.available.value).toBe(false)
    expect(journal.error.value).toBeNull()
    expect(journal.entries.value).toHaveLength(0)
  })

  it('reports a real failure instead of hiding', async () => {
    const { impl } = route({}, { status: 500, body: { error: 'boom' } })
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)

    expect(journal.available.value).toBeNull()
    expect(journal.error.value).toBeInstanceOf(PRMRequestError)
    expect((journal.error.value as InstanceType<typeof PRMRequestError>).detail).toBe('boom')
  })

  it('drops a month filter that has no year', async () => {
    const { impl, urls } = route(filled)
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)
    await journal.applyFilter({ month: 3 })

    const call = urls.find((u) => u.includes('journal?'))!
    expect(journal.filter.value.month).toBeUndefined()
    expect(call).not.toContain('month=')
  })

  it('keeps the month when a year comes with it', async () => {
    const { impl, urls } = route(filled)
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)
    await journal.applyFilter({ year: 2025, month: 3 })

    const call = urls.filter((u) => u.includes('journal?')).at(-1)!
    expect(call).toContain('year=2025')
    expect(call).toContain('month=3')
  })

  it('sends the search term as it was typed', async () => {
    const { impl, urls } = route(filled)
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)
    await journal.applyFilter({ q: 'a & b' })

    // Read back through the parser rather than compared as a string: a space
    // is a `+` and an ampersand is `%26`, and asserting on the raw spelling
    // would pin the encoder instead of the term that reaches the server.
    const call = urls.filter((u) => u.includes('journal?')).at(-1)!
    expect(new URL(call).searchParams.get('q')).toBe('a & b')
  })

  it('only offers more when the last page came back full', async () => {
    const { impl } = route(filled)
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)

    // Two of a page of fifty: there is nothing behind them, and a listing
    // reports no total to say so with.
    expect(journal.hasMore.value).toBe(false)
    await journal.loadMore()
    expect(journal.entries.value).toHaveLength(2)
  })

  it('appends the next page without losing the one on screen', async () => {
    const page = Array.from({ length: 50 }, (_, i) => entry(i + 1))
    const { impl, urls } = route({ ...filled, journal: { status: 200, body: page } })
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)
    expect(journal.hasMore.value).toBe(true)

    await journal.loadMore()

    expect(journal.entries.value).toHaveLength(100)
    expect(urls.filter((u) => u.includes('offset=50'))).toHaveLength(1)
  })

  it('keeps the filter in effect when it pages', async () => {
    const page = Array.from({ length: 50 }, (_, i) => entry(i + 1))
    const { impl, urls } = route({ ...filled, journal: { status: 200, body: page } })
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)
    await journal.applyFilter({ year: 2025 })
    await journal.loadMore()

    const call = urls.filter((u) => u.includes('offset=50')).at(-1)!
    // Paging out of the year being read would quietly change the question.
    expect(call).toContain('year=2025')
  })

  it('reloads the year index after writing, so it cannot offer an empty year', async () => {
    const { impl, calls } = route(filled)
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)
    const before = calls.filter((c) => c === 'GET journal/periods').length

    await journal.addEntry({ date: { year: 2026, month: 3, day: 14 }, body: 'A day' })

    expect(calls).toContain('POST journal')
    // The first entry of a year adds a year to the index, and the last one
    // deleted takes it away.
    expect(calls.filter((c) => c === 'GET journal/periods').length).toBeGreaterThan(before)
  })

  it('reloads the page in view after writing rather than jumping to the newest', async () => {
    const { impl, urls } = route(filled)
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)
    await journal.applyFilter({ year: 2025, q: 'piano' })
    await journal.editEntry(1, { date: { year: 2025, month: 1, day: 2 }, body: 'x' })

    const call = urls.filter((u) => u.includes('journal?')).at(-1)!
    expect(call).toContain('year=2025')
    expect(call).toContain('q=piano')
  })

  it('asks the server to delete by id and reports it worked', async () => {
    const { impl, calls } = route(filled)
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)

    expect(await journal.removeEntry(2)).toBe(true)
    expect(calls).toContain('DELETE journal/2')
  })

  it('reports a write that failed', async () => {
    const { impl } = route({ ...filled, 'journal/2': { status: 500, body: { error: 'boom' } } })
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open(BOOK)

    expect(await journal.removeEntry(2)).toBe(false)
    expect(journal.error.value).toBeInstanceOf(PRMRequestError)
    expect((journal.error.value as InstanceType<typeof PRMRequestError>).detail).toBe('boom')
  })

  it('does not call the module without an address book', async () => {
    const { impl, calls } = route(filled)
    vi.stubGlobal('fetch', impl)
    const journal = useJournal()
    await journal.open('')

    // A vault with no address book has no journal to read, and asking for one
    // with an empty book would be a request the module answers with everything
    // or with nothing, neither of which is the answer.
    expect(calls).toHaveLength(0)
    expect(journal.available.value).toBe(false)
  })
})

describe('useJournal, a write is judged by the write', () => {
  const page: Record<string, Reply> = {
    journal: { status: 200, body: [entry(1)] },
    'journal/periods': { status: 200, body: [] }
  }

  async function opened() {
    vi.stubGlobal('fetch', route(page).impl)
    const j = useJournal()
    await j.open(BOOK)
    return j
  }

  it('answers that the entry was written even when the reload fails', async () => {
    const j = await opened()
    vi.stubGlobal(
      'fetch',
      route({
        ...page,
        'POST journal': { status: 201, body: entry(9) },
        'GET journal': { status: 500, body: { message: 'boom' } }
      }).impl
    )

    await expect(j.addEntry(entryInput())).resolves.toBe(true)
    // The entry is on the server. Saying the server never answered would ask
    // for a retry that writes the same day twice.
    expect(j.error.value).toBeInstanceOf(StaleAfterWriteError)
  })

  it('reports nothing at all when everything worked', async () => {
    const j = await opened()
    vi.stubGlobal('fetch', route({ ...page, 'POST journal': { status: 201, body: entry(9) } }).impl)

    await expect(j.addEntry(entryInput())).resolves.toBe(true)
    expect(j.error.value).toBeNull()
  })

  it('still reports an entry the server refused', async () => {
    const j = await opened()
    vi.stubGlobal('fetch', route({ ...page, 'POST journal': { status: 400, body: {} } }).impl)

    await expect(j.addEntry(entryInput())).resolves.toBe(false)
    expect(j.error.value).toBeInstanceOf(PRMRequestError)
  })

  it('does not hide the journal because one entry could not be written', async () => {
    const j = await opened()
    vi.stubGlobal('fetch', route({ ...page, 'POST journal': { status: 503 } }).impl)

    await expect(j.addEntry(entryInput())).resolves.toBe(false)
    // A 503 is maintenance, not a module uninstalled while somebody was
    // writing. Emptying the view takes the text with it, and tells the user
    // the journal does not exist instead of that the entry did not save.
    expect(j.available.value).toBe(true)
    expect(j.entries.value).toHaveLength(1)
    expect(j.error.value).not.toBeNull()
  })

  it('does not hide the journal when the write never left the browser', async () => {
    const j = await opened()
    vi.stubGlobal('fetch', (() => Promise.reject(new TypeError('Failed to fetch'))) as never)

    await expect(j.addEntry(entryInput())).resolves.toBe(false)
    expect(j.available.value).toBe(true)
    expect(j.error.value).not.toBeNull()
  })

  it('lets a read decide the module is gone', async () => {
    const j = await opened()
    vi.stubGlobal('fetch', route({}, { status: 404 }).impl)

    // The other half of the rule: whether the module is there is a question
    // the reads answer, and they still answer it.
    await j.reload()
    expect(j.available.value).toBe(false)
  })
})

it('shows the last filter asked for, whatever order the answers come in', async () => {
  const slow: Array<() => void> = []
  vi.stubGlobal('fetch', ((url: string) => {
    const u = new URL(url)
    const year = u.searchParams.get('year')
    const body = u.pathname.endsWith('/journal') && year ? [entry(Number(year))] : []
    const answer = new Response(JSON.stringify(body), { status: 200 })
    if (year !== '2024') return Promise.resolve(answer)
    return new Promise((resolve) => slow.push(() => resolve(answer)))
  }) as unknown as typeof fetch)

  const journal = useJournal()
  await journal.open(BOOK)
  const first = journal.applyFilter({ year: 2024 })
  await journal.applyFilter({ year: 2025 })
  slow.forEach((go) => go())
  await first

  expect(journal.entries.value.map((e) => e.id)).toEqual([2025])
})
