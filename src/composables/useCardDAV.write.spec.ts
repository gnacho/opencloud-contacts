// @vitest-environment jsdom
//
// The write paths, kept apart from the other useCardDAV specs for the reason
// given at the top of useCardDAV.batch.spec.ts: each harness needs its own
// routing, and merging them makes the stubs fight over the same global.
//
// What is covered here is not the happy path - a reply that carries a fresh,
// strong ETag needs no help - but what the app does when the reply is less
// than ideal, which is where #171 lived.
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

let accountName: string | undefined

vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'bearer-token' }),
  useUserStore: () => ({ user: { id: 'u-1', onPremisesSamAccountName: accountName } })
}))
vi.mock('./useContactStore', () => ({
  useContactStore: () => ({ setContacts: () => {} })
}))

const { useCardDAV, ContactConflictError } = await import('./useCardDAV')

const ORIGIN = 'http://localhost:3000'
const HREF = '/carddav/u-1/b1/a.vcf'

const BOOKS_XML = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:response><d:href>/carddav/u-1/b1/</d:href><d:propstat><d:prop>
    <d:displayname>B1</d:displayname>
    <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
  </d:prop></d:propstat></d:response>
</d:multistatus>`

/** A book listing with two contacts in it, for the delete-everything path. */
const ITEMS_XML = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response><d:href>/carddav/u-1/b1/</d:href></d:response>
  <d:response><d:href>/carddav/u-1/b1/a.vcf</d:href></d:response>
  <d:response><d:href>/carddav/u-1/b1/b.vcf</d:href></d:response>
</d:multistatus>`

/**
 * A PROPFIND reply for one card. The validator is wrapped in whitespace and its
 * quotes are escaped on purpose: both are what a real server sends - XML is
 * indented, and `"` inside an element is commonly written `&quot;` even though
 * it need not be - and an ETag kept with either of those in it matches nothing.
 */
const etagReply = (href: string, etag: string) => `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response><d:href>${href}</d:href><d:propstat>
    <d:prop>
      <d:getetag>
        ${etag.replace(/"/g, '&quot;')}
      </d:getetag>
    </d:prop>
    <d:status>HTTP/1.1 200 OK</d:status>
  </d:propstat></d:response>
</d:multistatus>`

/** The same listing as ITEMS_XML, for however many cards a test needs. */
const itemsXml = (hrefs: string[]) => `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response><d:href>/carddav/u-1/b1/</d:href></d:response>
  ${hrefs.map((h) => `<d:response><d:href>${h}</d:href></d:response>`).join('\n  ')}
</d:multistatus>`

type Seen = { method: string; path: string; headers: Record<string, string> }

/**
 * Routes by method. `putETag` is what the PUT reply carries (null for none),
 * `storedETag` what a PROPFIND on a single card reports.
 */
