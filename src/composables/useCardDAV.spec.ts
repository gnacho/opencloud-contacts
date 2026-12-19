// @vitest-environment jsdom
// The composable builds its base URL from window.location.origin, so it needs
// a document even though nothing here renders.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The composable needs the user id (it is the CardDAV path segment) and the
// bearer token (it buys the app token). Pulling the real package in would drag
// the whole web runtime into a unit test.
vi.mock('@opencloud-eu/web-pkg', () => ({
  useUserStore: () => ({ user: { id: 'u-1', onPremisesSamAccountName: 'frank' } }),
  useAuthStore: () => ({ accessToken: 'bearer-tok' })
}))

vi.mock('./useContactStore', () => ({
  useContactStore: () => ({ setContacts: () => {} })
}))

const { useCardDAV } = await import('./useCardDAV')

const ORIGIN = 'http://localhost:3000'

/** A PROPFIND reply listing the home collection and two named books. */
const BOOKS_XML = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:response>
    <d:href>/carddav/u-1/</d:href>
    <d:propstat><d:prop>
      <d:displayname>frank</d:displayname>
      <d:resourcetype><d:collection/></d:resourcetype>
    </d:prop></d:propstat>
  </d:response>
  <d:response>
    <d:href>/carddav/u-1/def-addressbook/</d:href>
    <d:propstat><d:prop>
      <d:displayname>Family &amp; friends</d:displayname>
      <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
    </d:prop></d:propstat>
  </d:response>
  <d:response>
    <d:href>/carddav/u-1/work/</d:href>
    <d:propstat><d:prop>
      <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
    </d:prop></d:propstat>
  </d:response>
</d:multistatus>`

const EMPTY_REPORT = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:"/>`

/**
 * Routes a reply per method and path, so the test does not depend on the order
 * the composable happens to issue its requests in.
 */
function routeFetch(xmlByPath: Record<string, string> = {}) {
  const calls: string[] = []
  return vi.fn((input: string, init: RequestInit = {}) => {
    const url = input.startsWith('http') ? input : `${ORIGIN}${input}`
    const path = new URL(url).pathname
    const method = init.method ?? 'GET'
    calls.push(`${method} ${path}`)

    const reply = (body: string, json?: unknown) =>
      Promise.resolve({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: () => Promise.resolve(body),
        json: () => Promise.resolve(json ?? {})
      } as Response)

    if (path === '/auth-app/tokens') {
      // Both the POST that buys a token and the GET the purge issues.
      return method === 'GET' ? reply('[]', []) : reply('', { token: 'app-tok' })
    }
    if (method === 'PROPFIND') return reply(xmlByPath[path] ?? BOOKS_XML)
    if (method === 'REPORT') return reply(xmlByPath[path] ?? EMPTY_REPORT)
    return reply('')
  }) as unknown as typeof fetch & { mock: { calls: unknown[] } }
}

describe('useCardDAV discovery', () => {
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

  it('remembers the display name of every book that has one', async () => {
    globalThis.fetch = routeFetch()
    const { loadContacts, bookNames } = useCardDAV()

    await loadContacts()

    // Keyed by collection path, which is what bookFromHref derives from a
    // contact href: the PRM panel and the journal look a book up by that key.
    expect(bookNames.value['/carddav/u-1/def-addressbook/']).toBe('Family & friends')
    // A book with no displayname is labelled from its path segment, and that
    // happens once, in discovery, through the same labelFromPath the views use.
    // The alternative was leaving the entry out and falling back in every
    // consumer, which is the same answer computed in several places.
    expect(bookNames.value['/carddav/u-1/work/']).toBe('work')
  })

  it('queries every address book, not only the first', async () => {
    const fetchMock = routeFetch()
    globalThis.fetch = fetchMock
    const { loadContacts } = useCardDAV()

    await loadContacts()

    const reports = (
      fetchMock as unknown as { mock: { calls: [string, RequestInit][] } }
    ).mock.calls
      .filter(([, init]) => init?.method === 'REPORT')
      .map(([url]) => new URL(url, ORIGIN).pathname)
    expect(reports).toEqual(['/carddav/u-1/def-addressbook/', '/carddav/u-1/work/'])
  })

  it('orders books by href rather than by the order the server listed them', async () => {
    // PROPFIND response order is not contractual: RFC 4918 does not promise
    // one, and a server is free to change it between two requests. Writes now
    // fall back to "the first book" when there is no remembered default, so an
    // unordered list would mean a new contact landing in a different book from
    // one session to the next.
    const reversed = `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:response>
    <d:href>/carddav/u-1/work/</d:href>
    <d:propstat><d:prop>
      <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
    </d:prop></d:propstat>
  </d:response>
  <d:response>
    <d:href>/carddav/u-1/def-addressbook/</d:href>
    <d:propstat><d:prop>
      <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
    </d:prop></d:propstat>
  </d:response>
</d:multistatus>`
    const fetchMock = routeFetch({ '/carddav/u-1/': reversed })
    globalThis.fetch = fetchMock
    const { loadContacts } = useCardDAV()

    await loadContacts()

    const reports = (
      fetchMock as unknown as { mock: { calls: [string, RequestInit][] } }
    ).mock.calls
      .filter(([, init]) => init?.method === 'REPORT')
      .map(([url]) => new URL(url, ORIGIN).pathname)
    expect(reports).toEqual(['/carddav/u-1/def-addressbook/', '/carddav/u-1/work/'])
  })
})
