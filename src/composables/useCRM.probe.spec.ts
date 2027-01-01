// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { resetCRMForTests, useCRM } from './useCRM'

beforeEach(resetCRMForTests)
afterEach(() => vi.unstubAllGlobals())

const probe = () => useCRM().probe('/carddav/u-1/contacts/', () => 'tok')

it('does not take a failed connection for a missing module', async () => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
  await probe()
  expect(useCRM().available.value).toBeNull()
})

it('takes a 404 for a missing module', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })))
  await probe()
  expect(useCRM().available.value).toBe(false)
})
