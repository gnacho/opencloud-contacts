import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Pairing a phone, against a fake `fetch` and the real encoder.
 *
 * The host stores are mocked because the real package pulls in the whole web
 * runtime, and `useCardDAV` because discovering address books is a PROPFIND
 * this module does not own. Everything else is the real thing: what is worth
 * asserting here is which requests go out, what ends up in the code, and what
 * happens to the credential afterwards.
 */

const user = { id: 'uuid-of-ada', onPremisesSamAccountName: 'ada@example.org' }

vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'bearer-token' }),
  useUserStore: () => ({ user })
}))

const books = vi.fn(() =>
  Promise.resolve([
    { href: 'https://cloud.example/carddav/uuid-of-ada/contacts/', displayName: 'Contacts' },
    { href: 'https://cloud.example/carddav/uuid-of-ada/work', displayName: 'Work' }
  ])
)

vi.mock('./useCardDAV', () => ({
  useCardDAV: () => ({ listAddressBooks: books })
}))

const { useMobileLink } = await import('./useMobileLink')
const { CODE_PREFIX } = await import('../utils/mobile-link')

interface Reply {
  status: number
  body?: unknown
}

interface Call {
  method: string
  url: string
  auth?: string
}

function route(replies: Reply[]) {
  const calls: Call[] = []
  const impl = ((url: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>
    calls.push({ method: init.method ?? 'GET', url, auth: headers.Authorization })
    const reply = replies.shift() ?? { status: 200, body: [] }
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      statusText: '',
      json: () => Promise.resolve(reply.body)
    } as Response)
  }) as unknown as typeof fetch
  vi.stubGlobal('fetch', impl)
  return calls
}

const MINTED = {
  token: 'six word app token goes here',
  label: 'ocrm-mobile',
  created_date: '2026-12-20T00:05:01+01:00',
  expiration_date: '2027-12-20T00:05:01+01:00'
}

/** The listing as the server returns it: ids, not usable tokens. */
const LISTED = [
  {
    token: 'id-of-the-new-one',
    label: 'ocrm-mobile',
    created_date: MINTED.created_date,
    expiration_date: MINTED.expiration_date
  },
  {
    token: 'id-of-the-hourly-carddav-one',
    label: 'contacts-app',
    created_date: '2026-12-20T00:00:00+01:00',
    expiration_date: '2026-12-20T01:00:00+01:00'
  }
]

/** Decoded the way the phone decodes it. */
function payloadOf(code: string): Record<string, unknown> {
  const body = code.slice(CODE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(body + '='.repeat((4 - (body.length % 4)) % 4))
  return JSON.parse(
    new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)))
  ) as Record<string, unknown>
}

beforeEach(() => {
  vi.stubGlobal('window', { location: { origin: 'https://cloud.example' } })
  books.mockClear()
})

describe('creating a connection', () => {
  it('mints a token for the phone and renders it into a code', async () => {
    const calls = route([
      { status: 200, body: MINTED },
      { status: 200, body: LISTED }
    ])
    const link = useMobileLink()

    expect(await link.create()).toBe(true)

    // Labelled and long-lived: a phone's token is not one of the hourly
    // CardDAV ones, and it has to survive leaving the page.
    expect(calls[0].method).toBe('POST')
    expect(calls[0].url).toContain('expiry=8760h')
    expect(calls[0].url).toContain('label=ocrm-mobile')
    expect(calls[0].auth).toBe('Bearer bearer-token')

    const payload = payloadOf(link.code.value as string)
    expect(payload.v).toBe(1)
    expect(payload.server).toBe('https://cloud.example')
    expect(payload.token).toBe(MINTED.token)
    expect(payload.expires).toBe(MINTED.expiration_date)
    expect(link.expiresAt.value).toBe(MINTED.expiration_date)
  })

  // The UUID is what the account is keyed by everywhere else in the host app,
  // and Basic auth answers it with a 401, so a code built with it reaches the
  // phone as a wrong password.
  it('carries the login Basic auth accepts, not the account id', async () => {
    route([
      { status: 200, body: MINTED },
      { status: 200, body: LISTED }
    ])
    const link = useMobileLink()

    await link.create()

    expect(payloadOf(link.code.value as string).user).toBe('ada@example.org')
  })

  // The module keys its state by collection path, so a code carrying the full
  // URL - or one book missing its trailing slash - is a phone whose every
  // relationship lookup misses silently.
  it('carries the book paths the module keys state by', async () => {
    route([
      { status: 200, body: MINTED },
      { status: 200, body: LISTED }
    ])
    const link = useMobileLink()

    await link.create()

    expect(payloadOf(link.code.value as string).books).toEqual([
      '/carddav/uuid-of-ada/contacts/',
      '/carddav/uuid-of-ada/work/'
    ])
    expect(link.bookCount.value).toBe(2)
  })

  // Minting first would leave a live credential on the account for a code that
  // cannot be used.
  it('does not mint anything when the account has no address book', async () => {
    books.mockResolvedValueOnce([])
    const calls = route([])
    const link = useMobileLink()

    expect(await link.create()).toBe(false)

    expect(calls).toEqual([])
    expect(link.code.value).toBeNull()
    expect(link.error.value).toBeInstanceOf(Error)
  })

  it('reports a refused mint instead of showing half a code', async () => {
    route([{ status: 403, body: {} }])
    const link = useMobileLink()

    expect(await link.create()).toBe(false)

    expect(link.code.value).toBeNull()
    expect(link.error.value).toMatchObject({ name: 'CardDAVError', status: 403 })
  })

  // A response without a token is not a code with an empty one: the phone
  // would read it as INCOMPLETE and its user would have nothing to act on.
  it('refuses a mint that answered without a token', async () => {
    route([{ status: 200, body: { label: 'ocrm-mobile' } }])
    const link = useMobileLink()

    expect(await link.create()).toBe(false)
    expect(link.code.value).toBeNull()
  })
})

