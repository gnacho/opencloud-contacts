import { describe, it, expect } from 'vitest'
import {
  bookFromHref,
  isValidNtfyTopic,
  suggestNtfyTopic,
  collectionPathOf,
  createPRMClient,
  cursorParams,
  PRMRequestError,
  PRMUnavailableError,
  scopeQuery
} from './prm-client'

interface Call {
  url: string
  method: string
  headers: Record<string, string>
  body?: string
}

/** fetch double that records the calls and replays canned responses. */
function fakeFetch(responses: Array<{ status: number; body?: unknown; text?: string }>) {
  const calls: Call[] = []
  const impl = ((url: string, init: RequestInit = {}) => {
    calls.push({
      url,
      method: init.method ?? 'GET',
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body as string | undefined
    })
    const next = responses.shift() ?? { status: 200, body: {} }
    const payload = next.text ?? (next.body === undefined ? '' : JSON.stringify(next.body))
    return Promise.resolve({
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: () => Promise.resolve(JSON.parse(payload)),
      text: () => Promise.resolve(payload)
    } as Response)
  }) as unknown as typeof fetch
  return { impl, calls }
}

function client(
  responses: Array<{ status: number; body?: unknown; text?: string }>,
  token: string | null = 'tok'
) {
  const { impl, calls } = fakeFetch(responses)
  return {
    calls,
    prm: createPRMClient({
      origin: 'https://cloud.example.com',
      getToken: () => token,
      fetchImpl: impl
    })
  }
}

describe('bookFromHref', () => {
  it('takes the collection part of an absolute href', () => {
    expect(bookFromHref('https://cloud.example.com/carddav/u-1/contacts/abc.vcf')).toBe(
      '/carddav/u-1/contacts/'
    )
  })

  it('takes the collection part of a path href', () => {
    expect(bookFromHref('/carddav/u-1/contacts/abc.vcf')).toBe('/carddav/u-1/contacts/')
  })

  it('has no book for a contact that was never stored', () => {
    expect(bookFromHref(undefined)).toBe('')
    expect(bookFromHref('')).toBe('')
  })

  it('has no book when the href is a bare name or unparseable', () => {
    expect(bookFromHref('abc.vcf')).toBe('')
    expect(bookFromHref('/abc.vcf')).toBe('')
    expect(bookFromHref('http://[bad')).toBe('')
  })
})

describe('collectionPathOf', () => {
  it('agrees with bookFromHref for the same collection', () => {
    // This is the whole reason the function exists. The PRM scope key of a
    // contact comes from its own href; the name of a book comes from the
    // book's URL. If the two disagree by so much as a trailing slash, every
    // lookup by book misses and the panel comes back empty.
    const book = 'https://cloud.example.com/carddav/u-1/contacts/'
    expect(collectionPathOf(book)).toBe(bookFromHref(`${book}abc.vcf`))
  })

  it('adds the trailing slash a server may omit', () => {
    // A collection href without a trailing slash is legal, and plenty of
    // servers send one.
    expect(collectionPathOf('https://cloud.example.com/carddav/u-1/contacts')).toBe(
      '/carddav/u-1/contacts/'
    )
  })

  it('accepts a path as well as an absolute URL', () => {
    expect(collectionPathOf('/carddav/u-1/contacts/')).toBe('/carddav/u-1/contacts/')
  })

  it('has no key for nothing, or for the root', () => {
    expect(collectionPathOf(undefined)).toBe('')
    expect(collectionPathOf('')).toBe('')
    expect(collectionPathOf('/')).toBe('')
    expect(collectionPathOf('http://[bad')).toBe('')
  })
})

describe('scopeQuery', () => {
  it('always sends the book and sends the contact when there is one', () => {
    expect(scopeQuery('/carddav/u-1/contacts/')).toBe('book=%2Fcarddav%2Fu-1%2Fcontacts%2F')
    expect(scopeQuery('b', 'uid-1')).toBe('book=b&contact=uid-1')
  })

  it('drops empty extras so a default is not overridden with nothing', () => {
    expect(scopeQuery('b', undefined, { limit: undefined, from: '', until: 10 })).toBe(
      'book=b&until=10'
    )
  })

  it('encodes a uid that holds url characters', () => {
    expect(scopeQuery('b', 'a/b?c#d')).toBe('book=b&contact=a%2Fb%3Fc%23d')
  })
})

