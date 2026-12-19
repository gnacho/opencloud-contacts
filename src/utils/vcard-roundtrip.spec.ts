import { describe, expect, it } from 'vitest'
import type { Contact } from '../types/contact'
import { parseVCard } from './vcard-parser'
import { contactToVCard } from './vcard-builder'

/** The invariant: what I upload contains everything I read. */
function model(c: Contact) {
  return {
    uid: c.uid,
    displayName: c.displayName,
    firstName: c.firstName,
    lastName: c.lastName,
    middleName: c.middleName,
    prefix: c.prefix,
    suffix: c.suffix,
    organization: c.organization,
    department: c.department,
    orgUnits: c.orgUnits,
    title: c.title,
    nickname: c.nickname,
    note: c.note,
    birthday: c.birthday,
    emails: c.emails,
    phones: c.phones,
    addresses: c.addresses,
    websites: c.websites,
    categories: c.categories,
    custom1: c.custom1,
    custom2: c.custom2,
    custom3: c.custom3,
    custom4: c.custom4,
    photoUrl: c.photoUrl,
    unrecognized: c.unrecognized
  }
}

function roundTrip(raw: string): Contact {
  const parsed = parseVCard(raw, 'fallback')
  return parseVCard(contactToVCard(parsed), 'fallback')
}

function card(...lines: string[]): string {
  return lines.join('\r\n')
}

// Real-world shapes: iOS and DAVx5 group properties under item1.*, Google and
// Thunderbird carry X- properties, phones arrive as vCard 4.0 URIs and lines
// arrive folded. Each entry mirrors a concrete client export.
const CORPUS: { name: string; raw: string }[] = [
  {
    name: 'iOS vCard 3.0 with grouped properties, label and base64 photo',
    raw: card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:Doe;Jane;Marie;Dr.;PhD',
      'FN:Dr. Jane Marie Doe PhD',
      'ORG:Apple;Engineering',
      'TITLE:Engineer',
      'item1.TEL;type=CELL;type=pref:+34 600 111 222',
      'item1.EMAIL;type=INTERNET,WORK:jane@example.com',
      'item1.X-ABLABEL:Work direct',
      'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAQABABAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
      'REV:20260102T030405Z',
      'UID:ios-001',
      'END:VCARD'
    )
  },
  {
    name: 'DAVx5 vCard 4.0 with tel URI phone and full address',
    raw: card(
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Max Mustermann',
      'N:Mustermann;Max;;',
      'TEL;PREF=1;VALUE=uri:tel:+49 30 901 820',
      'TEL;TYPE=CELL:+49 151 234 567',
      'EMAIL;TYPE=HOME:max@example.org',
      'ADR;TYPE=HOME:;;Musterstraße 1;Berlin;;10115;DE',
      'BDAY:19900403',
      'KIND:individual',
      'UID:davx5-001',
      'END:VCARD'
    )
  },
  {
    name: 'Thunderbird vCard 3.0 with X- properties and multiline note',
    raw: card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:Pérez;Brontë;;',
      'FN:Brontë Pérez',
      'EMAIL;TYPE=INTERNET,WORK:perez@example.com',
      'NOTE:Line one\\nLine two with = signs',
      'X-MOZILLA-HTML:FALSE',
      'UID:tb-001',
      'END:VCARD'
    )
  },
  {
    name: 'Google-style vCard 3.0 with categories, IMPP and a VOICE phone',
    raw: card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:Schmidt;Anna;;',
      'FN:Anna Schmidt',
      'ORG:Beispiel GmbH;Vertrieb',
      'TITLE:Leiterin',
      'TEL;TYPE=WORK:+49 30 555',
      'TEL;TYPE=VOICE:+49 30 556',
      'CATEGORIES:Kunden,Intern',
      'IMPP:xmpp:anna@example.com',
      'UID:google-001',
      'END:VCARD'
    )
  },
  {
    name: 'vCard 3.0 minimal',
    raw: card('BEGIN:VCARD', 'VERSION:3.0', 'FN:Plain Jane', 'UID:minimal3-001', 'END:VCARD')
  },
  {
    name: 'vCard 4.0 minimal',
    raw: card('BEGIN:VCARD', 'VERSION:4.0', 'FN:Plain John', 'UID:minimal4-001', 'END:VCARD')
  },
  {
    name: 'folded lines',
    raw: card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Long Display Name That Does Not Fit In Sev',
      ' entry-Five Characters',
      'NOTE:A very long note that arrives folded across lines with a contin',
      ' uation that must be unfolded before parsing anything at all',
      'UID:folded-001',
      'END:VCARD'
    )
  },
  {
    name: 'vCard 4.0 data-URI photo',
    raw: card(
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Photo Person',
      'PHOTO:data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'UID:photo4-001',
      'END:VCARD'
    )
  }
]

