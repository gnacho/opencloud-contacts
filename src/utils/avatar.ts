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

  if (first && last) return (first[0] + last[0]).toUpperCase()
  // Half a structured name is still better than guessing from the display
  // name, which may be an organisation or a single word.
  if (first || last) return (first || last || '').slice(0, 2).toUpperCase()

  const words = displayName.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase()
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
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
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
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