describe('cursorParams', () => {
  it('is empty without a cursor', () => {
    expect(cursorParams(null)).toEqual({})
  })

  it('expands the keyset cursor into its three parameters', () => {
    expect(cursorParams({ at: 10, kind: 'note', id: 3 })).toEqual({
      cursor_at: 10,
      cursor_kind: 'note',
      cursor_id: 3
    })
  })
})

describe('createPRMClient', () => {
  it('lists notes scoped to the book and the contact, with the bearer token', async () => {
    const { prm, calls } = client([{ status: 200, body: [{ id: 1, title: 'x' }] }])
    const notes = await prm.listNotes('/carddav/u-1/contacts/', 'uid-1')

    expect(notes).toHaveLength(1)
    expect(calls[0].method).toBe('GET')
    expect(calls[0].url).toBe(
      'https://cloud.example.com/index.php/apps/prm/api/v1/notes' +
        '?book=%2Fcarddav%2Fu-1%2Fcontacts%2F&contact=uid-1'
    )
    expect(calls[0].headers.Authorization).toBe('Bearer tok')
    expect(calls[0].headers['Content-Type']).toBeUndefined()
  })

  it('sends a create as JSON', async () => {
    const { prm, calls } = client([{ status: 201, body: { id: 7 } }])
    await prm.createNote('b', 'uid-1', { body: 'hello', pinned: true })

    expect(calls[0].method).toBe('POST')
    expect(calls[0].headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(calls[0].body!)).toEqual({ body: 'hello', pinned: true })
  })

  it('addresses an update and a delete by id, without the scope', async () => {
    const { prm, calls } = client([{ status: 200, body: { id: 7 } }, { status: 204 }])
    await prm.updateNote(7, { body: 'edited' })
    await prm.deleteNote(7)

    expect(calls[0].url).toBe('https://cloud.example.com/index.php/apps/prm/api/v1/notes/7')
    expect(calls[1].method).toBe('DELETE')
    expect(calls[1].url).toBe('https://cloud.example.com/index.php/apps/prm/api/v1/notes/7')
  })

  it('returns nothing for a 204 instead of trying to parse a body', async () => {
    const { prm } = client([{ status: 204 }])
    await expect(prm.deleteTask(1)).resolves.toBeUndefined()
  })

  it('posts a dismiss to the reminder subroute', async () => {
    const { prm, calls } = client([{ status: 200, body: { id: 3 } }])
    await prm.dismissReminder(3)

    expect(calls[0].method).toBe('POST')
    expect(calls[0].url).toBe(
      'https://cloud.example.com/index.php/apps/prm/api/v1/reminders/3/dismiss'
    )
  })

  it('sends the upcoming window and skips the parameters left out', async () => {
    const { prm, calls } = client([{ status: 200, body: [] }])
    await prm.upcomingReminders('b', { until: 99 })

    expect(calls[0].url).toBe(
      'https://cloud.example.com/index.php/apps/prm/api/v1/reminders/upcoming?book=b&until=99'
    )
  })

  it('pages the timeline with the keyset cursor', async () => {
    const { prm, calls } = client([{ status: 200, body: { entries: [], next: null } }])
    await prm.timeline('b', 'uid-1', { at: 10, kind: 'note', id: 3 }, 50)

    expect(calls[0].url).toBe(
      'https://cloud.example.com/index.php/apps/prm/api/v1/timeline' +
        '?book=b&contact=uid-1&cursor_at=10&cursor_kind=note&cursor_id=3&limit=50'
    )
  })

  it('unwraps the contacts envelope', async () => {
    const { prm } = client([{ status: 200, body: { contacts: ['a', 'b'] } }])
    expect(await prm.contacts('b')).toEqual(['a', 'b'])
  })

  it('answers an empty list when the contacts envelope has no array', async () => {
    const { prm } = client([{ status: 200, body: {} }])
    expect(await prm.contacts('b')).toEqual([])
  })

  it('picks one contact out of the book summary', async () => {
    const { prm } = client([
      {
        status: 200,
        body: { book: 'b', contacts: { 'uid-1': { contact: 'uid-1', open_tasks: 2 } } }
      }
    ])
    expect(await prm.contactSummary('b', 'uid-1')).toMatchObject({ open_tasks: 2 })
  })

  it('answers null for a contact with no state yet', async () => {
    const { prm } = client([{ status: 200, body: { book: 'b', contacts: {} } }])
    expect(await prm.contactSummary('b', 'uid-1')).toBeNull()
  })

  // Degradation: an instance with the module disabled answers 404 to the whole
  // namespace, and that must never reach the user as an error.
  it('treats a 404 as "the module is not here"', async () => {
    const { prm } = client([{ status: 404, text: 'not found' }])
    await expect(prm.listNotes('b', 'uid-1')).rejects.toBeInstanceOf(PRMUnavailableError)
  })

  it('treats a gateway failure as "not here", not as a rejected request', async () => {
    const { prm } = client([{ status: 502, text: 'bad gateway' }])
    await expect(prm.listNotes('b', 'uid-1')).rejects.toBeInstanceOf(PRMUnavailableError)
  })

  it('treats a network failure as "not here"', async () => {
    const impl = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch
    const prm = createPRMClient({
      origin: 'https://cloud.example.com',
      getToken: () => 'tok',
      fetchImpl: impl
    })
    await expect(prm.listNotes('b', 'uid-1')).rejects.toThrow(/offline/)
  })

  // #135: the two situations stay one error type, because that is what every
  // panel wants, but they no longer look identical to a caller that asks.
  it('says a network failure was the network and not a missing module', async () => {
    const impl = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch
    const prm = createPRMClient({
      origin: 'https://cloud.example.com',
      getToken: () => 'tok',
      fetchImpl: impl
    })
    const err = await prm.listNotes('b', 'uid-1').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(PRMUnavailableError)
    expect((err as PRMUnavailableError).reason).toBe('network')
  })

  it('says a 404 was an answer, because the server gave one', async () => {
    // An answer, even a negative one, is evidence about the module. Its absence
    // is not, and the move dialog is the caller that needs the difference.
    const { prm } = client([{ status: 404, text: 'not found' }])
    const err = await prm.listNotes('b', 'uid-1').catch((e: unknown) => e)
    expect((err as PRMUnavailableError).reason).toBe('module')
  })

  it('does not even try without an access token', async () => {
    const { prm, calls } = client([{ status: 200, body: [] }], null)
    await expect(prm.listNotes('b', 'uid-1')).rejects.toBeInstanceOf(PRMUnavailableError)
    expect(calls).toHaveLength(0)
  })

  // `getToken` is typed `string | null | undefined` because the host app hands
  // over whatever its auth store currently holds, which before a session is
  // established is not always null. All three mean the same thing, and sending
  // `Bearer ` instead would come back a 401 and reach the panel as a rejected
  // request rather than as the silence an unauthenticated state deserves.
  it.each([
    ['an empty string', ''],
    ['undefined', undefined]
  ])('treats %s as no token at all', async (_label, token) => {
    const { impl, calls } = fakeFetch([{ status: 200, body: [] }])
    const prm = createPRMClient({
      origin: 'https://cloud.example.com',
      getToken: () => token,
      fetchImpl: impl
    })
    await expect(prm.listNotes('b', 'uid-1')).rejects.toBeInstanceOf(PRMUnavailableError)
    expect(calls).toHaveLength(0)
  })

  // A rejected request is a different thing: the module answered, the input was
  // wrong, and the message belongs on screen.
  it('surfaces the error message of a rejected request', async () => {
    const { prm } = client([{ status: 400, body: { error: '2023-02 has no day 29' } }])
    await expect(
      prm.createDate('b', 'uid-1', { label: 'x', month: 2, day: 29, year: 2023 })
    ).rejects.toThrow('2023-02 has no day 29')
  })

  // Both fields are the server's own words, so neither is wrong on screen, but
  // the order is a choice: `error` is what the module sets deliberately for a
  // rejection, `message` is what a framework fills in on its way out.
  it('prefers the error field over the message field when both are there', async () => {
    const { prm } = client([
      { status: 400, body: { error: 'day 29 is not in February 2023', message: 'Bad Request' } }
    ])
    await expect(
      prm.createDate('b', 'uid-1', { label: 'x', month: 2, day: 29, year: 2023 })
    ).rejects.toThrow('day 29 is not in February 2023')
  })

  it('keeps the status and the explanation of a rejected request', async () => {
    const { prm } = client([{ status: 403, text: 'forbidden' }])
    const err = await prm.listNotes('b', 'uid-1').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(PRMRequestError)
    expect((err as PRMRequestError).status).toBe(403)
    expect((err as PRMRequestError).detail).toBe('forbidden')
  })

  it('invents no explanation when the error body is empty', async () => {
    const { prm } = client([{ status: 400, text: '' }])
    const err = await prm.listNotes('b', 'uid-1').catch((e: unknown) => e)

    // It used to synthesise the string `HTTP 400` here, which views then showed
    // as though the server had written it. The caller already has the status.
    expect((err as PRMRequestError).detail).toBeUndefined()
    expect((err as PRMRequestError).status).toBe(400)
  })
})

