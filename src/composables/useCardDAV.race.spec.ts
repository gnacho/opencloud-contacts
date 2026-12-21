// @vitest-environment jsdom
//
// Its own file, like the batch and the move next to it: these tests have to
// hold one load's REPORT open while a second load runs to completion, so the
// stub has to hand out a promise it does not resolve, which would fight with
// the straightforward routing the other specs want.
//
// What is checked here is three lines a mutation sweep found nothing holding
// down: the two halves of the stale-load guard in `loadContacts`, the
// `loading` flag's own version of it, and the token eviction on the move's
// PUT. Replacing any of them with a no-op left all 1098 tests passing.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'bearer-token' }),
  useUserStore: () => ({ user: { id: 'user-1' } })
}))

vi.mock('./useContactStore', () => ({
  useContactStore: () => ({ setContacts: () => {} })
}))

const { useCardDAV } = await import('./useCardDAV')

const BOOKS = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:response>
    <d:href>/carddav/user-1/work/</d:href>
    <d:propstat><d:prop>
      <d:displayname>Work</d:displayname>
      <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
    </d:prop></d:propstat>
  </d:response>
</d:multistatus>`

/** A REPORT reply carrying one card, named so the two loads are telling apart. */
function report(name: string): string {
  const vcard = ['BEGIN:VCARD', 'VERSION:3.0', `UID:${name}`, `FN:${name}`, 'END:VCARD'].join(
    '\r\n'
  )
  return `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:response>
    <d:href>/carddav/user-1/work/${name}.vcf</d:href>
    <d:propstat><d:prop>
      <d:getetag>"etag-${name}"</d:getetag>
      <card:address-data>${vcard}</card:address-data>
    </d:prop></d:propstat>
  </d:response>
</d:multistatus>`
}

interface Deferred {
  resolve: (body: string) => void
  reject: (err: unknown) => void
}

/**
 * Routes the token endpoints and the PROPFIND straight away, and hands every
 * REPORT a promise the test resolves by hand, in whatever order it likes.
 * That order is the whole point: the bug this guards against is the first
 * load's answer arriving after the second load has already stored its own.
 */
function stubFetch() {
  const reports: Deferred[] = []
  const calls: string[] = []

  const ok = (body: string): Response =>
    ({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: () => Promise.resolve(body),
      json: () => Promise.resolve({ token: 'app-token' }),
      headers: { get: (): string | null => null }
    }) as unknown as Response

  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const path = url.includes('://') ? new URL(url).pathname : url.split('?')[0]
    calls.push(`${method} ${path}`)

    if (path === '/auth-app/tokens') {
      return Promise.resolve(method === 'GET' ? ok('[]') : ok(''))
    }
    if (method === 'PROPFIND') return Promise.resolve(ok(BOOKS))
    if (method === 'REPORT') {
      return new Promise<Response>((resolve, reject) => {
        reports.push({ resolve: (body) => resolve(ok(body)), reject })
      })
    }
    return Promise.resolve(ok(''))
  })

  return { reports, calls }
}

/** Lets queued microtasks and timers run until `done` holds, or give up. */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 50; i++) {
    if (done()) return
    await new Promise((r) => setTimeout(r, 0))
  }
  throw new Error('condition never held')
}

describe('a load that was superseded while it was in flight', () => {
  beforeEach(() => {
    stubFetch()
    // The app token is cached in module scope, so one test's token would
    // otherwise serve the next and the POST counting below would be off.
    useCardDAV().discardAppTokens()
    vi.restoreAllMocks()
  })

  it('does not overwrite the contacts a newer load already stored', async () => {
    const { reports } = stubFetch()
    const dav = useCardDAV()

    const first = dav.loadContacts()
    await until(() => reports.length === 1)

    const second = dav.loadContacts()
    await until(() => reports.length === 2)

    // The newer load answers first and stores what it found.
    reports[1].resolve(report('new'))
    await second
    expect(dav.contacts.value.map((c) => c.displayName)).toEqual(['new'])

    // The older one answers afterwards, with what the book held before.
    reports[0].resolve(report('old'))
    await first

    expect(dav.contacts.value.map((c) => c.displayName)).toEqual(['new'])
  })

  it('does not paint its failure over a load that went fine', async () => {
    const { reports } = stubFetch()
    const dav = useCardDAV()

    const first = dav.loadContacts()
    await until(() => reports.length === 1)

    const second = dav.loadContacts()
    await until(() => reports.length === 2)

    reports[1].resolve(report('new'))
    await second
    expect(dav.error.value).toBeNull()

    // A network error rather than a 401: an auth failure is retried instead of
    // being reported, which would pass this test for the wrong reason.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    reports[0].reject(new TypeError('Failed to fetch'))
    await first

    expect(dav.error.value).toBeNull()
    expect(dav.contacts.value.map((c) => c.displayName)).toEqual(['new'])
  })

  it('does not clear the spinner the newer load is still using', async () => {
    const { reports } = stubFetch()
    const dav = useCardDAV()

    const first = dav.loadContacts()
    await until(() => reports.length === 1)

    const second = dav.loadContacts()
    await until(() => reports.length === 2)

    // The older load finishes while the newer one is still fetching. Its
    // `finally` runs here, and the spinner it would turn off belongs to a load
    // that has not answered yet.
    reports[0].resolve(report('old'))
    await first
    expect(dav.loading.value).toBe(true)

    reports[1].resolve(report('new'))
    await second
    expect(dav.loading.value).toBe(false)
  })
})

describe('a 401 on the PUT half of a move', () => {
  beforeEach(() => {
    stubFetch()
    useCardDAV().discardAppTokens()
  })

  it('throws the cached app token away, so the next attempt mints a new one', async () => {
    const calls: string[] = []
    const respond = (code: number): Response =>
      ({
        ok: code >= 200 && code < 300,
        status: code,
        statusText: String(code),
        text: () => Promise.resolve(''),
        json: () => Promise.resolve({ token: 'app-token' }),
        headers: { get: (): string | null => null }
      }) as unknown as Response

    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}): Promise<Response> => {
      const method = init.method ?? 'GET'
      const path = url.includes('://') ? new URL(url).pathname : url.split('?')[0]
      calls.push(`${method} ${path}`)
      if (path === '/auth-app/tokens') return Promise.resolve(respond(200))
      // The token the server no longer honours: every write is refused.
      if (method === 'PUT') return Promise.resolve(respond(401))
      return Promise.resolve(respond(204))
    })

    const dav = useCardDAV()
    const item = {
      href: 'https://cloud.test/carddav/user-1/work/ada.vcf',
      uid: 'ada',
      vcard: 'BEGIN:VCARD\r\nVERSION:3.0\r\nUID:ada\r\nEND:VCARD'
    }
    const target = 'https://cloud.test/carddav/user-1/home/'

    const firstTry = await dav.moveContactsBatch([item], target)
    expect(firstTry[0].error).toBeDefined()
    expect(firstTry[0].copied).toBeUndefined()

    const minted = () => calls.filter((c) => c === 'POST /auth-app/tokens').length
    const afterFirst = minted()
    expect(afterFirst).toBe(1)

    // Without the eviction the second attempt reuses the refused token and is
    // refused again for the same reason, with nothing on the client ever
    // noticing - which is a session that stays broken until a page reload.
    await dav.moveContactsBatch([item], target)
    expect(minted()).toBe(afterFirst + 1)
  })
})
