// Kept apart from avatar.spec.ts because the choice between the segmenter and
// the fallback is made once, when the module is first imported: a test that
// wanted the other branch would need the module loaded again, and two imports
// of one path cannot coexist in a single file.
import { describe, expect, it, vi } from 'vitest'

// Without this the fallback is dead code. Every browser the app supports has
// Intl.Segmenter, so nothing in a normal run ever takes that branch, and a
// branch no test executes is a branch that stops working without anyone
// noticing.
vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined })
const { initialsOf, nameInitials } = await import('./avatar')

describe('initials on a runtime with no grapheme segmenter', () => {
  it('still keeps an emoji whole', () => {
    expect(initialsOf('😀 Luis')).toBe('😀L')
    expect(nameInitials('😀 Luis')).toBe('😀L')
  })

  it('still keeps a separate accent on its letter', () => {
    expect(initialsOf('e\u0301lodie Martin')).toBe('E\u0301M')
  })

  it('still fits two characters in the circle', () => {
    expect(initialsOf('ßeta')).toBe('SS')
    expect(initialsOf('', 'ßarbara', 'Smith')).toBe('SS')
  })

  it('reads an ordinary name the same as the segmenter does', () => {
    expect(initialsOf('Ada Lovelace')).toBe('AL')
    expect(initialsOf('Ada')).toBe('AD')
  })

  // The one place the two disagree, stated rather than hidden. A flag is two
  // regional indicators, and the fallback counts them as two characters: here
  // that fills the circle with the flag and leaves out the P, and in a
  // two-word name it would answer one indicator, which draws as a letter in a
  // box. A worse initial than the whole flag, not a broken one, and the price
  // of not shipping a segmenter of our own.
  it('counts a flag as two characters, which is the known difference', () => {
    expect(initialsOf('🇪🇸paña')).toBe('🇪🇸')
    expect(initialsOf('🇪🇸paña Pérez')).toBe('🇪P')
  })
})
