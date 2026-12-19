import { describe, it, expect } from 'vitest'
import { contactHref, isSafeCardDAVPath } from './carddav-url'

describe('contactHref', () => {
  const book = 'https://cloud.example/carddav/u1/def-addressbook/'
  it('appends the UID as one .vcf segment', () =>
    expect(contactHref(book, 'abc')).toBe(`${book}abc.vcf`))
  it.each(['../../x', 'a/b', 'x?y=1', 'x#frag'])('keeps %s inside the book', (uid) => {
    const url = new URL(contactHref(book, uid))
    expect(url.href.startsWith(book)).toBe(true)
    expect(url.search).toBe('')
    expect(url.hash).toBe('')
    expect(url.pathname.slice(new URL(book).pathname.length)).not.toContain('/')
  })
})

describe('isSafeCardDAVPath', () => {
  it('accepts a contact path', () =>
    expect(isSafeCardDAVPath('/carddav/u1/book/c1.vcf')).toBe(true))
  it.each([
    '/auth-app/tokens',
    '/carddav/%2e%2e/auth-app/tokens',
    '/carddav/u1/%2E%2E%2Fx',
    '/carddav/u1/a%2fb',
    '/carddav/u1/a%5cb'
  ])('rejects %s', (p) => expect(isSafeCardDAVPath(p)).toBe(false))
})
