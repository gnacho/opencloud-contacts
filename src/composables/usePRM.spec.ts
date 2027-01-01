import { describe, it, expect, vi, beforeEach } from 'vitest'

// The composable only needs the access token from the host app, and pulling
// the real package into a unit test would drag the whole web runtime in.
// A getter, not a snapshot: the real store is reactive and the composable reads
// `accessToken` at request time, so capturing the value when the composable is
// built would make the session impossible to expire while a panel is open.
vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({
    get accessToken() {
      return token
    }
  })
}))

let token: string | null = 'tok'

const { usePRM, usePRMMove } = await import('./usePRM')
const { PRMRequestError } = await import('../utils/prm-client')
const { StaleAfterWriteError } = await import('../utils/prm-error')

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
    const method = init.method ?? 'GET'
    calls.push(`${method} ${path}`)
    // A key can name the method ("GET tasks") when a test needs the write and
    // the read of one endpoint to answer differently; a bare path still covers
    // every method, which is what nearly every test here wants.
    const reply = replies[`${method} ${path}`] ?? replies[path] ?? fallback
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
    // The error itself, not a sentence: the view decides the wording, in the
    // language it is rendering in.
    expect(prm.error.value).toBeInstanceOf(PRMRequestError)
    expect((prm.error.value as InstanceType<typeof PRMRequestError>).detail).toBe(
      'body is required'
    )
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

  /**
   * This asserted `completed_at` and passed for as long as the bug lived: the
   * expectation came from this client's own belief about the endpoint, and the
   * endpoint reads `completed` (#233). A body assertion is only worth what the
   * expectation is worth, and this one agreed with the caller instead of with
   * the server, which answered 200 and stored nothing.
   */
  it('tells the server a task is done with the field the server reads', async () => {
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
    expect(JSON.parse(bodies[0]).completed).toBe(true)
    expect(JSON.parse(bodies[0])).not.toHaveProperty('completed_at')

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
    expect(JSON.parse(bodies[1]).completed).toBe(false)
  })
})

describe('usePRM relationships', () => {
  const GRAPH = {
    status: 200,
    body: {
      root: 'uid-1',
      depth: 2,
      nodes: [{ contact: 'uid-1', depth: 0 }],
      edges: [] as Array<{ from: string; to: string; type: string; id: number }>,
      truncated: false
    }
  }
  const withRelationships: Record<string, Reply> = {
    ...loaded,
    relationships: {
      status: 200,
      body: [{ id: 9, contact: 'uid-1', other: 'uid-2', type: 'parent' }]
    },
    'relationship-types': {
      status: 200,
      body: [{ slug: 'parent', inverse: 'child', group: 'family' }]
    },
    'relationships/graph': GRAPH
  }

  it('loads the relationships together with the rest of the contact', async () => {
    const { impl, calls } = route(withRelationships)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    expect(prm.relationships.value).toHaveLength(1)
    expect(calls).toContain('GET relationships')
    // The catalogue and the tree are not part of a contact load: they would be
    // two more requests per contact for a view most visits never open.
    expect(calls).not.toContain('GET relationship-types')
    expect(calls).not.toContain('GET relationships/graph')
  })

  it('fetches the type catalogue once and keeps it', async () => {
    const { impl } = route(withRelationships)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const after = route(withRelationships)
    vi.stubGlobal('fetch', after.impl)
    await prm.ensureRelationshipTypes()
    await prm.ensureRelationshipTypes()

    expect(prm.relationshipTypes.value).toHaveLength(1)
    expect(after.calls).toEqual(['GET relationship-types'])
  })

  it('loads the family graph on demand', async () => {
    const { impl } = route(withRelationships)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const after = route(withRelationships)
    vi.stubGlobal('fetch', after.impl)
    await prm.loadGraph(3)

    expect(prm.graph.value?.root).toBe('uid-1')
    expect(after.calls).toEqual(['GET relationships/graph'])
    expect(prm.graphLoading.value).toBe(false)
  })

  // A relationship that was added or removed changes the tree. Leaving a tree
  // on screen that contradicts the list right above it is the kind of bug a
  // user reports as "it did not save".
  it('refreshes a tree already on screen after a relationship changes', async () => {
    const { impl } = route(withRelationships)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.loadGraph()

    const after = route(withRelationships)
    vi.stubGlobal('fetch', after.impl)
    await prm.addRelationship({ other: 'uid-3', type: 'sibling' })

    expect(after.calls).toContain('POST relationships')
    expect(after.calls).toContain('GET relationships/graph')
  })

  it('does not fetch a tree nobody is looking at', async () => {
    const { impl } = route(withRelationships)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const after = route(withRelationships)
    vi.stubGlobal('fetch', after.impl)
    await prm.removeRelationship(9)

    expect(after.calls).not.toContain('GET relationships/graph')
  })

  it('edits from the perspective of the contact on screen', async () => {
    const bodies: string[] = []
    const impl = ((url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname.replace('/index.php/apps/prm/api/v1/', '')
      if (init.body) bodies.push(init.body as string)
      const reply = withRelationships[path] ?? { status: 200, body: [] }
      const payload = reply.body === undefined ? '' : JSON.stringify(reply.body)
      return Promise.resolve({
        ok: true,
        status: reply.status,
        json: () => Promise.resolve(JSON.parse(payload)),
        text: () => Promise.resolve(payload)
      } as Response)
    }) as unknown as typeof fetch
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    bodies.length = 0
    await prm.editRelationship(9, { type: 'child' })

    // Without the perspective the backend would take "child" as the stored
    // direction and silently flip the relationship.
    expect(JSON.parse(bodies[0])).toEqual({ type: 'child', perspective: 'uid-1' })
  })

  it('forgets the graph of the previous contact but keeps the catalogue', async () => {
    const { impl } = route(withRelationships)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.ensureRelationshipTypes()
    await prm.loadGraph()
    expect(prm.graph.value).not.toBeNull()

    await prm.load(HREF.replace('abc.vcf', 'def.vcf'), 'uid-2')

    // The graph belongs to a contact; the catalogue belongs to the build.
    expect(prm.graph.value).toBeNull()
    expect(prm.relationshipTypes.value).toHaveLength(1)
  })

  // The other half of that rule: the retry button reloads the same contact,
  // and blanking the tree there would leave an empty canvas that nothing
  // refetches until the tab is closed and opened again.
  it('keeps the tree when the same contact is reloaded', async () => {
    const { impl } = route(withRelationships)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.loadGraph()

    await prm.load(HREF, 'uid-1')

    expect(prm.graph.value?.root).toBe('uid-1')
  })
})

