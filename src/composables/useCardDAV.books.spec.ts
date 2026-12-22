// Discovery, write targeting and book management, kept apart from
// useCardDAV.spec.ts on purpose: that file runs in jsdom and redefines
// window.location, this one stubs window in the node environment. Sharing one
// harness between the two styles made the stubs fight each other, and a test
// that depends on which beforeEach ran last is worse than two files.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The composable only needs the user id and the bearer token; the real package
// drags the whole web runtime in.
vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'bearer-tok' }),
  useUserStore: () => ({ user: { id: 'u-1', onPremisesSamAccountName: 'alice' } })
}))

const { useCardDAV } = await import('./useCardDAV')
const { useAddressBookStore } = await import('./useAddressBookStore')

const ORIGIN = 'https://cloud.example.com'
const HOME = `${ORIGIN}/carddav/u-1/`
const BOOK_A = `${HOME}a/`
const BOOK_B = `${HOME}b/`

interface RequestRecord {
  method: string
  pathname: string
  body?: string
}

function okResponse(status = 200, body = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(body),
    json: () => Promise.resolve(body ? JSON.parse(body) : {}),
    headers: { get: (): string | null => null }
  } as unknown as Response
}

/** Records every request and answers per (method, pathname), with a sane default. */
function makeFetch(respond?: (method: string, pathname: string) => Response) {
  const calls: RequestRecord[] = []
  const impl = ((url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const pathname = new URL(url, ORIGIN).pathname
    calls.push({ method, pathname, body: init.body as string | undefined })
    if (respond) {
      const r = respond(method, pathname)
      if (r) return Promise.resolve(r)
    }
    if (pathname === '/auth-app/tokens') return Promise.resolve(okResponse(200, '{"token":"tok"}'))
    return Promise.resolve(okResponse())
  }) as unknown as typeof fetch
  return { impl, calls }
}

