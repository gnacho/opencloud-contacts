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