function harness(
  opts: {
    putETag?: string | null
    storedETag?: string | null
    etagFails?: 'network' | 'status'
    /** Hrefs the book lists, when the default pair of cards is not enough. */
    itemHrefs?: string[]
    /** Status a DELETE on this href answers with, instead of succeeding. */
    refuseDelete?: { href: string; status: number }
    /** Status a PUT on this href answers with, instead of succeeding. */
    refusePut?: { href: string; status: number }
    /** Milliseconds a successful DELETE takes. A refusal always answers at
     *  once, which is what makes the sliding window observable: on a real
     *  network a rejection comes back while the other workers are still busy. */
    deleteDelay?: number
  } = {}
) {
  const seen: Seen[] = []
  const reply = (body: string, json: unknown = {}, extra: Partial<Response> = {}) =>
    Promise.resolve({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: (): string | null => null },
      text: () => Promise.resolve(body),
      json: () => Promise.resolve(json),
      ...extra
    } as unknown as Response)

  const fetchMock = vi.fn((input: string, init: RequestInit = {}) => {
    const url = input.startsWith('http') ? input : `${ORIGIN}${input}`
    const path = new URL(url).pathname
    const method = init.method ?? 'GET'
    seen.push({ method, path, headers: (init.headers ?? {}) as Record<string, string> })

    if (path === '/auth-app/tokens')
      return method === 'GET' ? reply('[]', []) : reply('', { token: 'app-tok' })
    if (method === 'PUT') {
      if (opts.refusePut && path === opts.refusePut.href)
        return reply('', {}, {
          ok: false,
          status: opts.refusePut.status,
          statusText: 'Refused'
        } as Partial<Response>)
      const etag = opts.putETag ?? null
      return reply('', {}, {
        ok: true,
        status: 204,
        headers: { get: (k: string) => (k.toLowerCase() === 'etag' ? etag : null) }
      } as Partial<Response>)
    }
    if (method === 'DELETE') {
      if (opts.refuseDelete && path === opts.refuseDelete.href)
        return reply('', {}, {
          ok: false,
          status: opts.refuseDelete.status,
          statusText: 'Refused'
        } as Partial<Response>)
      if (opts.deleteDelay)
        return new Promise<Response>((res) =>
          setTimeout(
            () =>
              res({
                ok: true,
                status: 204,
                statusText: 'No Content',
                headers: { get: (): string | null => null },
                text: () => Promise.resolve('')
              } as unknown as Response),
            opts.deleteDelay
          )
        )
      return reply('', {}, { ok: true, status: 204 } as Partial<Response>)
    }
    if (method === 'PROPFIND') {
      if (path === '/carddav/u-1/b1/')
        return reply(opts.itemHrefs ? itemsXml(opts.itemHrefs) : ITEMS_XML)
      if (path.endsWith('.vcf')) {
        if (opts.etagFails === 'network') return Promise.reject(new TypeError('Failed to fetch'))
        if (opts.etagFails === 'status')
          return reply('', {}, { ok: false, status: 503 } as Partial<Response>)
        return reply(opts.storedETag ? etagReply(path, opts.storedETag) : BOOKS_XML)
      }
      return reply(BOOKS_XML)
    }
    return reply('')
  })
  return { fetchMock: fetchMock as unknown as typeof fetch, seen }
}

const realFetch = globalThis.fetch
beforeEach(() => {
  Object.defineProperty(window, 'location', {
    value: new URL(ORIGIN) as unknown as Location,
    writable: true
  })
})
afterEach(() => {
  globalThis.fetch = realFetch
})

