import { describe, it, expect } from 'vitest'
import {
  relationshipLabel,
  relationshipGroupLabel,
  groupOrder,
  RELATIONSHIP_GROUPS
} from './relationship-labels'
import translations from '../../l10n/translations.json'

/** Identity translate, so the tests assert the English source strings. */
const en = (msgid: string) => msgid

/**
 * Every slug the backend catalogue can send. Kept here on purpose rather than
 * fetched: this is the list the app claims to be able to name, and a slug
 * added to the backend has to be added here deliberately, with its Spanish
 * wording, instead of silently rendering as a raw slug in production.
 *
 * Source: internal/prm/store/reltypes.go in gnacho/ocapps.
 */
const CATALOGUE = [
  'parent',
  'child',
  'sibling',
  'grandparent',
  'grandchild',
  'uncle_aunt',
  'nephew_niece',
  'cousin',
  'godparent',
  'godchild',
  'spouse',
  'partner',
  'ex_spouse',
  'friend',
  'best_friend',
  'boss',
  'subordinate',
  'colleague',
  'mentor',
  'mentee',
  'neighbour',
  'teacher',
  'student'
]

describe('relationshipLabel', () => {
  it('names every type of the backend catalogue', () => {
    for (const slug of CATALOGUE) {
      const label = relationshipLabel(slug, en)
      expect(label, `slug ${slug} has no label`).not.toBe(slug)
      expect(label.trim()).not.toBe('')
    }
  })

  // A backend newer than this app will send slugs it has never heard of. The
  // row still has to be readable and deletable, so the slug itself is shown
  // instead of an empty cell that looks like a rendering bug.
  it('falls back to the slug for a type it does not know', () => {
    expect(relationshipLabel('archnemesis', en)).toBe('archnemesis')
    expect(relationshipLabel('', en)).toBe('')
  })

  it('has a Spanish translation for every label it can show', () => {
    const es = (translations as Record<string, Record<string, string | string[]>>).es
    const missing = CATALOGUE.map((slug) => relationshipLabel(slug, en)).filter(
      (label) => !es[label]
    )
    expect(missing, 'English labels with no Spanish translation').toEqual([])
  })

  it('has a Spanish translation for every group label', () => {
    const es = (translations as Record<string, Record<string, string | string[]>>).es
    const missing = RELATIONSHIP_GROUPS.map((group) => relationshipGroupLabel(group, en)).filter(
      (label) => !es[label]
    )
    expect(missing).toEqual([])
  })
})

describe('group ordering', () => {
  it('reads closest circle first', () => {
    const sorted = [...RELATIONSHIP_GROUPS].sort((a, b) => groupOrder(a) - groupOrder(b))
    expect(sorted).toEqual(['family', 'romantic', 'friendship', 'work', 'other'])
  })

  // An unknown group is still the user's data: it sorts last rather than
  // being dropped from the panel.
  it('sorts an unknown group last instead of hiding it', () => {
    expect(groupOrder('something-new')).toBeGreaterThan(groupOrder('other'))
  })

  it('names the groups and falls back to Other', () => {
    expect(relationshipGroupLabel('family', en)).toBe('Family')
    expect(relationshipGroupLabel('something-new', en)).toBe('Other')
  })
})