beforeEach(() => {
  vi.stubGlobal('window', {
    location: { origin: ORIGIN },
    addEventListener: () => {}
  })
  vi.stubGlobal('localStorage', {
    getItem: (): string | null => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {}
  })
  vi.stubGlobal('btoa', (s: string) => Buffer.from(s, 'binary').toString('base64'))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('write targeting', () => {
  it('writes to the remembered default book, not the first one', async () => {
    const store = useAddressBookStore()
    store.setAddressBooks([
      { href: BOOK_A, displayName: 'A' },
      { href: BOOK_B, displayName: 'B' }
    ])
    store.setDefaultBook({ href: BOOK_B, displayName: 'B' })

    const { impl, calls } = makeFetch()
    vi.stubGlobal('fetch', impl)
    const { putContactsBatch } = useCardDAV()

    const results = await putContactsBatch([{ uid: 'c1', vcard: 'VCARD' }])
    expect(results[0].href).toBe(`${BOOK_B}c1.vcf`)
    const puts = calls.filter((c) => c.method === 'PUT')
    expect(puts).toHaveLength(1)
    expect(puts[0].pathname).toBe('/carddav/u-1/b/c1.vcf')
  })

  it('writes to an explicitly chosen book when one is passed', async () => {
    const { impl, calls } = makeFetch()
    vi.stubGlobal('fetch', impl)
    const { putContact } = useCardDAV()

    const href = await putContact('c2', 'VCARD', BOOK_A)
    expect(href).toBe(`${BOOK_A}c2.vcf`)
    expect(calls.filter((c) => c.method === 'PUT')[0].pathname).toBe('/carddav/u-1/a/c2.vcf')
  })
})

describe('address book management', () => {
  it('creates a book with MKCOL carrying the addressbook resourcetype and display name', async () => {
    const { impl, calls } = makeFetch()
    vi.stubGlobal('fetch', impl)
    const { createAddressBook } = useCardDAV()

    const url = await createAddressBook('Family')
    expect(url).toBe(`${HOME}family/`)
    const mkcol = calls.find((c) => c.method === 'MKCOL')!
    expect(mkcol).toBeTruthy()
    expect(mkcol.pathname).toBe('/carddav/u-1/family/')
    expect(mkcol.body).toContain('<D:resourcetype><D:collection/><C:addressbook/></D:resourcetype>')
    expect(mkcol.body).toContain('<D:displayname>Family</D:displayname>')
  })

  it('escapes XML special characters in the display name', async () => {
    const { impl, calls } = makeFetch()
    vi.stubGlobal('fetch', impl)
    const { createAddressBook } = useCardDAV()

    await createAddressBook('A & B <C>')
    const mkcol = calls.find((c) => c.method === 'MKCOL')!
    expect(mkcol.body).toContain('<D:displayname>A &amp; B &lt;C&gt;</D:displayname>')
  })

  it('renames a book with PROPPATCH on its display name', async () => {
    const { impl, calls } = makeFetch()
    vi.stubGlobal('fetch', impl)
    const { renameAddressBook } = useCardDAV()

    await renameAddressBook(BOOK_B, 'Friends')
    const proppatch = calls.find((c) => c.method === 'PROPPATCH')!
    expect(proppatch.pathname).toBe('/carddav/u-1/b/')
    expect(proppatch.body).toContain('<D:displayname>Friends</D:displayname>')
  })

  // -------------------------------------------------------------------------
  // Issue #203. RFC 4918 section 9.2: a PROPPATCH that gets as far as
  // processing the body MUST answer Multi-Status. So the normal shape of a
  // refusal is a 207 - which is `ok` - carrying the real status inside
  // propstat, and `if (!response.ok) throw` read that as a rename that worked.
  // -------------------------------------------------------------------------

  /** A Multi-Status body whose single propstat carries `status`. */
  const multiStatus = (status: string) => `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:href>/carddav/u-1/b/</d:href>
    <d:propstat>
      <d:prop><d:displayname/></d:prop>
      <d:status>HTTP/1.1 ${status}</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`

  const proppatchAnswering = (status: number, body: string) =>
    makeFetch((method) =>
      method === 'PROPPATCH'
        ? // `null` rather than `''` for a 204: the Response constructor
          // rejects a body on a status that cannot carry one.
          (new Response(body || null, { status, statusText: 'Multi-Status' }) as Response)
        : (undefined as unknown as Response)
    )

  it('treats a refusal inside a 207 as the refusal it is', async () => {
    const { impl } = proppatchAnswering(207, multiStatus('403 Forbidden'))
    vi.stubGlobal('fetch', impl)

    await expect(useCardDAV().renameAddressBook(BOOK_B, 'Friends')).rejects.toThrow()
  })

  it('carries the status from the propstat, not the 207 of the envelope', async () => {
    // The message the user reads comes off this status. A 207 would fall
    // through to the generic text and say nothing about permission.
    const { impl } = proppatchAnswering(207, multiStatus('403 Forbidden'))
    vi.stubGlobal('fetch', impl)

    await expect(useCardDAV().renameAddressBook(BOOK_B, 'Friends')).rejects.toMatchObject({
      status: 403
    })
  })

  it('accepts a 207 that really did succeed', async () => {
    // A server following the RFC answers Multi-Status on the happy path too,
    // so treating every 207 as a failure would break every rename.
    const { impl, calls } = proppatchAnswering(207, multiStatus('200 OK'))
    vi.stubGlobal('fetch', impl)

    await expect(useCardDAV().renameAddressBook(BOOK_B, 'Friends')).resolves.toBeUndefined()
    expect(calls.find((c) => c.method === 'PROPPATCH')).toBeTruthy()
  })

  it('accepts a 207 whose body says nothing it can read', async () => {
    // An empty or unparseable Multi-Status is not evidence of a failure, and
    // guessing failure there would break renames against a server whose body
    // this app does not understand.
    const { impl } = proppatchAnswering(207, '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"/>')
    vi.stubGlobal('fetch', impl)

    await expect(useCardDAV().renameAddressBook(BOOK_B, 'Friends')).resolves.toBeUndefined()
  })

  it('still accepts a plain 204, which is what a server may answer instead', async () => {
    const { impl } = proppatchAnswering(204, '')
    vi.stubGlobal('fetch', impl)

    await expect(useCardDAV().renameAddressBook(BOOK_B, 'Friends')).resolves.toBeUndefined()
  })

  it('refuses to delete the addressbook home itself', async () => {
    const { impl, calls } = makeFetch()
    vi.stubGlobal('fetch', impl)
    const { deleteAddressBook } = useCardDAV()

    await expect(deleteAddressBook(HOME)).rejects.toThrow(/outside your own collection/)
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0)
  })

  it('refuses to delete a collection outside the own scope', async () => {
    const { impl, calls } = makeFetch()
    vi.stubGlobal('fetch', impl)
    const { deleteAddressBook } = useCardDAV()

    await expect(deleteAddressBook(`${ORIGIN}/carddav/u-2/other/`)).rejects.toThrow(
      /outside your own collection/
    )
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0)
  })

  it('deletes a book inside the own scope', async () => {
    const { impl, calls } = makeFetch()
    vi.stubGlobal('fetch', impl)
    const { deleteAddressBook } = useCardDAV()

    await deleteAddressBook(BOOK_A)
    const del = calls.find((c) => c.method === 'DELETE')!
    expect(del).toBeTruthy()
    expect(del.pathname).toBe('/carddav/u-1/a/')
  })
})