describe('vCard round-trip over a real-world corpus', () => {
  for (const { name, raw } of CORPUS) {
    it(`parse(build(parse(x))) equals parse(x): ${name}`, () => {
      expect(model(roundTrip(raw))).toEqual(model(parseVCard(raw, 'fallback')))
    })
  }

  it('keeps unrecognised properties instead of erasing them on save', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Jane Doe',
      'item1.X-ABLABEL:Work direct',
      'REV:20260102T030405Z',
      'UID:keep-001',
      'END:VCARD'
    )
    const reparsed = roundTrip(raw)
    expect(reparsed.unrecognized?.join('\n')).toContain('item1.X-ABLABEL:Work direct')
    expect(reparsed.unrecognized?.join('\n')).toContain('REV:20260102T030405Z')
  })

  it('keeps ORG parts beyond the second (team, unit) through a round-trip', () => {
    // ORG:Company;Department;Team;Subteam - every component survives.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Org Person',
      'ORG:Company;Department;Team;Subteam',
      'UID:org-001',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.organization).toBe('Company')
    expect(parsed.department).toBe('Department')
    expect(parsed.orgUnits).toEqual(['Team', 'Subteam'])
    const rebuilt = contactToVCard(parsed)
    expect(rebuilt).toContain('ORG:Company;Department;Team;Subteam')
    expect(model(roundTrip(raw))).toEqual(model(parsed))
  })
})

describe('PHOTO data-loss regression (issue #47)', () => {
  it('keeps an external URL photo instead of erasing it on save', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Url Photo',
      'PHOTO;VALUE=URI:https://example.com/avatar.jpg',
      'UID:photo-url-001',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.photoUrl).toBeUndefined() // never downloaded (tracking)
    const rebuilt = contactToVCard(parsed)
    expect(rebuilt).toContain('PHOTO;VALUE=URI:https://example.com/avatar.jpg')
  })

  it('keeps a raw base64 photo that fails the inline heuristic', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Broken Photo',
      'PHOTO:short',
      'UID:photo-broken-001',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.photoUrl).toBeUndefined()
    const rebuilt = contactToVCard(parsed)
    expect(rebuilt).toContain('PHOTO:short')
  })

  it('keeps a second PHOTO line that the parser skips', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Two Photos',
      'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAQABABAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
      'PHOTO;VALUE=URI:https://example.com/second.jpg',
      'UID:photo-two-001',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.photoUrl).toBeDefined() // first (inline) photo still wins
    const rebuilt = contactToVCard(parsed)
    expect(rebuilt).toContain('PHOTO;VALUE=URI:https://example.com/second.jpg')
    expect(rebuilt).toContain('PHOTO;ENCODING=b;TYPE=JPEG:/9j/')
  })
})