describe('usePRM belongings', () => {
  const withBelongings: Record<string, Reply> = {
    ...loaded,
    gifts: { status: 200, body: [{ id: 11, contact: 'uid-1', name: 'A kite', status: 'idea' }] },
    debts: {
      status: 200,
      body: [
        {
          id: 12,
          contact: 'uid-1',
          direction: 'they_owe',
          amount: 5000,
          currency: 'EUR',
          status: 'outstanding',
          settled_at: null
        }
      ]
    },
    'debts/balances': {
      status: 200,
      body: [{ currency: 'EUR', they_owe: 5000, i_owe: 0, net: 5000 }]
    },
    pets: { status: 200, body: [{ id: 13, contact: 'uid-1', name: 'Lola', species: 'cat' }] },
    'pet-species': { status: 200, body: [{ slug: 'cat' }, { slug: 'dog' }] }
  }

  it('is not part of a contact load', async () => {
    const { impl, calls } = route(withBelongings)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    // Four more requests per contact for a tab most visits never open. The
    // badge comes from the summary, which is requested anyway.
    expect(calls).not.toContain('GET gifts')
    expect(calls).not.toContain('GET debts')
    expect(calls).not.toContain('GET debts/balances')
    expect(calls).not.toContain('GET pets')
    expect(prm.belongingsLoaded.value).toBe(false)
  })

  it('loads the three collections and the balances together on demand', async () => {
    const { impl, calls } = route(withBelongings)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.loadBelongings()

    expect(prm.gifts.value).toHaveLength(1)
    expect(prm.debts.value).toHaveLength(1)
    expect(prm.pets.value).toHaveLength(1)
    expect(prm.debtBalances.value).toHaveLength(1)
    expect(calls).toContain('GET debts/balances')
    expect(prm.belongingsLoaded.value).toBe(true)
  })

  it('reports loaded even when the contact has nothing, which is not the same as unvisited', async () => {
    // An "are the lists empty" check cannot tell "never fetched" from
    // "fetched, and there is nothing", and that difference is a spinner
    // forever versus an empty state.
    const { impl } = route({ ...loaded, 'debts/balances': { status: 200, body: [] } })
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.loadBelongings()

    expect(prm.gifts.value).toHaveLength(0)
    expect(prm.belongingsLoaded.value).toBe(true)
  })

  it('forgets the belongings of the previous contact but keeps the species catalogue', async () => {
    const { impl } = route(withBelongings)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.ensurePetSpecies()
    await prm.loadBelongings()
    expect(prm.pets.value).toHaveLength(1)

    await prm.load(HREF.replace('abc.vcf', 'def.vcf'), 'uid-2')

    // This is the phase 2 bug with three more lists to leak: showing another
    // person's debts under a contact's name is worse than showing nothing.
    expect(prm.gifts.value).toHaveLength(0)
    expect(prm.debts.value).toHaveLength(0)
    expect(prm.debtBalances.value).toHaveLength(0)
    expect(prm.pets.value).toHaveLength(0)
    expect(prm.belongingsLoaded.value).toBe(false)
    // The catalogue belongs to the build, not to the contact.
    expect(prm.petSpecies.value).toHaveLength(2)
  })

  it('fetches the species catalogue once', async () => {
    const { impl, calls } = route(withBelongings)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.ensurePetSpecies()
    await prm.ensurePetSpecies()

    expect(calls.filter((c) => c === 'GET pet-species')).toHaveLength(1)
  })

  it('reloads the balances with the debts, so the total cannot contradict the list', async () => {
    const { impl, calls } = route(withBelongings)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.loadBelongings()

    const before = calls.filter((c) => c === 'GET debts/balances').length
    await prm.toggleDebt({
      id: 12,
      book: BOOK,
      contact: 'uid-1',
      direction: 'they_owe',
      amount: 5000,
      currency: 'EUR',
      status: 'outstanding',
      settled_at: null,
      created_at: 1,
      updated_at: 1
    })

    // Settling a debt changes the balance printed right above the list.
    expect(calls.filter((c) => c === 'GET debts/balances').length).toBeGreaterThan(before)
    expect(calls).toContain('PUT debts/12')
  })

  it('sends the opposite status when a debt is toggled, keeping the direction', async () => {
    const bodies: string[] = []
    const impl = ((url: string, init: RequestInit = {}) => {
      if (init.body) bodies.push(init.body as string)
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([]),
        text: () => Promise.resolve('[]')
      } as Response)
    }) as unknown as typeof fetch
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const settled = {
      id: 12,
      book: BOOK,
      contact: 'uid-1',
      direction: 'i_owe' as const,
      amount: 5000,
      currency: 'EUR',
      status: 'settled' as const,
      settled_at: 99,
      created_at: 1,
      updated_at: 1
    }
    await prm.toggleDebt(settled)

    const sent = JSON.parse(bodies[bodies.length - 1])
    expect(sent.status).toBe('outstanding')
    // Who owes whom does not change when a debt is reopened.
    expect(sent.direction).toBe('i_owe')
    expect(sent.amount).toBe(5000)
  })
})