describe('relationships', () => {
  it('scopes the list and the create, and keys the edit by id alone', async () => {
    const { prm, calls } = client([
      { status: 200, body: [] },
      { status: 201, body: { id: 7 } },
      { status: 200, body: { id: 7 } },
      { status: 204 }
    ])
    await prm.listRelationships('/book/', 'uid-1')
    await prm.createRelationship('/book/', 'uid-1', { other: 'uid-2', type: 'parent' })
    await prm.updateRelationship(7, { type: 'child', perspective: 'uid-2' })
    await prm.deleteRelationship(7)

    expect(calls[0].url).toContain('relationships?book=%2Fbook%2F&contact=uid-1')
    expect(calls[0].method).toBe('GET')
    expect(calls[1].method).toBe('POST')
    expect(JSON.parse(calls[1].body as string)).toEqual({ other: 'uid-2', type: 'parent' })
    expect(calls[2].url).toContain('relationships/7')
    expect(calls[2].url).not.toContain('book=')
    // The perspective travels: without it the backend would store the slug as
    // given and flip a relationship edited from its inverted side.
    expect(JSON.parse(calls[2].body as string)).toEqual({ type: 'child', perspective: 'uid-2' })
    expect(calls[3].method).toBe('DELETE')
  })

  it('asks for the type catalogue with no scope at all', async () => {
    const { prm, calls } = client([
      { status: 200, body: [{ slug: 'parent', inverse: 'child', group: 'family' }] }
    ])
    const types = await prm.relationshipTypes()
    expect(types).toHaveLength(1)
    expect(calls[0].url).toBe(
      'https://cloud.example.com/index.php/apps/prm/api/v1/relationship-types'
    )
  })

  it('leaves the depth out of the graph request when it is not given', async () => {
    const { prm, calls } = client([
      { status: 200, body: { root: 'uid-1', depth: 2, nodes: [], edges: [], truncated: false } },
      { status: 200, body: { root: 'uid-1', depth: 3, nodes: [], edges: [], truncated: false } }
    ])
    await prm.relationshipGraph('/book/', 'uid-1')
    await prm.relationshipGraph('/book/', 'uid-1', 3)

    // Sending depth=0 would override the backend's own default, which is the
    // single definition of what "a family tree" means by default.
    expect(calls[0].url).not.toContain('depth=')
    expect(calls[1].url).toContain('depth=3')
  })

  it('reports a refused relationship instead of swallowing it', async () => {
    const { prm } = client([
      { status: 400, body: { error: 'that relationship is already recorded' } }
    ])
    await expect(
      prm.createRelationship('/book/', 'uid-1', { other: 'uid-2', type: 'parent' })
    ).rejects.toThrow('that relationship is already recorded')
  })
})

