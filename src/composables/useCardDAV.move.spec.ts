// @vitest-environment jsdom
//
// Its own file, like the delete batch next to it: this harness has to route a
// PUT and a DELETE for the same card and fail either one of them, and merging
// it into another spec makes the stubs fight over the same global.
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useContactStore } from './useContactStore'

vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'bearer-token' }),
  useUserStore: () => ({ user: { id: 'user-1' } })
}))

const { useCardDAV } = await import('./useCardDAV')

const store = useContactStore()

beforeEach(() => {
  store.setContacts([])
})

const WORK = 'https://cloud.test/carddav/user-1/work/'
const HOME = 'https://cloud.test/carddav/user-1/home/'

/** The card as the server handed it over, which is what has to be written. */
const RAW = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'UID:ada',
  'FN:Ada Lovelace',
  'X-SOMETHING-WE-DO-NOT-MODEL:keep me',
  'END:VCARD'
].join('\r\n')

interface Call {
  url: string
  method: string
  body?: string
  headers: Record<string, string>
}

/**
 * Answers the token endpoints and routes PUT/DELETE by path, with a status per
 * method so either half of a move can be made to fail on its own.
 */
function stubFetch(status: { put?: Record<string, number>; del?: Record<string, number> } = {}) {
  const calls: Call[] = []
  const respond = (code: number): Response =>
    ({
      ok: code >= 200 && code < 300,
      status: code,
      json: (): Promise<unknown> => Promise.resolve({}),
      text: (): Promise<string> => Promise.resolve(''),
      headers: { get: (): string | null => null }
    }) as unknown as Response

  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const path = url.includes('://') ? new URL(url).pathname : url.split('?')[0]
    calls.push({
      url,
      method,
      body: init.body as string | undefined,
      headers: (init.headers ?? {}) as Record<string, string>
    })

    if (method === 'POST' && path === '/auth-app/tokens') {
      return Promise.resolve(respond(200))
    }
    if (method === 'GET' && path === '/auth-app/tokens') {
      return Promise.resolve(respond(200))
    }
    if (method === 'PUT') return Promise.resolve(respond(status.put?.[path] ?? 201))
    if (method === 'DELETE') return Promise.resolve(respond(status.del?.[path] ?? 204))
    return Promise.resolve(respond(200))
  })
  return calls
}

const ada = (href = `${WORK}ada.vcf`) => ({ href, uid: 'ada', vcard: RAW, etag: '"v1"' })

/** Just the moving parts: the token traffic is not what any of this is about. */
const dav = (calls: Call[]) => calls.filter((c) => c.method === 'PUT' || c.method === 'DELETE')

