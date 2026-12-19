// @vitest-environment jsdom
//
// Kept apart from useCardDAV.spec.ts and useCardDAV.books.spec.ts on purpose.
// Each of the three needs its own fetch harness - discovery answers PROPFIND
// and REPORT, this one routes DELETE by href and has to fail individual items
// - and merging them makes the stubs fight over the same global.
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useContactStore } from './useContactStore'
import type { CardDAVError } from '../utils/carddav-error'

// The composable only needs the user id and the access token; the real package
// drags the whole web runtime in.
vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'bearer-token' }),
  useUserStore: () => ({ user: { id: 'user-1' } })
}))

const { useCardDAV } = await import('./useCardDAV')

const store = useContactStore()

beforeEach(() => {
  store.setContacts([])
})

/** Answers the token endpoints and routes DELETE requests by href path. */
function stubFetch(deleteStatus: Record<string, number> = {}) {
  const calls: Array<{ url: string; method: string }> = []
  const respond = (status: number, body: unknown): Response =>
    ({
      ok: status >= 200 && status < 300,
      status,
      json: (): Promise<unknown> => Promise.resolve(body),
      text: (): Promise<string> => Promise.resolve(''),
      headers: { get: (): string | null => null }
    }) as unknown as Response

  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ url, method })
    const path = url.includes('://') ? new URL(url).pathname : url.split('?')[0]

    if (method === 'POST' && path === '/auth-app/tokens') {
      return Promise.resolve(respond(200, { token: 'app-token-1' }))
    }
    if (method === 'GET' && path === '/auth-app/tokens') {
      return Promise.resolve(respond(200, []))
    }
    if (method === 'DELETE') {
      return Promise.resolve(respond(deleteStatus[path] ?? 200, {}))
    }
    return Promise.resolve(respond(200, {}))
  })
  return calls
}

describe('useCardDAV.deleteContactsBatch', () => {
  it('deletes each contact and reports the successes', async () => {
    const calls = stubFetch()
    const { deleteContactsBatch } = useCardDAV()

    const results = await deleteContactsBatch([
      { href: '/carddav/u-1/contacts/a.vcf' },
      { href: '/carddav/u-1/contacts/b.vcf' }
    ])

    expect(results).toEqual([
      { href: '/carddav/u-1/contacts/a.vcf' },
      { href: '/carddav/u-1/contacts/b.vcf' }
    ])
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(2)
  })

  it('reports a failing item and still deletes the rest', async () => {
    stubFetch({ '/carddav/u-1/contacts/b.vcf': 500 })
    const { deleteContactsBatch } = useCardDAV()

    const results = await deleteContactsBatch([
      { href: '/carddav/u-1/contacts/a.vcf' },
      { href: '/carddav/u-1/contacts/b.vcf' },
      { href: '/carddav/u-1/contacts/c.vcf' }
    ])

    expect(results[0]).toEqual({ href: '/carddav/u-1/contacts/a.vcf' })
    expect((results[1].error as CardDAVError).status).toBe(500)
    expect(results[2]).toEqual({ href: '/carddav/u-1/contacts/c.vcf' })
  })

  it('marks a 412 as a conflict rather than a generic error', async () => {
    stubFetch({ '/carddav/u-1/contacts/a.vcf': 412 })
    const { deleteContactsBatch } = useCardDAV()

    const results = await deleteContactsBatch([{ href: '/carddav/u-1/contacts/a.vcf' }])

    expect(results[0].conflict).toBe(true)
    expect(results[0].error).toBeUndefined()
  })
})