describe('useCardDAV.updateContact', () => {
  it('answers with the ETag the reply carries', async () => {
    const { fetchMock, seen } = harness({ putETag: '"v2"' })
    globalThis.fetch = fetchMock

    const etag = await useCardDAV().updateContact(HREF, 'BEGIN:VCARD\r\nEND:VCARD', '"v1"')

    expect(etag).toBe('"v2"')
    // The known ETag guards the write, so a change made meanwhile surfaces as a
    // conflict instead of being overwritten.
    expect(seen.find((s) => s.method === 'PUT')!.headers['If-Match']).toBe('"v1"')
    // Nothing to resolve: no extra request on the card.
    expect(seen.filter((s) => s.method === 'PROPFIND' && s.path.endsWith('.vcf'))).toHaveLength(0)
  })

  it('asks the server when the reply carries no ETag', async () => {
    // RFC 6352 §6.3.2.1 only has the server send one when the stored card is
    // exactly what was sent, and tells the client to fetch it otherwise. The
    // app used to answer undefined, which is what the store then kept.
    const { fetchMock, seen } = harness({ putETag: null, storedETag: '"v2"' })
    globalThis.fetch = fetchMock

    const etag = await useCardDAV().updateContact(HREF, 'X', '"v1"')

    expect(etag).toBe('"v2"')
    expect(seen.filter((s) => s.method === 'PROPFIND' && s.path === HREF)).toHaveLength(1)
  })

  it('keeps protecting the next save after a reply with no ETag', async () => {
    // The regression itself: EditContactDialog stores whatever comes back and
    // ContactDetailView does not reload, so an undefined here switched conflict
    // detection off for the rest of the session - measured, the second PUT went
    // out with no If-Match at all.
    const { fetchMock, seen } = harness({ putETag: null, storedETag: '"v2"' })
    globalThis.fetch = fetchMock
    const { updateContact } = useCardDAV()

    const first = await updateContact(HREF, 'X', '"v1"')
    await updateContact(HREF, 'Y', first)

    const puts = seen.filter((s) => s.method === 'PUT')
    expect(puts).toHaveLength(2)
    expect(puts[1].headers['If-Match']).toBe('"v2"')
  })

  it('refuses a weak ETag, which no If-Match can ever match', async () => {
    // RFC 9110 §13.1.1: the origin server MUST compare If-Match with the strong
    // function, and §8.8.3.2 defines that as "both are not weak". Sending a
    // weak validator back is a guaranteed 412, which reads to the user as a
    // conflict they cannot resolve.
    const { fetchMock, seen } = harness({ putETag: 'W/"v2"', storedETag: '"v3"' })
    globalThis.fetch = fetchMock

    const etag = await useCardDAV().updateContact(HREF, 'X', '"v1"')

    expect(etag).toBe('"v3"')
    expect(seen.filter((s) => s.method === 'PROPFIND' && s.path === HREF)).toHaveLength(1)
  })

  it('answers with nothing rather than with a validator it cannot use', async () => {
    // Both the reply and the card report a weak one: there is no precondition
    // to be had. Answering undefined leaves the next save unprotected, which is
    // bad; answering the weak one would make every later save fail with 412,
    // which leaves the user no way to save at all.
    const { fetchMock } = harness({ putETag: 'W/"v2"', storedETag: 'W/"v3"' })
    globalThis.fetch = fetchMock

    expect(await useCardDAV().updateContact(HREF, 'X', '"v1"')).toBeUndefined()
  })

  it('never answers with the ETag the caller came in with', async () => {
    // The card on the server has changed, so the validator read before the
    // write no longer identifies it. Handing it back - which ContactsView did
    // with `?? u.etag` - makes the next save fail with 412 by definition.
    const { fetchMock } = harness({ putETag: null, storedETag: null })
    globalThis.fetch = fetchMock

    expect(await useCardDAV().updateContact(HREF, 'X', '"v1"')).toBeUndefined()
  })

  it('turns a 412 into a conflict the dialog can recognise', async () => {
    // What If-Match is for: the card changed since it was read, so the write is
    // refused instead of overwriting someone else's edit. EditContactDialog
    // keys its whole conflict message off this error type.
    const { fetchMock } = harness()
    globalThis.fetch = fetchMock
    const originalFetch = globalThis.fetch
    globalThis.fetch = ((input: string, init: RequestInit = {}) =>
      (init.method ?? 'GET') === 'PUT'
        ? Promise.resolve({
            ok: false,
            status: 412,
            headers: { get: (): string | null => null },
            text: () => Promise.resolve('')
          } as unknown as Response)
        : (originalFetch as typeof fetch)(input, init)) as typeof fetch

    await expect(useCardDAV().updateContact(HREF, 'X', '"v1"')).rejects.toSatisfy(
      (err: unknown) => err instanceof ContactConflictError
    )
  })

  it.each([
    ['the request fails', 'network'],
    ['the server refuses it', 'status']
  ] as const)('still reports the save as done when %s', async (_name, etagFails) => {
    // The PUT already succeeded. Letting a failure of the follow-up surface
    // would tell the user their edit was lost when it was not, and they would
    // type it again. Unprotected is the same state as before the resolution
    // existed; losing the edit is worse.
    const { fetchMock } = harness({ putETag: null, etagFails })
    globalThis.fetch = fetchMock

    await expect(useCardDAV().updateContact(HREF, 'X', '"v1"')).resolves.toBeUndefined()
  })
})