describe('useCardDAV.moveContactsBatch', () => {
  it('writes the card at the destination and only then removes the original', async () => {
    // The order is the whole design. PUT first means a failure anywhere leaves
    // the card in both books, which a user can see and undo. DELETE first means
    // a failed PUT loses the card, and nothing can undo that: the server has
    // forgotten it and the only copy was in a browser tab.
    const calls = stubFetch()
    const { moveContactsBatch } = useCardDAV()

    const results = await moveContactsBatch([ada()], HOME)

    expect(dav(calls).map((c) => [c.method, new URL(c.url).pathname])).toEqual([
      ['PUT', '/carddav/user-1/home/ada.vcf'],
      ['DELETE', '/carddav/user-1/work/ada.vcf']
    ])
    expect(results).toEqual([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf` }])
  })

  it('sends the card exactly as it came, not rebuilt from the parsed contact', async () => {
    // A move must not be a round trip through the parser and the builder: every
    // property the app does not model would be dropped on the way, silently.
    const calls = stubFetch()
    const { moveContactsBatch } = useCardDAV()

    await moveContactsBatch([ada()], HOME)

    const put = dav(calls).find((c) => c.method === 'PUT')!
    expect(put.body).toBe(RAW)
    expect(put.body).toContain('X-SOMETHING-WE-DO-NOT-MODEL:keep me')
  })

  it('refuses to overwrite a uid that is already at the destination', async () => {
    // What `Overwrite: F` would have asked MOVE for, had MOVE been available.
    const calls = stubFetch()
    const { moveContactsBatch } = useCardDAV()

    await moveContactsBatch([ada()], HOME)

    expect(dav(calls).find((c) => c.method === 'PUT')!.headers['If-None-Match']).toBe('*')
  })

  it('reports a card already at the destination without deleting the original', async () => {
    // 412 is the destination holding that uid. Nothing was written there, so
    // deleting the source would destroy the card the user still has.
    const calls = stubFetch({ put: { '/carddav/user-1/home/ada.vcf': 412 } })
    const { moveContactsBatch } = useCardDAV()

    const results = await moveContactsBatch([ada()], HOME)

    expect(results).toEqual([{ href: `${WORK}ada.vcf`, toHref: `${HOME}ada.vcf`, duplicate: true }])
    expect(dav(calls).map((c) => c.method)).toEqual(['PUT'])
  })

  it('tells a 412 apart from the book it is already in, which is the same word for two states', async () => {
    // #185: both used to answer `exists: true`. One is a no-op and the other is
    // a card sitting in two books, which is the state a retry of a half-done
    // move lands in - and it was being reported as "nothing to do" while the
    // stale original stayed where it was, for good.
    const { moveContactsBatch } = useCardDAV()

    stubFetch()
    const noop = await moveContactsBatch([ada()], WORK)

    stubFetch({ put: { '/carddav/user-1/home/ada.vcf': 412 } })
    const inBoth = await moveContactsBatch([ada()], HOME)

    expect(noop[0].exists).toBe(true)
    expect(noop[0].duplicate).toBeUndefined()
    expect(inBoth[0].duplicate).toBe(true)
    expect(inBoth[0].exists).toBeUndefined()
  })

  it('does not touch the server at all when the destination is the book it is in', async () => {
    const calls = stubFetch()
    const { moveContactsBatch } = useCardDAV()

    const results = await moveContactsBatch([ada()], WORK)

    expect(results[0].exists).toBe(true)
    expect(dav(calls)).toEqual([])
  })

  it('recognises the book it is in even when the file is not named after the uid', async () => {
    // The resource name on the server is whatever wrote the card. Comparing the
    // two hrefs rather than their collections would call this a move to a
    // different place, PUT, get a 412 for the uid, and report a conflict that
    // is really "it is already here".
    const calls = stubFetch()
    const { moveContactsBatch } = useCardDAV()

    const results = await moveContactsBatch([ada(`${WORK}6a5c-1f2e.vcf`)], WORK)

    expect(results[0].exists).toBe(true)
    expect(dav(calls)).toEqual([])
  })

  it('leaves the original alone when the write fails', async () => {
    const calls = stubFetch({ put: { '/carddav/user-1/home/ada.vcf': 500 } })
    const { moveContactsBatch } = useCardDAV()

    const results = await moveContactsBatch([ada()], HOME)

    expect(results[0].error).toBeDefined()
    expect(results[0].copied).toBeUndefined()
    expect(dav(calls).map((c) => c.method)).toEqual(['PUT'])
  })

  it('says the card was copied when it reached the destination but would not leave', async () => {
    // Not an error: "it failed" is wrong in the direction that matters. There
    // are two cards now, not none, and the user needs to know which it is.
    stubFetch({ del: { '/carddav/user-1/work/ada.vcf': 500 } })
    const { moveContactsBatch } = useCardDAV()

    const results = await moveContactsBatch([ada()], HOME)

    expect(results[0].copied).toBe(true)
    expect(results[0].toHref).toBe(`${HOME}ada.vcf`)
    expect(results[0].error).toBeDefined()
  })

  it('marks a stale etag at the source as a conflict, still copied', async () => {
    // 412 on the DELETE is the card having changed on another device since it
    // was loaded. The destination now holds the older version, which is a
    // reload away from being fixed - and a hole in the address book is not.
    stubFetch({ del: { '/carddav/user-1/work/ada.vcf': 412 } })
    const { moveContactsBatch } = useCardDAV()

    const results = await moveContactsBatch([ada()], HOME)

    expect(results[0]).toMatchObject({ copied: true, conflict: true })
    expect(results[0].error).toBeUndefined()
  })

  it('deletes conditionally, so a card edited elsewhere is not thrown away', async () => {
    const calls = stubFetch()
    const { moveContactsBatch } = useCardDAV()

    await moveContactsBatch([ada()], HOME)

    expect(dav(calls).find((c) => c.method === 'DELETE')!.headers['If-Match']).toBe('"v1"')
  })

  it('keeps the uid in one path segment when it holds a slash', async () => {
    // UIDs out of an imported file are arbitrary text. Unencoded, this one
    // writes the card into a collection that does not exist.
    const calls = stubFetch()
    const { moveContactsBatch } = useCardDAV()

    await moveContactsBatch([{ href: `${WORK}x.vcf`, uid: 'a/b', vcard: RAW }], HOME)

    expect(dav(calls).find((c) => c.method === 'PUT')!.url).toBe(`${HOME}a%2Fb.vcf`)
  })

  it('answers in the order it was asked, whatever order the requests finish in', async () => {
    // The caller matches results to contacts by index, and the batch runs ten
    // at a time.
    stubFetch()
    const { moveContactsBatch } = useCardDAV()

    const results = await moveContactsBatch(
      [1, 2, 3].map((n) => ({ href: `${WORK}c${n}.vcf`, uid: `c${n}`, vcard: RAW })),
      HOME
    )

    expect(results.map((r) => r.href)).toEqual([`${WORK}c1.vcf`, `${WORK}c2.vcf`, `${WORK}c3.vcf`])
  })

  it('reports progress once per card', async () => {
    stubFetch()
    const { moveContactsBatch } = useCardDAV()
    const seen: number[] = []

    await moveContactsBatch(
      [1, 2, 3].map((n) => ({ href: `${WORK}c${n}.vcf`, uid: `c${n}`, vcard: RAW })),
      HOME,
      (done, total) => {
        seen.push(done)
        expect(total).toBe(3)
      }
    )

    expect(seen).toEqual([1, 2, 3])
  })

  it('carries on with the rest of the batch after one card fails', async () => {
    stubFetch({ put: { '/carddav/user-1/home/c2.vcf': 500 } })
    const { moveContactsBatch } = useCardDAV()

    const results = await moveContactsBatch(
      [1, 2, 3].map((n) => ({ href: `${WORK}c${n}.vcf`, uid: `c${n}`, vcard: RAW })),
      HOME
    )

    expect(results.map((r) => !!r.error)).toEqual([false, true, false])
  })
})
