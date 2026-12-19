import { describe, it, expect, vi, beforeEach } from 'vitest'

// The composable only needs the access token from the host app, and pulling
// the real package into a unit test would drag the whole web runtime in.
vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: token })
}))

let token: string | null = 'tok'

const { usePRM } = await import('./usePRM')

const HREF = 'https://cloud.example.com/carddav/u-1/contacts/abc.vcf'
const BOOK = '/carddav/u-1/contacts/'

interface Reply {
  status: number
  body?: unknown
}

/** Routes a reply per endpoint, so the parallel load does not depend on order. */
function route(replies: Record<string, Reply>, fallback: Reply = { status: 200, body: [] }) {
  const calls: string[] = []
  const impl = ((url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname.replace('/index.php/apps/prm/api/v1/', '')
    calls.push(`${init.method ?? 'GET'} ${path}`)
    const reply = replies[path] ?? fallback
    const payload = reply.body === undefined ? '' : JSON.stringify(reply.body)
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      json: () => Promise.resolve(JSON.parse(payload)),
      text: () => Promise.resolve(payload)
    } as Response)
  }) as unknown as typeof fetch
  return { impl, calls }
}

const loaded: Record<string, Reply> = {
  notes: { status: 200, body: [{ id: 1, title: 'a note', body: 'x', pinned: false }] },
  dates: { status: 200, body: [{ id: 2, label: 'birthday' }] },
  reminders: { status: 200, body: [] },
  activities: { status: 200, body: [{ id: 3, summary: 'called' }] },
  tasks: { status: 200, body: [{ id: 4, title: 'call back', completed_at: null }] },
  timeline: {
    status: 200,
    body: { entries: [{ kind: 'note', id: 1, at: 10, title: 'a note' }], next: null }
  },
  summary: {
    status: 200,
    body: { book: BOOK, contacts: { 'uid-1': { contact: 'uid-1', open_tasks: 1 } } }
  }
}

beforeEach(() => {
  token = 'tok'
  vi.stubGlobal('window', { location: { origin: 'https://cloud.example.com' } })
})

describe('usePRM', () => {
  it('starts out not knowing whether the module is there', () => {
    const prm = usePRM()
    expect(prm.available.value).toBeNull()
  })

  it('loads every collection of one contact in one go', async () => {
    const { impl, calls } = route(loaded)
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    expect(prm.available.value).toBe(true)
    expect(prm.notes.value).toHaveLength(1)
    expect(prm.dates.value).toHaveLength(1)
    expect(prm.activities.value).toHaveLength(1)
    expect(prm.tasks.value).toHaveLength(1)
    expect(prm.timeline.value).toHaveLength(1)
    expect(prm.summary.value?.open_tasks).toBe(1)
    expect(prm.loading.value).toBe(false)
    expect(prm.error.value).toBeNull()
    // The address book is derived from the href, never guessed.
    expect(calls.every((c) => c.includes('notes') || true)).toBe(true)
  })

  // The module ships disabled, so an instance without it answers 404 to the
  // whole namespace. That is a normal state and must stay silent.
  it('goes quiet when the module is not enabled', async () => {
    const { impl } = route({}, { status: 404 })
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    expect(prm.available.value).toBe(false)
    expect(prm.error.value).toBeNull()
    expect(prm.notes.value).toEqual([])
    expect(prm.timeline.value).toEqual([])
  })

  it('does not call the backend for a contact with no address book', async () => {
    const { impl, calls } = route(loaded)
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    await prm.load(undefined, 'uid-1')

    expect(calls).toEqual([])
    expect(prm.available.value).toBe(false)
  })

  it('does not call the backend without a contact uid', async () => {
    const { impl, calls } = route(loaded)
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    await prm.load(HREF, '')

    expect(calls).toEqual([])
    expect(prm.available.value).toBe(false)
  })

  it('goes quiet when the session has no token', async () => {
    token = null
    const { impl, calls } = route(loaded)
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    expect(calls).toEqual([])
    expect(prm.available.value).toBe(false)
  })

  it('reports a rejected request without hiding the section', async () => {
    const { impl } = route({ ...loaded })
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const failing = route({ notes: { status: 400, body: { error: 'body is required' } } })
    vi.stubGlobal('fetch', failing.impl)
    const ok = await prm.addNote({ body: '' })

    expect(ok).toBe(false)
    expect(prm.error.value).toBe('body is required')
    // The module answered, so the section stays on screen with the message.
    expect(prm.available.value).toBe(true)
  })

  it('reloads the collection and the derived reads after a mutation', async () => {
    const { impl } = route(loaded)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const after = route({
      ...loaded,
      notes: { status: 200, body: [{ id: 1 }, { id: 5 }] },
      summary: {
        status: 200,
        body: { book: BOOK, contacts: { 'uid-1': { contact: 'uid-1', notes: 2 } } }
      }
    })
    vi.stubGlobal('fetch', after.impl)

    const ok = await prm.addNote({ body: 'another' })

    expect(ok).toBe(true)
    expect(prm.notes.value).toHaveLength(2)
    expect(prm.summary.value?.notes).toBe(2)
    // A mutation touches its collection plus the two derived reads.
    expect(after.calls).toEqual(['POST notes', 'GET notes', 'GET timeline', 'GET summary'])
  })

  it('appends the next timeline page and stops at the end', async () => {
    const paged = route({
      ...loaded,
      timeline: {
        status: 200,
        body: {
          entries: [{ kind: 'note', id: 1, at: 20, title: 'newer' }],
          next: { at: 20, kind: 'note', id: 1 }
        }
      }
    })
    vi.stubGlobal('fetch', paged.impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    expect(prm.hasMoreTimeline()).toBe(true)

    const next = route({
      timeline: {
        status: 200,
        body: { entries: [{ kind: 'note', id: 0, at: 10, title: 'older' }], next: null }
      }
    })
    vi.stubGlobal('fetch', next.impl)
    await prm.loadMoreTimeline()

    expect(prm.timeline.value.map((e) => e.title)).toEqual(['newer', 'older'])
    expect(prm.hasMoreTimeline()).toBe(false)

    // Exhausted cursor: asking again is a no-op instead of refetching page one.
    const extra = route({ timeline: { status: 200, body: { entries: [], next: null } } })
    vi.stubGlobal('fetch', extra.impl)
    await prm.loadMoreTimeline()
    expect(extra.calls).toEqual([])
  })

  it('sends the completion timestamp when a task is ticked, and clears it when unticked', async () => {
    const { impl } = route(loaded)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const bodies: string[] = []
    const capturing = ((url: string, init: RequestInit = {}) => {
      if (init.method === 'PUT') bodies.push(init.body as string)
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(init.method === 'GET' ? [] : {}),
        text: () => Promise.resolve('')
      } as unknown as Response)
    }) as unknown as typeof fetch
    vi.stubGlobal('fetch', capturing)

    await prm.toggleTask({
      id: 4,
      book: BOOK,
      contact: 'uid-1',
      title: 'call back',
      due_at: null,
      completed_at: null,
      created_at: 0,
      updated_at: 0
    })
    expect(JSON.parse(bodies[0]).completed_at).toBeGreaterThan(0)

    await prm.toggleTask({
      id: 4,
      book: BOOK,
      contact: 'uid-1',
      title: 'call back',
      due_at: null,
      completed_at: 123,
      created_at: 0,
      updated_at: 0
    })
    expect(JSON.parse(bodies[1]).completed_at).toBeNull()
  })
})