describe('the phones already connected', () => {
  it('lists the phone tokens and nothing else of the account', async () => {
    route([{ status: 200, body: LISTED }])
    const link = useMobileLink()

    await link.load()

    expect(link.paired.value.map((p) => p.id)).toEqual(['id-of-the-new-one'])
  })

  it('shows a token past its expiry as expired rather than hiding it', async () => {
    route([
      {
        status: 200,
        body: [
          {
            token: 'id-of-an-old-phone',
            label: 'ocrm-mobile',
            created_date: '2024-01-01T00:00:00Z',
            expiration_date: '2025-01-01T00:00:00Z'
          }
        ]
      }
    ])
    const link = useMobileLink()

    await link.load()

    expect(link.paired.value[0].expired).toBe(true)
  })

  it('reports a listing the server refused', async () => {
    route([{ status: 500, body: {} }])
    const link = useMobileLink()

    await link.load()

    expect(link.paired.value).toEqual([])
    expect(link.error.value).toMatchObject({ name: 'CardDAVError', status: 500 })
  })
})

describe('revoking a pairing', () => {
  it('deletes by the id the listing reports and drops it from the list', async () => {
    const calls = route([
      { status: 200, body: LISTED },
      { status: 200, body: {} }
    ])
    const link = useMobileLink()
    await link.load()

    expect(await link.revoke('id-of-the-new-one')).toBe(true)

    expect(calls[1].method).toBe('DELETE')
    expect(calls[1].url).toContain('token=id-of-the-new-one')
    expect(link.paired.value).toEqual([])
  })

  // The creation endpoint answers with the token value, not its id, so without
  // matching it back the one credential on screen would be the only one its
  // owner could not revoke.
  it('clears the code on screen when it is the one being revoked', async () => {
    route([
      { status: 200, body: MINTED },
      { status: 200, body: LISTED },
      { status: 200, body: {} }
    ])
    const link = useMobileLink()
    await link.create()
    expect(link.codeId.value).toBe('id-of-the-new-one')

    await link.revoke('id-of-the-new-one')

    expect(link.code.value).toBeNull()
    expect(link.expiresAt.value).toBeNull()
  })

  it('leaves the code alone when another phone is revoked', async () => {
    route([
      { status: 200, body: MINTED },
      {
        status: 200,
        body: [
          ...LISTED,
          {
            token: 'id-of-another-phone',
            label: 'ocrm-mobile',
            created_date: '2026-01-01T00:00:00Z',
            expiration_date: '2027-01-01T00:00:00Z'
          }
        ]
      },
      { status: 200, body: {} }
    ])
    const link = useMobileLink()
    await link.create()

    await link.revoke('id-of-another-phone')

    expect(link.code.value).not.toBeNull()
    expect(link.paired.value.map((p) => p.id)).toEqual(['id-of-the-new-one'])
  })

  it('reports a refused revocation and keeps the pairing listed', async () => {
    route([
      { status: 200, body: LISTED },
      { status: 404, body: {} }
    ])
    const link = useMobileLink()
    await link.load()

    expect(await link.revoke('id-of-the-new-one')).toBe(false)

    expect(link.paired.value.map((p) => p.id)).toEqual(['id-of-the-new-one'])
    expect(link.error.value).toMatchObject({ name: 'CardDAVError', status: 404 })
  })
})

describe('the credential on screen', () => {
  // Hiding is for the user who has finished scanning. Revoking is the other
  // button, and the difference has to be real: the token stays valid.
  it('is forgotten without touching the token behind it', async () => {
    const calls = route([
      { status: 200, body: MINTED },
      { status: 200, body: LISTED }
    ])
    const link = useMobileLink()
    await link.create()

    link.forget()

    expect(link.code.value).toBeNull()
    expect(link.codeId.value).toBeNull()
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    expect(link.paired.value.map((p) => p.id)).toEqual(['id-of-the-new-one'])
  })

  it('is not built at all for a server the phone would refuse', () => {
    vi.stubGlobal('window', { location: { origin: 'http://localhost:9200' } })

    expect(useMobileLink().secure).toBe(false)
  })
})
