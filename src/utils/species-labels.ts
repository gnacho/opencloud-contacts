/**
 * Human labels and icons for the pet species catalogue served by the prm
 * module.
 *
 * Same contract as the relationship catalogue: the backend sends slugs and the
 * wording lives here, so the list and the picker cannot disagree about what a
 * species is called. A slug this build has no wording for is shown as itself,
 * never as a blank row, because a backend newer than this app must still let
 * the user read and delete the pet they recorded.
 *
 * The catalogue is deliberately short. It is not an attempt to name every
 * animal someone might keep: that is what the free text breed is for, and an
 * axolotl is `other` with its name written in.
 */

import type { Translate } from './relationship-labels'

export function speciesLabel(slug: string, $gettext: Translate): string {
  switch (slug) {
    case 'dog':
      return $gettext('Dog')
    case 'cat':
      return $gettext('Cat')
    case 'bird':
      return $gettext('Bird')
    case 'fish':
      return $gettext('Fish')
    case 'reptile':
      return $gettext('Reptile')
    case 'rabbit':
      return $gettext('Rabbit')
    case 'rodent':
      return $gettext('Rodent')
    case 'horse':
      return $gettext('Horse')
    case 'other':
      return $gettext('Other')
    default:
      // The user's data, from a backend that knows a species this build does
      // not. Shown raw rather than hidden.
      return slug
  }
}

/**
 * An emoji for the species, used as a small visual marker beside the name.
 *
 * Emoji rather than an icon font because this list is the one place the app
 * needs nine distinct animal glyphs, and shipping nine SVGs for a side panel
 * section is a lot of bytes for decoration. An unknown species gets a neutral
 * paw, which reads as "a pet" and not as a missing asset.
 */
export function speciesEmoji(slug: string): string {
  switch (slug) {
    case 'dog':
      return '🐕'
    case 'cat':
      return '🐈'
    case 'bird':
      return '🐦'
    case 'fish':
      return '🐟'
    case 'reptile':
      return '🦎'
    case 'rabbit':
      return '🐇'
    case 'rodent':
      return '🐹'
    case 'horse':
      return '🐴'
    default:
      return '🐾'
  }
}
