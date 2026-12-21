/**
 * The coloured circle a contact gets when it has no photo.
 *
 * There were three copies of this: `ContactsView`, `ContactDetailView` and
 * `AvatarUpload`, the first two verbatim and the third not. They disagreed
 * about how to read a name, and the odd one out was the correct one, so the
 * list and the detail page showed `AD` for `Ada Lovelace` whenever the card
 * had no structured `N` property - which is every card exported by something
 * that only writes `FN`, and `N` is optional in vCard 4.0.
 *
 * They also disagreed about an empty name, which is why the upload preview and
 * the card it was about to become could be two different colours.
 */

import type { Contact } from '../types/contact'

/**
 * Ten colours chosen to stay readable with white text. The index is a hash of
 * the name, so a contact keeps its colour across sessions and devices without
 * anything being stored.
 */
export const AVATAR_PALETTE = [
  '#0063BE',
  '#006F67',
  '#9B4D00',
  '#7B2D8B',
  '#C31F39',
  '#00647A',
  '#4A6741',
  '#7A4700',
  '#2B5EA7',
  '#8A3B6B'
] as const

/** Same colour for the same string, every time. */
export function stringToColor(str: string): string {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash)
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length]
}

/**
 * The colour a name gets, by its own name rather than by a parsed contact.
 * The CRM pages draw avatars for people they only know as a display name.
 */
export function avatarColor(name: string): string {
  return stringToColor(name)
}

/**
 * Graphemes, so "the first character" means what a reader means by it.
 *
 * Built once and reused: it is only consulted for the first character of a
 * word, but that happens for every row of a list of contacts.
 */
const graphemes =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null

/**
 * The first character of a word, which is not its first UTF-16 code unit.
 *
 * `word[0]` on anything outside the basic plane - an emoji, which people do
 * put in contact names - is half a surrogate pair, and half a pair draws as a
 * replacement box. The circle then shows tofu next to a letter, and an app that
 * looks broken is hard to tell from one that is.
 *
 * Segmented rather than sliced by code point, because a code point is not a
 * character either: a decomposed "é" is `e` plus a combining acute, and taking
 * the first code point of it quietly drops the accent. That spelling is not
 * exotic - it is what several address books export - so the accent would go
 * missing on ordinary Spanish and French names.
 *
 * The fallback keeps the accent too; it differs only on a flag or a ZWJ family
 * as the very first character, where it answers one valid glyph of the sequence
 * instead of the whole thing. That is a worse initial, not a broken one.
 */
function characters(word: string): string[] {
  if (!word) return []
  if (graphemes) return [...graphemes.segment(word)].map((s) => s.segment)
  // One code point and the marks that hang off it. Splitting by code point
  // instead would put a combining acute in its own slot, and cutting the string
  // between the two would drop the accent again - the bug this fixes, one
  // layer down.
  return word.match(/\P{Mark}\p{Mark}*/gu) ?? []
}

function firstCharacter(word: string): string {
  return characters(word)[0] ?? ''
}

/** The first `n` characters of an already-uppercased string. */
function take(upper: string, n: number): string {
  return characters(upper).slice(0, n).join('')
}

/**
 * One uppercase initial for a word.
 *
 * Cut after uppercasing, not before, and cut again: ß uppercases to SS, so a
 * single initial can arrive as two characters and two initials as three.
 * `initialsOf('ßarbara', 'Smith')` would be `SSS` otherwise, which is both
 * wrong and wider than the circle is drawn for.
 */
function initialOf(word: string): string {
  return take(firstCharacter(word).toUpperCase(), 1)
}

/**
 * The first two characters of a word, counted after uppercasing.
 *
 * Same reason, the other half of it: `initialsOf('ßeta')` was `SSE`, because
 * `slice(0, 2)` cut the word and the uppercasing then made it longer again.
 */
function firstTwoCharacters(word: string): string {
  return take(word.toUpperCase(), 2)
}

/**
 * Up to two letters for the circle.
 *
 * The structured name wins when there is one, because `N` says which half is
 * the family name and word order does not. Without it the display name is read
 * as words: the first letter of the first and of the last, which is what a
 * person would pick, rather than the first two characters of the string.
 *
 * That last part is the fix: taking `displayName.charAt(1)` as the second
 * initial turned `Ada Lovelace` into `AD`.
 */
export function initialsOf(displayName: string, firstName?: string, lastName?: string): string {
  const first = firstName?.trim()
  const last = lastName?.trim()

  if (first && last) return initialOf(first) + initialOf(last)
  // Half a structured name is still better than guessing from the display
  // name, which may be an organisation or a single word.
  if (first || last) return firstTwoCharacters(first || last || '')

  const words = displayName.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    return initialOf(words[0]) + initialOf(words[words.length - 1])
  }
  if (words.length === 1) return firstTwoCharacters(words[0])
  return ''
}

/** The initials of a parsed contact. */
export function contactInitials(contact: Contact): string {
  return initialsOf(contact.displayName, contact.firstName, contact.lastName)
}

/**
 * Initials for a bare display name, as the CRM pages only have one. Reads the
 * first and second word rather than the first and last, following Monica, and
 * answers '?' for an empty name so a nameless chip still gets a colour.
 */
export function nameInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return firstTwoCharacters(parts[0])
  return initialOf(parts[0]) + initialOf(parts[1])
}

/**
 * The inline style of the circle: nothing when there is a photo to show, since
 * a background colour behind an opaque image is only a flash while it loads.
 *
 * A nameless contact is hashed as `?` rather than as the empty string, so that
 * the upload preview and the card agree on its colour.
 */
export function avatarStyle(
  photoUrl: string | undefined,
  displayName: string
): Record<string, string> {
  if (photoUrl) return {}
  return { backgroundColor: stringToColor(displayName || '?') }
}

/** The style of a parsed contact's circle. */
export function contactAvatarStyle(contact: Contact): Record<string, string> {
  return avatarStyle(contact.photoUrl, contact.displayName)
}