describe('belongings', () => {
  it('scopes the three collections and keys their edits by id alone', async () => {
    const { prm, calls } = client([
      { status: 200, body: [] },
      { status: 201, body: { id: 1 } },
      { status: 200, body: { id: 1 } },
      { status: 204 },
      { status: 200, body: [] },
      { status: 201, body: { id: 2 } },
      { status: 204 },
      { status: 200, body: [] },
      { status: 201, body: { id: 3 } },
      { status: 204 }
    ])

    await prm.listGifts('/book/', 'uid-1')
    await prm.createGift('/book/', 'uid-1', { name: 'A kite' })
    await prm.updateGift(1, { name: 'A kite', status: 'given' })
    await prm.deleteGift(1)
    await prm.listDebts('/book/', 'uid-1')
    await prm.createDebt('/book/', 'uid-1', {
      direction: 'they_owe',
      amount: 1250,
      currency: 'EUR'
    })
    await prm.deleteDebt(2)
    await prm.listPets('/book/', 'uid-1')
    await prm.createPet('/book/', 'uid-1', { name: 'Lola', species: 'cat' })
    await prm.deletePet(3)

    expect(calls[0].url).toContain('gifts?book=%2Fbook%2F&contact=uid-1')
    expect(calls[1].method).toBe('POST')
    expect(calls[2].url).toContain('gifts/1')
    expect(calls[2].url).not.toContain('book=')
    expect(calls[3].method).toBe('DELETE')
    expect(calls[4].url).toContain('debts?book=%2Fbook%2F&contact=uid-1')
    // The amount goes over the wire as the integer the backend stores: a float
    // here is how 12.50 arrives as 12.499999999999998.
    expect(JSON.parse(calls[5].body as string).amount).toBe(1250)
    expect(calls[7].url).toContain('pets?book=%2Fbook%2F&contact=uid-1')
    expect(calls[9].url).toContain('pets/3')
  })

  it('asks for the balances under the debts collection, scoped', async () => {
    const { prm, calls } = client([
      { status: 200, body: [{ currency: 'EUR', they_owe: 5000, i_owe: 0, net: 5000 }] }
    ])
    const balances = await prm.debtBalances('/book/', 'uid-1')

    expect(balances).toHaveLength(1)
    // A path that lost its prefix would be read as a debt with the id
    // "balances", which 404s only once there is a backend to answer.
    expect(calls[0].url).toContain('debts/balances?book=%2Fbook%2F&contact=uid-1')
  })

  it('asks for the species catalogue with no scope at all', async () => {
    const { prm, calls } = client([{ status: 200, body: [{ slug: 'cat' }] }])
    const species = await prm.petSpecies()

    expect(species).toEqual([{ slug: 'cat' }])
    expect(calls[0].url).toBe('https://cloud.example.com/index.php/apps/prm/api/v1/pet-species')
  })
})

