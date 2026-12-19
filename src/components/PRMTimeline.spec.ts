// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import PRMTimeline from './PRMTimeline.vue'
import { mountWithGettext, textsOf } from '../test-utils/mount'
import type { TimelineEntry } from '../types/prm'

const entry = (over: Partial<TimelineEntry> = {}): TimelineEntry => ({
  kind: 'note',
  id: 1,
  at: 1_700_000_000,
  title: 'Something happened',
  ...over
})

/** Every kind the prm module can put on a contact's timeline today. */
const kinds = ['note', 'activity', 'task', 'date', 'reminder', 'life_event', 'journal']

describe('PRMTimeline', () => {
  it('labels every kind the module sends, slug never shown raw', () => {
    const wrapper = mountWithGettext(PRMTimeline, {
      entries: kinds.map((kind, i) => entry({ kind, id: i + 1 })),
      hasMore: false
    })

    const labels = textsOf(wrapper, '.prm-event-kind')
    expect(labels).toHaveLength(kinds.length)
    // The slug itself appearing is the bug this covers: the fallback returns
    // the kind verbatim, so a kind the backend added and this component never
    // learned shows up as `life_event`, in English, untranslated, next to
    // `Note` and `Interaction`.
    for (const [i, kind] of kinds.entries()) {
      expect(labels[i], `kind ${kind} is unlabelled`).not.toBe(kind)
    }
    expect(labels[5]).toBe('Life event')
    expect(labels[6]).toBe('Journal')
  })

  it('translates the narrative kinds', () => {
    const wrapper = mountWithGettext(
      PRMTimeline,
      {
        entries: [entry({ kind: 'life_event' }), entry({ kind: 'journal', id: 2 })],
        hasMore: false
      },
      { language: 'es' }
    )

    expect(textsOf(wrapper, '.prm-event-kind')).toEqual(['Hito vital', 'Diario'])
  })

  it('still degrades instead of rendering a blank row for an unknown kind', () => {
    // Deliberate: a backend newer than this build must stay readable, so the
    // fallback stays. What was missing is the two kinds that already exist.
    const wrapper = mountWithGettext(PRMTimeline, {
      entries: [entry({ kind: 'something_new' })],
      hasMore: false
    })

    expect(textsOf(wrapper, '.prm-event-kind')).toEqual(['something_new'])
  })
})