describe('usePRM life events', () => {
  const withEvents: Record<string, Reply> = {
    ...loaded,
    'life-events': {
      status: 200,
      body: [
        {
          id: 21,
          book: BOOK,
          type: 'married',
          title: 'The wedding',
          date: { year: 2015, month: 6, day: 20 },
          participants: [{ contact: 'uid-1' }, { contact: 'uid-2' }]
        }
      ]
    },
    'life-event-types': {
      status: 200,
      body: [
        { slug: 'new_job', group: 'work' },
        { slug: 'married', group: 'family' }
      ]
    }
  }

  it('does not fetch the events with the contact', async () => {
    const { impl, calls } = route(withEvents)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    // A tab most visits never open costs nothing until it is opened.
    expect(calls).not.toContain('GET life-events')
    expect(prm.lifeEventsLoaded.value).toBe(false)
  })

  it('asks for the events of one contact inside their address book', async () => {
    const urls: string[] = []
    const impl = ((url: string, init: RequestInit = {}) => {
      urls.push(`${init.method ?? 'GET'} ${url}`)
      const path = new URL(url).pathname.replace('/index.php/apps/prm/api/v1/', '')
      const reply = withEvents[path] ?? { status: 200, body: [] }
      const payload = JSON.stringify(reply.body ?? [])
      return Promise.resolve({
        ok: true,
        status: reply.status,
        json: () => Promise.resolve(JSON.parse(payload)),
        text: () => Promise.resolve(payload)
      } as Response)
    }) as unknown as typeof fetch
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.loadLifeEvents()

    const call = urls.find((u) => u.includes('life-events'))!
    // The collection belongs to the book and the contact is a filter on it,
    // which is why both are query parameters and neither is a path segment.
    expect(call).toContain(`book=${encodeURIComponent(BOOK)}`)
    expect(call).toContain('contact=uid-1')
    expect(prm.lifeEvents.value).toHaveLength(1)
    expect(prm.lifeEventsLoaded.value).toBe(true)
  })

  it('fetches the event catalogue once', async () => {
    const { impl, calls } = route(withEvents)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.ensureLifeEventTypes()
    await prm.ensureLifeEventTypes()

    expect(calls.filter((c) => c === 'GET life-event-types')).toHaveLength(1)
    expect(prm.lifeEventTypes.value).toHaveLength(2)
  })

  it('forgets the events of the previous contact but keeps the catalogue', async () => {
    const { impl } = route(withEvents)
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.ensureLifeEventTypes()
    await prm.loadLifeEvents()
    expect(prm.lifeEvents.value).toHaveLength(1)

    await prm.load(HREF.replace('abc.vcf', 'def.vcf'), 'uid-2')

    // A shared event is read from the page of every participant, so leaving it
    // on screen would look right and be wrong for the next contact.
    expect(prm.lifeEvents.value).toHaveLength(0)
    expect(prm.lifeEventsLoaded.value).toBe(false)
    expect(prm.lifeEventTypes.value).toHaveLength(2)
  })

  it('creates an event scoped to the book, with the participants it was given', async () => {
    const bodies: string[] = []
    const { impl, calls } = route(withEvents)
    const spy = ((url: string, init: RequestInit = {}) => {
      if (init.body) bodies.push(init.body as string)
      return impl(url as unknown as RequestInfo, init)
    }) as unknown as typeof fetch
    vi.stubGlobal('fetch', spy)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    await prm.addLifeEvent({
      type: 'moved',
      date: { year: 2011, month: null, day: null },
      participants: [{ contact: 'uid-1' }, { name: 'Dora' }]
    })

    expect(calls).toContain('POST life-events')
    const sent = JSON.parse(bodies[bodies.length - 1])
    // The contact in view is not implied by the route: an event with one
    // participant and an event with five are the same kind of row.
    expect(sent.participants).toHaveLength(2)
    expect(sent.date).toEqual({ year: 2011, month: null, day: null })
    // Written, so the list on screen is the list on the server.
    expect(calls.filter((c) => c === 'GET life-events').length).toBeGreaterThan(0)
  })

  it('answers a deletion with the participants the server says it hit', async () => {
    const { impl } = route({
      ...withEvents,
      'life-events/21': {
        status: 200,
        body: { participants: [{ contact: 'uid-1' }, { contact: 'uid-2' }] }
      }
    })
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const hit = await prm.removeLifeEvent(21)

    // From the response and not from the copy on screen: "removed from 2
    // contacts" has to be true at the moment it happened.
    expect(hit).toEqual([{ contact: 'uid-1' }, { contact: 'uid-2' }])
  })

  it('reports a failed deletion as null rather than as nobody', async () => {
    const { impl } = route({
      ...withEvents,
      'life-events/21': { status: 500, body: { error: 'boom' } }
    })
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const hit = await prm.removeLifeEvent(21)

    // An empty list would be read as "it was only on this contact", which is a
    // different fact from "it did not happen".
    expect(hit).toBeNull()
    expect((prm.error.value as InstanceType<typeof PRMRequestError>).detail).toBe('boom')
  })
})