describe('isValidNtfyTopic', () => {
  it('accepts what ntfy accepts', () => {
    expect(isValidNtfyTopic('prm-abc123')).toBe(true)
    expect(isValidNtfyTopic('A_b-9')).toBe(true)
    expect(isValidNtfyTopic('x'.repeat(64))).toBe(true)
  })

  it('accepts the empty string, which is how delivery is turned off', () => {
    // Not a separate "disabled" flag: clearing the field is what the backend
    // reads as off, so rejecting empty would make it impossible to stop.
    expect(isValidNtfyTopic('')).toBe(true)
  })

  it('rejects what the server would reject, before the round trip', () => {
    expect(isValidNtfyTopic('x'.repeat(65))).toBe(false)
    expect(isValidNtfyTopic('has space')).toBe(false)
    expect(isValidNtfyTopic('slash/es')).toBe(false)
    expect(isValidNtfyTopic('acentuado-ñ')).toBe(false)
    // A topic goes into a URL path, so these matter beyond mere validation.
    expect(isValidNtfyTopic('../escape')).toBe(false)
    expect(isValidNtfyTopic('a?b')).toBe(false)
  })
})

describe('suggestNtfyTopic', () => {
  it('suggests something nobody is going to guess, and that ntfy accepts', () => {
    const topic = suggestNtfyTopic()
    expect(isValidNtfyTopic(topic)).toBe(true)
    expect(topic.startsWith('prm-')).toBe(true)
    expect(topic.length).toBe(20)
  })

  it('does not repeat itself', () => {
    const many = new Set(Array.from({ length: 50 }, () => suggestNtfyTopic()))
    expect(many.size).toBe(50)
  })

  it('avoids characters that are misread when typed into a phone', () => {
    // The user copies this to another device by hand, so 0/o and 1/l are a
    // support request waiting to happen.
    //
    // Every position of the alphabet is probed, not one: filling the bytes
    // with a single value only ever reaches the same letter, so a mutant that
    // restored the full a-z0-9 alphabet survived this assertion while the test
    // still looked like it was about look-alikes.
    const walked = [0, 16, 32].map((offset) =>
      suggestNtfyTopic(
        (n) => new Uint8Array(Array.from({ length: n }, (_, i) => i + offset))
      ).slice(4)
    )
    const seen = new Set(walked.join(''))
    expect(seen.size).toBeGreaterThanOrEqual(28)
    for (const char of seen) expect(char).not.toMatch(/[01lo]/)
    // Vowels too: a random string that spells something is a string somebody
    // will decide is memorable and reuse.
    expect(walked.join('')).not.toMatch(/[aeiu]/)
  })

  it('draws from the source it was given, so randomness is testable', () => {
    const first = suggestNtfyTopic((n) => new Uint8Array(n).fill(0))
    const second = suggestNtfyTopic((n) => new Uint8Array(n).fill(0))
    expect(first).toBe(second)
  })
})

