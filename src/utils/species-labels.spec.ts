import { describe, expect, it } from 'vitest'

import translations from '../../l10n/translations.json'
import { speciesEmoji, speciesLabel } from './species-labels'

const id = (msgid: string): string => msgid

/**
 * Every slug the backend catalogue can send, kept here rather than fetched for
 * the same reason as the relationship types: this is the list the app claims
 * it can name, and a species added to the backend has to be added here
 * deliberately, with its Spanish wording, instead of quietly rendering as a
 * raw English slug in production.
 *
 * Source: internal/prm/store/species.go in gnacho/ocapps.
 */
const CATALOGUE = ['dog', 'cat', 'bird', 'fish', 'reptile', 'rabbit', 'rodent', 'horse', 'other']

describe('speciesLabel', () => {
  it('labels every slug the backend catalogue serves', () => {
    // A slug served but not labelled here would reach the user as a raw word
    // in an otherwise translated UI.
    const served = CATALOGUE
    for (const slug of served) {
      const label = speciesLabel(slug, id)
      expect(label).not.toBe(slug)
      expect(label).not.toBe('')
    }
  })

  it('shows an unknown slug as itself rather than hiding it', () => {
    // A newer backend may serve a species this build has no wording for. The
    // pet is still the user's, and has to stay readable and deletable.
    expect(speciesLabel('axolotl', id)).toBe('axolotl')
    expect(speciesLabel('', id)).toBe('')
  })

  it('has a Spanish translation for every species it can show', () => {
    const es = (translations as Record<string, Record<string, string | string[]>>).es
    const missing = CATALOGUE.map((slug) => speciesLabel(slug, id)).filter((label) => !es[label])
    expect(missing, 'English labels with no Spanish translation').toEqual([])
  })
})

describe('speciesEmoji', () => {
  it('gives each known species its own glyph', () => {
    const known = ['dog', 'cat', 'bird', 'fish', 'reptile', 'rabbit', 'rodent', 'horse']
    const glyphs = known.map(speciesEmoji)
    expect(new Set(glyphs).size).toBe(known.length)
  })

  it('falls back to a paw, which reads as a pet and not as a missing asset', () => {
    expect(speciesEmoji('other')).toBe('🐾')
    expect(speciesEmoji('axolotl')).toBe('🐾')
  })
})
