import { describe, it, expect } from 'vitest'
import {
  AVATAR_PALETTE,
  avatarColor,
  avatarStyle,
  contactAvatarStyle,
  contactInitials,
  initialsOf,
  nameInitials,
  stringToColor
} from './avatar'
import { parseVCard } from './vcard-parser'
import type { Contact } from '../types/contact'

const contact = (over: Partial<Contact> = {}): Contact =>
  ({ uid: 'u', displayName: 'Ada Lovelace', ...over }) as Contact

describe('the colour of an avatar', () => {
  it('gives the same string the same colour every time', () => {
    expect(stringToColor('Ada Lovelace')).toBe(stringToColor('Ada Lovelace'))
    // Nothing is stored, so the colour has to come out of the name alone or it
    // changes between sessions and between devices.
    expect(AVATAR_PALETTE).toContain(stringToColor('Ada Lovelace'))
  })

  it('stays inside the palette for anything it is given', () => {
    for (const name of ['', '?', 'A', 'Ada', '李雷', '🙂', 'x'.repeat(500)]) {
      expect(AVATAR_PALETTE, name).toContain(stringToColor(name))
    }
  })

  it('shows no colour behind a photo', () => {
    // A background behind an opaque image is only a flash while it loads.
    expect(avatarStyle('blob:abc', 'Ada Lovelace')).toEqual({})
    expect(contactAvatarStyle(contact({ photoUrl: 'blob:abc' }))).toEqual({})
  })

  it('treats a nameless contact the same wherever it is drawn', () => {
    // The upload preview hashed `?` and the card hashed the empty string, so
    // the preview and the card it became could be two different colours.
    expect(avatarStyle(undefined, '')).toEqual(avatarStyle(undefined, '?'))
  })
})

describe('the initials of an avatar', () => {
  it('reads the structured name when the card has one', () => {
    expect(initialsOf('Ada Lovelace', 'Ada', 'Lovelace')).toBe('AL')
    // `N` says which half is the family name; word order does not, and some
    // locales put it first.
    expect(initialsOf('Lovelace Ada', 'Ada', 'Lovelace')).toBe('AL')
  })

  it('reads the display name as words when there is no structured name', () => {
    // The defect: this used to take `displayName.charAt(1)` as the second
    // initial, so Ada Lovelace was AD.
    expect(initialsOf('Ada Lovelace')).toBe('AL')
    expect(initialsOf('Ada Lovelace')).not.toBe('AD')
  })

  it('does that for a card parsed from a vCard with FN and no N', () => {
    // Which is the case that made it reachable: `N` is optional in vCard 4.0
    // and plenty of exporters only write `FN`.
    const raw = 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ada Lovelace\r\nUID:x\r\nEND:VCARD'
    const parsed = parseVCard(raw, 'x')
    expect([parsed.firstName, parsed.lastName]).toEqual([undefined, undefined])
    expect(contactInitials(parsed)).toBe('AL')
  })

  it('takes the first and the last word, not the first two', () => {
    expect(initialsOf('Ada Augusta King Lovelace')).toBe('AL')
  })

  it('falls back to two letters of a single word', () => {
    expect(initialsOf('Prince')).toBe('PR')
    expect(initialsOf('Ada', 'Ada')).toBe('AD')
  })

  it('uses half a structured name rather than guessing from the display name', () => {
    // An organisation card has an FN that is not a person's name, so a
    // surname on its own is still the better source.
    expect(initialsOf('Lovelace Computing Ltd', undefined, 'Lovelace')).toBe('LO')
  })

  it('ignores stray whitespace in either source', () => {
    expect(initialsOf('  Ada   Lovelace  ')).toBe('AL')
    expect(initialsOf('Ada Lovelace', '  ', '  ')).toBe('AL')
  })

  it('has nothing to say about an empty name, and does not crash saying it', () => {
    expect(initialsOf('')).toBe('')
    expect(initialsOf('   ')).toBe('')
    expect(contactInitials(contact({ displayName: '' }))).toBe('')
  })
})

describe('the CRM pages draw avatars from a bare name', () => {
  it('gives the same name the same colour, as a hex colour', () => {
    expect(avatarColor('Ana Ruiz')).toBe(avatarColor('Ana Ruiz'))
    expect(avatarColor('Ana Ruiz')).toMatch(/^#[0-9A-F]{6}$/)
  })

  it('reads the first and second word of a bare name', () => {
    expect(nameInitials('Ana Ruiz Peña')).toBe('AR')
    expect(nameInitials('Miso')).toBe('MI')
  })

  it('answers a placeholder for an empty name, so the chip still gets a colour', () => {
    expect(nameInitials('  ')).toBe('?')
  })
})