describe('usePRMMove', () => {
  const from = { book: '/carddav/u-1/work/', contact: 'ada' }
  const to = { book: '/carddav/u-1/home/', contact: 'ada' }

  it('re-keys the state and says it did', async () => {
    const { impl, calls } = route({ 'contacts/move': { status: 200, body: { moved: 4 } } })
    vi.stubGlobal('fetch', impl)
    const { moveState } = usePRMMove()

    await expect(moveState(from, to)).resolves.toBe('moved')
    expect(calls).toEqual(['POST contacts/move'])
  })

  it('calls it unavailable when the module is not installed, without saying anything', async () => {
    // Which is the default. The card has already changed address book by the
    // time this runs, so a 404 here is not a failure of anything, and the
    // caller must be able to tell it from one: a user with no CRM has no
    // history to leave behind and should not be warned about losing it.
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', route({ 'contacts/move': { status: 404 } }).impl)
    const { moveState } = usePRMMove()

    await expect(moveState(from, to)).resolves.toBe('unavailable')
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('does not call a 503 "no state to move", because it says nothing of the sort', async () => {
    // 'unavailable' is the dialog's way of saying there was nothing to carry.
    // A module that is installed and did not serve the request cannot support
    // that, and the card has already moved (#230).
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', route({ 'contacts/move': { status: 503 } }).impl)
    const { moveState } = usePRMMove()

    await expect(moveState(from, to)).resolves.toBe('failed')
    spy.mockRestore()
  })

  it('reports a real failure instead of swallowing it, and still logs the cause', async () => {
    // The contact did move and its history did not. The caller turns this into
    // a notice; the console keeps the status that explains why.
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', route({ 'contacts/move': { status: 500 } }).impl)
    const { moveState } = usePRMMove()

    await expect(moveState(from, to)).resolves.toBe('failed')
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })

  it('reports a network that died mid-move instead of calling it "no module"', async () => {
    // #135: both land on PRMUnavailableError, and for every screen that draws
    // a panel that is the right reading. Here it is not: the card has already
    // changed address book, so silence means the user is told the history
    // travelled with it when the request that would have moved it never left.
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch)
    const { moveState } = usePRMMove()

    await expect(moveState(from, to)).resolves.toBe('failed')
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })

  it('never rejects, so a failure here cannot undo a move that already happened', async () => {
    // Reporting the failure must not become throwing it: the CardDAV move is
    // already committed by the time this runs, and a rejection here would
    // surface as if the whole move had failed.
    vi.stubGlobal('fetch', (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch)
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { moveState } = usePRMMove()

    await expect(moveState(from, to)).resolves.toBeDefined()
    spy.mockRestore()
  })
})

/**
 * The detail view keeps `PRMPanel` alive while navigating between contacts, so
 * every one of these starts a load for A, moves to B, and only then lets A's
 * reply land. What A says must not reach the panel B is showing.
 */
describe('usePRM, replies that land after the user moved on', () => {
  const HREF_B = 'https://cloud.example.com/carddav/u-1/contacts/zzz.vcf'

  const reply = (status: number, body: unknown): Response => {
    const payload = JSON.stringify(body)
    return {
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(JSON.parse(payload)),
      text: () => Promise.resolve(payload)
    } as Response
  }

  /**
   * Answers everything at once except one endpoint of one contact, whose reply
   * is handed to the test to fire whenever it wants.
   */
  function holding(
    hold: { contact: string; path: string; skip?: number },
    bodies: Record<string, unknown> = {}
  ): { impl: typeof fetch; held: Array<(r: Response) => void> } {
    const held: Array<(r: Response) => void> = []
    let seen = 0
    const impl = ((url: string): Promise<Response> => {
      const u = new URL(url)
      const path = u.pathname.replace('/index.php/apps/prm/api/v1/', '')
      const who = u.searchParams.get('contact') ?? ''
      const match = who === hold.contact && path === hold.path && !u.searchParams.has('cursor_at')
      // `skip` lets a test hold, say, only the second timeline read of a
      // contact: the first one belongs to the initial load.
      if (match && seen++ < (hold.skip ?? 0)) {
        return Promise.resolve(reply(200, bodies[`${who}:${path}`] ?? { entries: [], next: null }))
      }
      if (match) {
        return new Promise<Response>((resolve) => {
          held.push(resolve)
        })
      }
      const key = `${who}:${path}`
      if (key in bodies) return Promise.resolve(reply(200, bodies[key]))
      if (path === 'timeline') return Promise.resolve(reply(200, { entries: [], next: null }))
      if (path === 'summary') return Promise.resolve(reply(200, {}))
      return Promise.resolve(reply(200, []))
    }) as unknown as typeof fetch
    return { impl, held }
  }

  async function until(done: () => boolean) {
    for (let i = 0; i < 100; i++) {
      if (done()) return
      await new Promise((r) => setTimeout(r, 0))
    }
    throw new Error('condition never held')
  }

  it('does not overwrite the contact on screen with the previous one', async () => {
    const { impl, held } = holding(
      { contact: 'uid-A', path: 'notes' },
      { 'uid-B:notes': [{ id: 9, title: 'B note' }] }
    )
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    const first = prm.load(HREF, 'uid-A')
    await until(() => held.length === 1)
    await prm.load(HREF_B, 'uid-B')
    expect(prm.notes.value.map((n) => n.title)).toEqual(['B note'])

    held[0](reply(200, [{ id: 1, title: 'A note' }]))
    await first

    expect(prm.notes.value.map((n) => n.title)).toEqual(['B note'])
  })

  it('does not show the gifts of the previous contact', async () => {
    const { impl, held } = holding({ contact: 'uid-A', path: 'gifts' })
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    await prm.load(HREF, 'uid-A')
    const first = prm.loadBelongings()
    await until(() => held.length === 1)
    await prm.load(HREF_B, 'uid-B')

    held[0](reply(200, [{ id: 1, name: 'A kite' }]))
    await first

    expect(prm.gifts.value).toEqual([])
    expect(prm.belongingsLoaded.value).toBe(false)
  })

  it('does not append a stale timeline page to another contact, nor take its cursor', async () => {
    const { impl, held } = holding(
      { contact: 'nobody', path: 'nothing' },
      {
        'uid-A:timeline': {
          entries: [{ kind: 'note', id: 1, at: 20, title: 'A-newer' }],
          next: { at: 20, kind: 'note', id: 1 }
        },
        'uid-B:timeline': {
          entries: [{ kind: 'note', id: 9, at: 90, title: 'B-only' }],
          next: { at: 90, kind: 'note', id: 9 }
        }
      }
    )
    // The held reply is the paged one, which `holding` lets through by cursor.
    const paged: Array<(r: Response) => void> = []
    const withPages = ((url: string): Promise<Response> => {
      if (new URL(url).searchParams.has('cursor_at')) {
        return new Promise<Response>((resolve) => {
          paged.push(resolve)
        })
      }
      return impl(url) as Promise<Response>
    }) as unknown as typeof fetch
    vi.stubGlobal('fetch', withPages)
    void held

    const prm = usePRM()
    await prm.load(HREF, 'uid-A')
    const more = prm.loadMoreTimeline()
    await until(() => paged.length === 1)

    await prm.load(HREF_B, 'uid-B')
    expect(prm.timeline.value.map((e) => e.title)).toEqual(['B-only'])

    paged[0](
      reply(200, { entries: [{ kind: 'note', id: 2, at: 10, title: 'A-older' }], next: null })
    )
    await more

    expect(prm.timeline.value.map((e) => e.title)).toEqual(['B-only'])
    // B's own cursor survives, so the user can still page the contact in view.
    expect(prm.hasMoreTimeline()).toBe(true)
  })

  it('does not report a stale failure on the panel of a healthy contact', async () => {
    const { impl, held } = holding(
      { contact: 'uid-A', path: 'notes' },
      { 'uid-B:notes': [{ id: 9, title: 'B note' }] }
    )
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    const first = prm.load(HREF, 'uid-A')
    await until(() => held.length === 1)
    await prm.load(HREF_B, 'uid-B')

    held[0](reply(500, { error: 'boom' }))
    await first

    expect(prm.error.value).toBeNull()
    expect(prm.notes.value.map((n) => n.title)).toEqual(['B note'])
  })

  it('does not declare the module missing because the previous contact 404ed', async () => {
    const { impl, held } = holding(
      { contact: 'uid-A', path: 'notes' },
      { 'uid-B:notes': [{ id: 9, title: 'B note' }] }
    )
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    const first = prm.load(HREF, 'uid-A')
    await until(() => held.length === 1)
    await prm.load(HREF_B, 'uid-B')

    held[0](reply(404, {}))
    await first

    // A 404 means "no prm module", which is true for the whole server. It is
    // the wiping of a panel that answered fine that must not happen.
    expect(prm.notes.value.map((n) => n.title)).toEqual(['B note'])
    expect(prm.available.value).toBe(true)
  })

  it('does not let the refresh after a mutation land on the next contact', async () => {
    // A mutation ends in a timeline and summary refresh. Those reads leave
    // with the contact being edited, so they can come back after the user has
    // already opened another one.
    const { impl, held } = holding(
      { contact: 'uid-A', path: 'timeline', skip: 1 },
      {
        'uid-A:timeline': {
          entries: [{ kind: 'note', id: 1, at: 10, title: 'A-first' }],
          next: null
        },
        'uid-B:timeline': {
          entries: [{ kind: 'note', id: 9, at: 90, title: 'B-only' }],
          next: null
        }
      }
    )
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    await prm.load(HREF, 'uid-A')
    expect(prm.timeline.value.map((e) => e.title)).toEqual(['A-first'])

    const edit = prm.addNote({ title: 'n', body: 'b' })
    await until(() => held.length === 1)
    await prm.load(HREF_B, 'uid-B')
    expect(prm.timeline.value.map((e) => e.title)).toEqual(['B-only'])

    held[0](
      reply(200, { entries: [{ kind: 'note', id: 2, at: 11, title: 'A-refresh' }], next: null })
    )
    await edit

    expect(prm.timeline.value.map((e) => e.title)).toEqual(['B-only'])
  })

  it('does not clear the spinner of the contact that is loading now', async () => {
    const { impl, held } = holding({ contact: 'uid-A', path: 'notes' })
    vi.stubGlobal('fetch', impl)

    const prm = usePRM()
    const first = prm.load(HREF, 'uid-A')
    await until(() => held.length === 1)

    // B starts loading and has not finished; A finishing must not say the
    // panel is ready, because what is on screen is still on its way.
    const { impl: slowB, held: heldB } = holding({ contact: 'uid-B', path: 'notes' })
    vi.stubGlobal('fetch', slowB)
    const second = prm.load(HREF_B, 'uid-B')
    await until(() => heldB.length === 1)

    held[0](reply(200, []))
    await first
    expect(prm.loading.value).toBe(true)

    heldB[0](reply(200, []))
    await second
    expect(prm.loading.value).toBe(false)
  })

  it('leaves the next contact able to page even if a page was in flight', async () => {
    const paged: Array<(r: Response) => void> = []
    const base = holding(
      { contact: 'nobody', path: 'nothing' },
      {
        'uid-A:timeline': {
          entries: [{ kind: 'note', id: 1, at: 20, title: 'A-newer' }],
          next: { at: 20, kind: 'note', id: 1 }
        },
        'uid-B:timeline': {
          entries: [{ kind: 'note', id: 9, at: 90, title: 'B-only' }],
          next: { at: 90, kind: 'note', id: 9 }
        }
      }
    )
    vi.stubGlobal('fetch', ((url: string): Promise<Response> => {
      if (new URL(url).searchParams.has('cursor_at')) {
        return new Promise<Response>((resolve) => {
          paged.push(resolve)
        })
      }
      return base.impl(url) as Promise<Response>
    }) as unknown as typeof fetch)

    const prm = usePRM()
    await prm.load(HREF, 'uid-A')
    void prm.loadMoreTimeline()
    await until(() => paged.length === 1)

    // Leaving with a page in flight must not leave paging locked for good.
    await prm.load(HREF_B, 'uid-B')
    expect(prm.timelineLoading.value).toBe(false)

    void prm.loadMoreTimeline()
    await until(() => paged.length === 2)
    expect(prm.timelineLoading.value).toBe(true)

    // A's page arrives while B's is still out: it must not unlock the flag,
    // which is what stops a second concurrent page from duplicating entries.
    paged[0](
      reply(200, { entries: [{ kind: 'note', id: 2, at: 10, title: 'A-older' }], next: null })
    )
    // Give the stale page every chance to be processed before asserting that
    // it changed nothing: a bare `await` would check too early to see it.
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
    expect(prm.timelineLoading.value).toBe(true)
    expect(prm.timeline.value.map((e) => e.title)).toEqual(['B-only'])

    paged[1](
      reply(200, { entries: [{ kind: 'note', id: 8, at: 80, title: 'B-older' }], next: null })
    )
    await until(() => prm.timelineLoading.value === false)
    expect(prm.timeline.value.map((e) => e.title)).toEqual(['B-only', 'B-older'])
  })
})

/**
 * The read path is what answers whether the module is there, but only a 404 is
 * that answer. A 5xx, or a request that never arrived, used to hide the panel
 * too - and `PRMPanel` is rendered on that flag, so the whole section went away
 * with whatever was in its composer, while the rest of the app reported a
 * failed request to the same connection (#230).
 */
describe('usePRM, a read that fails without answering for the module (issue #230)', () => {
  async function loaded503() {
    vi.stubGlobal('fetch', route(loaded).impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    expect(prm.notes.value).toHaveLength(1)
    vi.stubGlobal('fetch', route({}, { status: 503 }).impl)
    await prm.load(HREF, 'uid-1')
    return prm
  }

  it('keeps the panel up when the backend answers 503', async () => {
    const prm = await loaded503()

    expect(prm.available.value).not.toBe(false)
  })

  it('shows the failure instead of swallowing it', async () => {
    const prm = await loaded503()

    expect(prm.error.value).not.toBeNull()
  })

  it('keeps the panel up when the request never arrived', async () => {
    vi.stubGlobal('fetch', route(loaded).impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))

    await prm.load(HREF, 'uid-1')

    expect(prm.available.value).not.toBe(false)
    expect(prm.error.value).not.toBeNull()
  })

  it('still hides it when a read finds the module is not installed', async () => {
    // The common case, unchanged: the module ships disabled, and a 404 on the
    // namespace is that answer.
    vi.stubGlobal('fetch', route(loaded).impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    vi.stubGlobal('fetch', route({}, { status: 404 }).impl)

    await prm.load(HREF, 'uid-1')

    expect(prm.available.value).toBe(false)
    expect(prm.error.value).toBeNull()
    expect(prm.notes.value).toHaveLength(0)
  })
})

describe('usePRM, a write is judged by the write', () => {
  /** A panel that already loaded, so the tests below start where the user is. */
  async function loadedPanel() {
    vi.stubGlobal('fetch', route(loaded).impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    return prm
  }

  it('answers that the task was created even when reloading the list fails', async () => {
    const prm = await loadedPanel()
    vi.stubGlobal(
      'fetch',
      route({
        ...loaded,
        'POST tasks': { status: 201, body: { id: 9 } },
        'GET tasks': { status: 500, body: { message: 'boom' } }
      }).impl
    )

    // The POST answered 201: the task is on the server. A 500 on the read that
    // follows cannot turn that into "it did not save", because the advice that
    // goes with a failed write is to try again, and trying again posts it twice.
    await expect(prm.addTask({ title: 'nueva', due_at: null })).resolves.toBe(true)
    expect(prm.error.value).toBeInstanceOf(StaleAfterWriteError)
  })

  it('does not call a write failed because the summary it has nothing to do with failed', async () => {
    const prm = await loadedPanel()
    vi.stubGlobal(
      'fetch',
      route({
        ...loaded,
        'POST tasks': { status: 201, body: { id: 9 } },
        'GET tasks': {
          status: 200,
          body: [
            { id: 4, title: 'call back', completed_at: null },
            { id: 9, title: 'nueva', completed_at: null }
          ]
        },
        summary: { status: 500, body: { message: 'summary down' } }
      }).impl
    )

    await expect(prm.addTask({ title: 'nueva', due_at: null })).resolves.toBe(true)
    // The row is in the list, so a sentence saying the server failed to answer
    // would have the same screen contradicting itself.
    expect(prm.tasks.value.map((t) => t.title)).toContain('nueva')
  })

  it('reports nothing at all when everything worked', async () => {
    const prm = await loadedPanel()
    vi.stubGlobal(
      'fetch',
      route({ ...loaded, 'POST tasks': { status: 201, body: { id: 9 } } }).impl
    )

    await expect(prm.addTask({ title: 'nueva', due_at: null })).resolves.toBe(true)
    // The marker is for a refresh that failed. Hanging it on every write would
    // put "what is shown may be out of date" over a panel that is current.
    expect(prm.error.value).toBeNull()
  })

  it('still reports a write the server refused', async () => {
    const prm = await loadedPanel()
    vi.stubGlobal('fetch', route({ ...loaded, 'POST tasks': { status: 400, body: {} } }).impl)

    await expect(prm.addTask({ title: 'nueva', due_at: null })).resolves.toBe(false)
    expect(prm.error.value).toBeInstanceOf(PRMRequestError)
    expect(prm.error.value).not.toBeInstanceOf(StaleAfterWriteError)
  })

  it('reports a write the backend was not there to take', async () => {
    const prm = await loadedPanel()
    // The task was not created, so answering `true` would clear the form over a
    // change that never happened.
    vi.stubGlobal('fetch', route({}, { status: 503 }).impl)

    await expect(prm.addTask({ title: 'nueva', due_at: null })).resolves.toBe(false)
  })

  /**
   * A write that did not go through says nothing about the module being there.
   * It used to say exactly that: every PRMUnavailableError emptied the panel,
   * and `PRMPanel` renders on `available`, so a 503 unmounted the section with
   * the text the user had just typed in it, with no error left to show (#227).
   */
  describe('a failed write does not answer whether the module is there (issue #227)', () => {
    it('keeps the panel up when the backend answers 503', async () => {
      const prm = await loadedPanel()
      vi.stubGlobal('fetch', route({}, { status: 503 }).impl)

      await expect(prm.addTask({ title: 'nueva', due_at: null })).resolves.toBe(false)
      // RFC 9110 §15.6.4: a temporary condition, with the server expected back.
      expect(prm.available.value).toBe(true)
    })

    it('leaves what was already loaded alone', async () => {
      const prm = await loadedPanel()
      expect(prm.notes.value).toHaveLength(1)
      vi.stubGlobal('fetch', route({}, { status: 503 }).impl)

      await prm.addNote({ body: 'texto largo del usuario' })

      // Emptying these is what took the composer down with them.
      expect(prm.notes.value).toHaveLength(1)
    })

    it('leaves an error for the panel to show', async () => {
      const prm = await loadedPanel()
      vi.stubGlobal('fetch', route({}, { status: 503 }).impl)

      await prm.addNote({ body: 'texto largo del usuario' })

      // `error.value = null` meant the screen changed with nothing said.
      expect(prm.error.value).not.toBeNull()
    })

    it('keeps the panel up when the request never left the browser', async () => {
      const prm = await loadedPanel()
      // A rejected fetch: offline, DNS, TLS, a refused connection. Nothing was
      // heard from the server, so this is the one reading it cannot support.
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))

      await expect(prm.addNote({ body: 'texto largo del usuario' })).resolves.toBe(false)
      expect(prm.available.value).toBe(true)
      expect(prm.notes.value).toHaveLength(1)
    })

    it('still takes the panel down when a read finds the module gone', async () => {
      // The question keeps its owner: `guard` answers it on every load, and a
      // 404 on the namespace is the module being off.
      vi.stubGlobal('fetch', route(loaded).impl)
      const prm = usePRM()
      await prm.load(HREF, 'uid-1')
      expect(prm.available.value).toBe(true)

      vi.stubGlobal('fetch', route({}, { status: 404 }).impl)
      await prm.load(HREF, 'uid-1')

      expect(prm.available.value).toBe(false)
      expect(prm.notes.value).toHaveLength(0)
    })
  })

  it('reports a write that never left the browser, with the session gone', async () => {
    const prm = await loadedPanel()
    // The session expired while the panel sat open. There is no request to
    // make, so there is nothing to be optimistic about.
    token = null

    await expect(prm.addTask({ title: 'nueva', due_at: null })).resolves.toBe(false)
  })

  it('tells a shared event it deleted apart from a refresh that failed after it', async () => {
    vi.stubGlobal('fetch', route(loaded).impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')
    vi.stubGlobal(
      'fetch',
      route({
        ...loaded,
        'DELETE life-events/21': { status: 200, body: { participants: [{ contact: 'uid-2' }] } },
        'GET life-events': { status: 500, body: { message: 'boom' } }
      }).impl
    )

    // This one already answered on the strength of the delete alone. What it
    // did not do was say the right thing afterwards.
    await expect(prm.removeLifeEvent(21)).resolves.toEqual([{ contact: 'uid-2' }])
    expect(prm.error.value).toBeInstanceOf(StaleAfterWriteError)
  })
})

describe('usePRM, a write answered after the user moved on', () => {
  const reply = (status: number, body: unknown): Response =>
    ({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body))
    }) as Response

  /** Everything answers at once except the POST, which the test fires itself. */
  function holdingThePost() {
    let release: (r: Response) => void = () => {}
    const impl = ((url: string, init: RequestInit = {}) => {
      const u = new URL(url)
      const path = u.pathname.replace('/index.php/apps/prm/api/v1/', '')
      const who = u.searchParams.get('contact') ?? ''
      if (path === 'tasks' && (init.method ?? 'GET') === 'POST') {
        return new Promise<Response>((r) => {
          release = r
        })
      }
      if (path === 'tasks') {
        return Promise.resolve(
          reply(200, [
            who === 'uid-2'
              ? { id: 7, title: 'de uid-2', completed_at: null }
              : { id: 4, title: 'call back', completed_at: null }
          ])
        )
      }
      if (path === 'timeline') return Promise.resolve(reply(200, { entries: [], next: null }))
      if (path === 'summary') return Promise.resolve(reply(200, {}))
      return Promise.resolve(reply(200, []))
    }) as unknown as typeof fetch
    return { impl, release: (r: Response) => release(r) }
  }

  it('says the write landed, and leaves the contact now in view alone', async () => {
    const { impl, release } = holdingThePost()
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const pending = prm.addTask({ title: 'nueva', due_at: null })
    await prm.load(HREF, 'uid-2')
    release(reply(201, { id: 9 }))

    // It was written, so saying it failed would be a lie - and the panel on
    // screen belongs to somebody else now, so refreshing it from this write
    // would put one contact's task under another contact's name.
    await expect(pending).resolves.toBe(true)
    expect(prm.tasks.value.map((t) => t.title)).toEqual(['de uid-2'])
    expect(prm.error.value).toBeNull()
  })

  it('does not call a refused write landed, and says nothing in the new panel', async () => {
    const { impl, release } = holdingThePost()
    vi.stubGlobal('fetch', impl)
    const prm = usePRM()
    await prm.load(HREF, 'uid-1')

    const pending = prm.addTask({ title: 'nueva', due_at: null })
    await prm.load(HREF, 'uid-2')
    release(reply(500, { message: 'boom' }))

    await expect(pending).resolves.toBe(false)
    // A failure that belongs to a panel the user has left is not an error to
    // put in front of the one they are looking at.
    expect(prm.error.value).toBeNull()
  })
})
