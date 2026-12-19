import { describe, it, expect } from 'vitest'
import { bookLabel } from './book-label'

describe('bookLabel', () => {
  it('prefers the display name over the path segment', () => {
    // The point of the whole function: a renamed book was labelled with its
    // old name, because the path a rename does not touch was the only source.
    expect(
      bookLabel('/carddav/u-1/def-addressbook/', {
        '/carddav/u-1/def-addressbook/': 'Family & friends'
      })
    ).toBe('Family & friends')
  })

  it('falls back to the last path segment when no name is known', () => {
    expect(bookLabel('/carddav/u-1/work/', {})).toBe('work')
  })

  it('decodes a percent-encoded segment', () => {
    expect(bookLabel('/carddav/u-1/Trabajo%20y%20m%C3%A1s/', {})).toBe('Trabajo y más')
  })

  it('shows a malformed segment as it came instead of throwing', () => {
    // decodeURIComponent throws on a stray percent, and a render is not the
    // place to find that out.
    expect(bookLabel('/carddav/u-1/100%/', {})).toBe('100%')
  })

  it('does not take the name of a different book', () => {
    expect(
      bookLabel('/carddav/u-1/work/', { '/carddav/u-1/private/': 'Private' })
    ).toBe('work')
  })

  it('ignores an empty display name', () => {
    // An empty displayname element means no name, not a book called "".
    expect(bookLabel('/carddav/u-1/work/', { '/carddav/u-1/work/': '' })).toBe('work')
  })
})