describe('settings', () => {
  it('reads the per-user settings without a book scope', () => {
    // Deliberately unscoped: the topic belongs to the person, not to one of
    // their address books, which is why there is no ?book= here.
    const { prm, calls } = client([{ status: 200, body: { ntfy_topic: 'prm-xyz' } }])
    return prm.settings().then((out) => {
      expect(out).toEqual({ ntfy_topic: 'prm-xyz' })
      expect(calls[0].url).toBe('https://cloud.example.com/index.php/apps/prm/api/v1/settings')
      expect(calls[0].method).toBe('GET')
    })
  })

  it('treats an unset topic as an empty string rather than an error', () => {
    const { prm } = client([{ status: 200, body: { ntfy_topic: '' } }])
    return prm.settings().then((out) => expect(out.ntfy_topic).toBe(''))
  })

  it('saves with PUT and sends the topic as the body', () => {
    const { prm, calls } = client([{ status: 200, body: { ntfy_topic: 'prm-xyz' } }])
    return prm.saveSettings({ ntfy_topic: 'prm-xyz' }).then(() => {
      expect(calls[0].method).toBe('PUT')
      expect(calls[0].body).toBe(JSON.stringify({ ntfy_topic: 'prm-xyz' }))
      expect(calls[0].headers['Content-Type']).toBe('application/json')
    })
  })

  it('sends an empty topic as an empty topic, not as an omitted field', () => {
    // An omitted field would leave the stored topic untouched, so clearing the
    // box would look like it worked and change nothing.
    const { prm, calls } = client([{ status: 200, body: { ntfy_topic: '' } }])
    return prm.saveSettings({ ntfy_topic: '' }).then(() => {
      expect(calls[0].body).toBe(JSON.stringify({ ntfy_topic: '' }))
    })
  })

  it('reports a rejected topic as a request error, not as prm being down', () => {
    const { prm } = client([{ status: 400, text: 'invalid topic' }])
    return expect(prm.saveSettings({ ntfy_topic: 'no good' })).rejects.toBeInstanceOf(
      PRMRequestError
    )
  })

  it('reports the module being off as unavailable, so the view can hide itself', () => {
    const { prm } = client([{ status: 404 }])
    return expect(prm.settings()).rejects.toBeInstanceOf(PRMUnavailableError)
  })
})

describe('moving a contact state to another address book', () => {
  const from = { book: '/carddav/u-1/work/', contact: 'ada' }
  const to = { book: '/carddav/u-1/home/', contact: 'ada' }

  it('posts both scopes in the body, which is what the endpoint reads', () => {
    // Not a query string: the scope helper writes one scope, and this call has
    // two of them.
    const { prm, calls } = client([{ status: 200, body: { moved: 7 } }])
    return prm.moveContact(from, to).then(() => {
      expect(calls[0].method).toBe('POST')
      expect(calls[0].url).toBe('https://cloud.example.com/index.php/apps/prm/api/v1/contacts/move')
      expect(JSON.parse(calls[0].body!)).toEqual({
        from_book: '/carddav/u-1/work/',
        from_contact: 'ada',
        to_book: '/carddav/u-1/home/',
        to_contact: 'ada'
      })
    })
  })

  it('answers with how many rows moved', () => {
    const { prm } = client([{ status: 200, body: { moved: 7 } }])
    return expect(prm.moveContact(from, to)).resolves.toBe(7)
  })

  it('treats a missing count as nothing moved rather than as undefined', () => {
    // An older backend, or a contact with no state at all, answers without the
    // field. The caller logs the number, so NaN in a log line is worse than 0.
    const { prm } = client([{ status: 200, body: {} }])
    return expect(prm.moveContact(from, to)).resolves.toBe(0)
  })

  it('reports the module being off as unavailable, so the move is not called a failure', () => {
    const { prm } = client([{ status: 404 }])
    return expect(prm.moveContact(from, to)).rejects.toBeInstanceOf(PRMUnavailableError)
  })
})
