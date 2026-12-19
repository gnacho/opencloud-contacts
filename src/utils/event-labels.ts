/**
 * Human labels and icons for the life event catalogue served by the prm
 * module, and for the five moods of a journal entry.
 *
 * Same contract as the relationship and species catalogues: the backend sends
 * slugs and the wording lives here, so the list and the picker cannot disagree
 * about what an event is called. A slug this build has no wording for is shown
 * as itself, never as a blank row, because a backend newer than this app must
 * still let the user read and delete what they recorded.
 */

import type { Translate } from './relationship-labels'

export function eventTypeLabel(slug: string, $gettext: Translate): string {
  switch (slug) {
    case 'new_job':
      return $gettext('New job')
    case 'left_job':
      return $gettext('Left a job')
    case 'promotion':
      return $gettext('Promotion')
    case 'retired':
      return $gettext('Retired')
    case 'moved':
      return $gettext('Moved house')
    case 'bought_home':
      return $gettext('Bought a home')
    case 'married':
      return $gettext('Married')
    case 'engaged':
      return $gettext('Engaged')
    case 'separated':
      return $gettext('Separated')
    case 'child_born':
      return $gettext('A child was born')
    case 'bereavement':
      return $gettext('Bereavement')
    case 'surgery':
      return $gettext('Surgery')
    case 'diagnosis':
      return $gettext('Diagnosis')
    case 'recovered':
      return $gettext('Recovered')
    case 'started_studies':
      return $gettext('Started studying')
    case 'graduated':
      return $gettext('Graduated')
    case 'trip':
      return $gettext('Trip')
    case 'other':
      return $gettext('Something else')
    default:
      // The user's data, from a backend that knows an event type this build
      // does not. Shown raw rather than hidden.
      return slug
  }
}

/** Name of a catalogue group, used as the heading of a picker section. */
export function eventGroupLabel(slug: string, $gettext: Translate): string {
  switch (slug) {
    case 'work':
      return $gettext('Work')
    case 'home':
      return $gettext('Home')
    case 'family':
      return $gettext('Family')
    case 'health':
      return $gettext('Health')
    case 'education':
      return $gettext('Education')
    case 'travel':
      return $gettext('Travel')
    case 'other':
      return $gettext('Other')
    default:
      return slug
  }
}

/**
 * One glyph per event type, so a history can be skimmed down its left edge.
 *
 * Emoji rather than the icon set, for the same reason the species list uses
 * them: these are somebody's life rather than interface furniture, and a row of
 * identical grey glyphs reads as a table of records instead of a history.
 */
export function eventTypeEmoji(slug: string): string {
  switch (slug) {
    case 'new_job':
      return '💼'
    case 'left_job':
      return '📦'
    case 'promotion':
      return '📈'
    case 'retired':
      return '🎣'
    case 'moved':
      return '🚚'
    case 'bought_home':
      return '🏠'
    case 'married':
      return '💍'
    case 'engaged':
      return '💐'
    case 'separated':
      return '💔'
    case 'child_born':
      return '👶'
    case 'bereavement':
      return '🕯️'
    case 'surgery':
      return '🏥'
    case 'diagnosis':
      return '🩺'
    case 'recovered':
      return '🌱'
    case 'started_studies':
      return '📚'
    case 'graduated':
      return '🎓'
    case 'trip':
      return '✈️'
    default:
      return '📌'
  }
}

/**
 * The five moods, in the order they are offered: best to worst, so the row of
 * buttons reads as a scale rather than a menu.
 */
export const MOODS = ['great', 'good', 'ok', 'down', 'awful'] as const

export function moodLabel(slug: string, $gettext: Translate): string {
  switch (slug) {
    case 'great':
      return $gettext('Great')
    case 'good':
      return $gettext('Good')
    case 'ok':
      return $gettext('OK')
    case 'down':
      return $gettext('Down')
    case 'awful':
      return $gettext('Awful')
    default:
      return slug
  }
}

export function moodEmoji(slug: string): string {
  switch (slug) {
    case 'great':
      return '😄'
    case 'good':
      return '🙂'
    case 'ok':
      return '😐'
    case 'down':
      return '😔'
    case 'awful':
      return '😢'
    default:
      return ''
  }
}