describe('useCardDAV.updateContactsBatch', () => {
  it('resolves a missing ETag for every item', async () => {
    const { fetchMock } = harness({ putETag: null, storedETag: '"fresh"' })
    globalThis.fetch = fetchMock

    const results = await useCardDAV().updateContactsBatch([
      { href: '/carddav/u-1/b1/a.vcf', vcard: 'A', etag: '"1"' },
      { href: '/carddav/u-1/b1/b.vcf', vcard: 'B', etag: '"2"' }
    ])

    expect(results.map((r) => r.etag)).toEqual(['"fresh"', '"fresh"'])
  })
})

describe('useCardDAV.putContactsBatch', () => {
  it('reports a 412 as already there, not as an error', async () => {
    // The PUT carries `If-None-Match: *`, so a 412 means the server already
    // holds that uid. Reported as an error it reaches the user as "it was
    // changed on the server or on another device. Reload and try again",
    // which is the If-Match meaning, is not true here, and sends them round a
    // loop that answers 412 again (#200).
    const { fetchMock, seen } = harness({
      refusePut: { href: '/carddav/u-1/b1/b.vcf', status: 412 }
    })
    globalThis.fetch = fetchMock

    const progress: number[] = []
    const results = await useCardDAV().putContactsBatch(
      [
        { uid: 'a', vcard: 'A' },
        { uid: 'b', vcard: 'B' }
      ],
      (done) => progress.push(done),
      '/carddav/u-1/b1/'
    )

    expect(seen.filter((s) => s.method === 'PUT')).toHaveLength(2)
    // A card already there answered like any other request, so it counts
    // towards the progress: otherwise re-importing 500 cards stops the bar at
    // however many were new and looks stuck halfway.
    expect(progress).toEqual([1, 2])
    expect(results.find((r) => r.uid === 'b')).toMatchObject({ exists: true })
    expect(results.find((r) => r.uid === 'b')!.error).toBeUndefined()
    expect(results.find((r) => r.uid === 'a')!.exists).toBeUndefined()
  })

  it('still reports any other refusal as an error', async () => {
    const { fetchMock } = harness({ refusePut: { href: '/carddav/u-1/b1/b.vcf', status: 507 } })
    globalThis.fetch = fetchMock

    const results = await useCardDAV().putContactsBatch(
      [{ uid: 'b', vcard: 'B' }],
      undefined,
      '/carddav/u-1/b1/'
    )

    expect(results[0].error).toBeTruthy()
    expect(results[0].exists).toBeUndefined()
  })
})

describe('useCardDAV.deleteAllContacts', () => {
  it('reports how many it deleted when nobody is watching the progress', async () => {
    // `onProgress?.(++done, total)` short-circuits with no callback, and an
    // optional call does not evaluate its arguments - so the counter never
    // moved and the function reported 0 after deleting everything.
    const { fetchMock, seen } = harness()
    globalThis.fetch = fetchMock

    const { deleted } = await useCardDAV().deleteAllContacts()

    expect(seen.filter((s) => s.method === 'DELETE').map((s) => s.path)).toEqual([
      '/carddav/u-1/b1/a.vcf',
      '/carddav/u-1/b1/b.vcf'
    ])
    expect(deleted).toBe(2)
  })

  it('reports the same count whether or not a callback is passed', async () => {
    const { fetchMock } = harness()
    globalThis.fetch = fetchMock
    const seenProgress: number[] = []

    const { deleted } = await useCardDAV().deleteAllContacts((done) => seenProgress.push(done))

    expect(deleted).toBe(2)
    expect(seenProgress).toEqual([0, 1, 2])
  })
})

