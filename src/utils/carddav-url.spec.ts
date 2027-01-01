import { describe, it, expect } from 'vitest'
import {
  contactHref,
  isSafeCardDAVPath,
  collectionHrefOf,
  isChildCollectionPath
} from './carddav-url'

describe('contactHref', () => {
  const book = 'https://cloud.example/carddav/u1/def-addressbook/'
  it('appends the UID as one .vcf segment', () =>
    expect(contactHref(book, 'abc')).toBe(`${book}abc.vcf`))
  it.each(['../../x', 'a/b', 'a\\b', 'x?y=1', 'x#frag'])('keeps %s inside the book', (uid) => {
    const url = new URL(contactHref(book, uid))
    expect(isSafeCardDAVPath(url.pathname)).toBe(true)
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

describe('collectionHrefOf', () => {
  it('returns the collection path of a contact href', () => {
    expect(collectionHrefOf('https://cloud.example/carddav/u1/work/a.vcf')).toBe(
      'https://cloud.example/carddav/u1/work/'
    )
  })
  it('keeps a trailing slash for a collection href', () => {
    expect(collectionHrefOf('https://cloud.example/carddav/u1/work/')).toBe(
      'https://cloud.example/carddav/u1/work/'
    )
  })
})

describe('isChildCollectionPath', () => {
  const home = '/carddav/u1/'
  it('accepts a book under the home', () =>
    expect(isChildCollectionPath('/carddav/u1/work/', home)).toBe(true))
  it('rejects the home itself', () =>
    expect(isChildCollectionPath('/carddav/u1/', home)).toBe(false))
  it('rejects a collection outside the home', () =>
    expect(isChildCollectionPath('/carddav/u2/work/', home)).toBe(false))
  it('rejects a sibling prefix that only starts with the home text', () =>
    expect(isChildCollectionPath('/carddav/u10/work/', home)).toBe(false))
})