describe('PREF preservation (issue #48)', () => {
  it('keeps the preferred phone and email through a round-trip', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Pref Person',
      'TEL;TYPE=CELL;PREF=1:+34 600 111 222',
      'TEL;TYPE=WORK:+34 900 000 000',
      'EMAIL;TYPE=INTERNET;PREF=2:jane@example.com',
      'UID:pref-001',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.phones[0].pref).toBe(1)
    expect(parsed.phones[1].pref).toBeUndefined()
    expect(parsed.emails[0].pref).toBe(2)
    const rebuilt = contactToVCard(parsed)
    expect(rebuilt).toContain('TEL;TYPE=CELL;PREF=1:+34 600 111 222')
    expect(rebuilt).toContain('TEL;TYPE=WORK:+34 900 000 000')
    expect(rebuilt).toContain('EMAIL;TYPE=INTERNET;PREF=2:jane@example.com')
  })

  it('keeps the vCard 3.0 TYPE=pref idiom as a PREF hint', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Legacy Pref',
      'item1.TEL;type=CELL;type=pref:+34 600 111 222',
      'UID:pref-legacy-001',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.phones[0].type).toBe('CELL')
    expect(parsed.phones[0].pref).toBe(1)
    const rebuilt = contactToVCard(parsed)
    expect(rebuilt).toContain('TEL;TYPE=CELL;PREF=1:+34 600 111 222')
  })
})

// ---------------------------------------------------------------------------
// Issue #49, second half: resolveType() now accepts only known type tokens, so
// an unknown parameter no longer shows up as the value type. Dropping it would
// swap a wrong label for silent data loss, which is the bug #47 is about.
// ---------------------------------------------------------------------------

describe('unknown parameters survive a round trip', () => {
  it('keeps a bare X- flag on a phone without showing it as the type', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'N:;Ana;;;',
      'TEL;X-SKYPE:+34600000000',
      'END:VCARD'
    ].join('\r\n')
    const contact = parseVCard(card, 'fallback')
    expect(contact.phones[0].type).toBeUndefined()
    expect(contact.phones[0].extraParams).toEqual(['X-SKYPE'])
    expect(contactToVCard(contact)).toContain('TEL;X-SKYPE:+34600000000')
  })

  it('keeps a valued parameter on an email', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'N:;Ana;;;',
      'EMAIL;TYPE=WORK;ALTID=1:ana@example.org',
      'END:VCARD'
    ].join('\r\n')
    const contact = parseVCard(card, 'fallback')
    expect(contact.emails[0].type).toBe('WORK')
    const out = contactToVCard(contact)
    expect(out).toContain('ALTID=1')
    expect(out).toContain('TYPE=WORK')
  })

  it('quotes a parameter value that would otherwise end the parameter', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'N:;Ana;;;',
      'ADR;LABEL=Calle Mayor 1, Madrid:;;Calle Mayor 1;Madrid;;28013;ES',
      'END:VCARD'
    ].join('\r\n')
    const contact = parseVCard(card, 'fallback')
    const out = contactToVCard(contact)
    expect(out).toContain('LABEL="Calle Mayor 1, Madrid"')
    // The line must still parse back into the same address.
    expect(parseVCard(out, 'fallback').addresses[0].city).toBe('Madrid')
  })

  it('does not write back the encoding of a value it has already decoded', () => {
    // ENCODING and CHARSET describe the wire form. The builder writes decoded
    // values, so re-emitting them would describe an encoding that is not there.
    const card = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Ana',
      'N:;Ana;;;',
      'EMAIL;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:ana=40example.org',
      'END:VCARD'
    ].join('\r\n')
    const contact = parseVCard(card, 'fallback')
    expect(contact.emails[0].extraParams).toBeUndefined()
    const out = contactToVCard(contact)
    expect(out).not.toContain('ENCODING')
    expect(out).not.toContain('CHARSET')
  })

  it('drops a parameter it cannot write safely instead of breaking the line', () => {
    const contact = parseVCard(
      ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Ana', 'N:;Ana;;;', 'TEL:+34600000000', 'END:VCARD'].join('\r\n'),
      'fallback'
    )
    contact.phones[0].extraParams = ['LABEL=he said "hi"', 'X-OK=fine']
    const out = contactToVCard(contact)
    expect(out).not.toContain('he said')
    expect(out).toContain('X-OK=fine')
  })
})
