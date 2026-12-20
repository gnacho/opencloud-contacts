import { describe, expect, it } from 'vitest'
import { pushRecent } from './useRecentContacts'

describe('pushRecent', () => {
  it('moves the opened contact to the front without duplicating it', () => {
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c'])
  })

  it('keeps the list short', () => {
    expect(pushRecent(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b'])
  })

  it('ignores an empty uid', () => {
    expect(pushRecent(['a'], '')).toEqual(['a'])
  })
})