it('deletes the rest when the server refuses one contact', async () => {
  // #180. A read-only shared book, a lock, a 5xx or a dropped connection all
  // land here; 404 is already swallowed, so this is not about cards that were
  // gone anyway. Aborting the run on the first refusal left the user with an
  // error, a list that still held everybody, and a server that held almost
  // nobody.
  const hrefs = Array.from({ length: 5 }, (_, i) => `/carddav/u-1/b1/c${i}.vcf`)
  const { fetchMock, seen } = harness({
    itemHrefs: hrefs,
    refuseDelete: { href: '/carddav/u-1/b1/c1.vcf', status: 403 }
  })
  globalThis.fetch = fetchMock

  const { deleted, failed } = await useCardDAV().deleteAllContacts()

  // Every card was attempted, the refused one included.
  expect(
    seen
      .filter((s) => s.method === 'DELETE')
      .map((s) => s.path)
      .sort()
  ).toEqual(hrefs)
  expect(deleted).toBe(4)
  // The absolute URL that was asked for, not the path the listing carried:
  // this is what was sent, so it is what identifies the card that refused.
  expect(failed.map((f) => f.href)).toEqual([`${ORIGIN}/carddav/u-1/b1/c1.vcf`])
})

it('reports the count it reached rather than throwing it away', async () => {
  // The number was always known - the progress callback saw it - and was lost
  // with the exception, so the caller could not tell 0 deleted from 24.
  const hrefs = Array.from({ length: 5 }, (_, i) => `/carddav/u-1/b1/c${i}.vcf`)
  const { fetchMock } = harness({
    itemHrefs: hrefs,
    refuseDelete: { href: '/carddav/u-1/b1/c4.vcf', status: 423 }
  })
  globalThis.fetch = fetchMock
  const progress: number[] = []

  const result = await useCardDAV().deleteAllContacts((done) => progress.push(done))

  // Progress counts attempts, so it reaches the total; the result says how
  // many of those attempts the server actually took.
  expect(progress[progress.length - 1]).toBe(5)
  expect(result.deleted).toBe(4)
  expect(result.failed).toHaveLength(1)
})

it('has stopped deleting by the time it returns', async () => {
  // `Promise.all` rejects on the first worker that throws, but the other
  // nineteen are already running and keep draining the queue: five more
  // contacts were deleted after the caller had its error and the progress
  // counter had stopped moving. Measured with the refusal answering at once
  // and the real deletes taking 25 ms, which is what a network looks like.
  const hrefs = Array.from({ length: 25 }, (_, i) => `/carddav/u-1/b1/c${i}.vcf`)
  const { fetchMock, seen } = harness({
    itemHrefs: hrefs,
    refuseDelete: { href: '/carddav/u-1/b1/c3.vcf', status: 403 },
    deleteDelay: 25
  })
  globalThis.fetch = fetchMock

  await useCardDAV().deleteAllContacts()
  const atReturn = seen.filter((s) => s.method === 'DELETE').length
  await new Promise((r) => setTimeout(r, 300))

  expect(seen.filter((s) => s.method === 'DELETE').length).toBe(atReturn)
})

it('deletes a card whose name has an ampersand', async () => {
  const { fetchMock, seen } = harness({ itemHrefs: ['/carddav/u-1/b1/a&amp;b.vcf'] })
  globalThis.fetch = fetchMock
  await useCardDAV().deleteAllContacts()
  expect(seen.filter((s) => s.method === 'DELETE').map((s) => s.path)).toEqual([
    '/carddav/u-1/b1/a&b.vcf'
  ])
})

it('signs in a user whose name has characters outside Latin-1', async () => {
  accountName = 'Łukasz'
  onTestFinished(() => {
    accountName = undefined
  })
  const { fetchMock, seen } = harness()
  globalThis.fetch = fetchMock
  await useCardDAV().deleteAllContacts()
  const sent = seen.find((s) => s.method === 'DELETE')!.headers.Authorization
  const bytes = Uint8Array.from(atob(sent.replace('Basic ', '')), (c) => c.charCodeAt(0))
  expect(new TextDecoder().decode(bytes)).toBe('Łukasz:app-tok')
})
