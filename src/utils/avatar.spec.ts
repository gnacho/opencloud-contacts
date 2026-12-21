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

describe('an initial is a character, not a byte of one', () => {
  // Measured against the old code, which took `word[0]`: `initialsOf('😀 Luis')`
  // answered a lone high surrogate plus an L, and a lone surrogate draws as a
  // replacement box. The circle showed tofu next to a letter.
  it('keeps an emoji whole instead of drawing half of it', () => {
    expect(initialsOf('😀 Luis')).toBe('😀L')
    expect(nameInitials('😀 Luis')).toBe('😀L')
    expect(initialsOf('😀')).toBe('😀')
  })

  it('does the same for a structured name, where there were two halves to break', () => {
    // `first[0] + last[0]` broke both ends at once: two lone surrogates.
    expect(initialsOf('', '😀na', '💡uis')).toBe('😀💡')
  })

  it('keeps an accent that is written as a separate character', () => {
    // A decomposed "é" is `e` plus a combining acute, which is what several
    // address books export. Taking the first code point drops the accent and
    // answers E, which is a different letter in the languages that use it.
    //
    // It comes back decomposed, as it went in: `E` plus the mark, which draws
    // as É and is not the same string as the single character É. Written out
    // here rather than normalised away, because the circle only cares what it
    // looks like and nothing downstream compares these.
    expect(initialsOf('e\u0301lodie Martin')).toBe('E\u0301M')
    expect(initialsOf('e\u0301lodie')).toBe('E\u0301L')
    // What it must not be: the accent silently gone.
    expect(initialsOf('e\u0301lodie Martin')).not.toBe('EM')
  })

  it('keeps a flag whole, which its two halves are not', () => {
    // Each half of a flag is a regional indicator that means nothing alone.
    expect(initialsOf('🇪🇸paña')).toBe('🇪🇸P')
  })

  it('fits two characters in a circle drawn for two', () => {
    // ß uppercases to SS, so cutting before uppercasing answered three
    // characters: 'ßeta' was 'SSE' and 'ßarbara Smith' would be 'SSS'.
    expect(initialsOf('ßeta')).toBe('SS')
    expect(nameInitials('ßeta')).toBe('SS')
    expect(initialsOf('', 'ßarbara', 'Smith')).toBe('SS')
    expect(initialsOf('', 'ßarbara')).toBe('SS')
  })

  it('still reads an ordinary name the way it always did', () => {
    // The file exists because three copies disagreed about this one; a fix for
    // emoji that changes it would be a worse bug than the one it fixes.
    expect(initialsOf('Ada Lovelace')).toBe('AL')
    expect(initialsOf('Ada Lovelace', 'Ada', 'Lovelace')).toBe('AL')
    expect(initialsOf('Ada')).toBe('AD')
    expect(initialsOf('李雷')).toBe('李雷')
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
