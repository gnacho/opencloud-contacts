import { describe, expect, it } from 'vitest'
import type { Contact } from '../types/contact'
import { parseVCard } from './vcard-parser'
import { contactToVCard, withoutPhotos } from './vcard-builder'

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
    unrecognized: c.unrecognized,
    propParams: c.propParams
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

  it('keeps every ORG component, not only the first two', () => {
    // A team or unit level used to disappear on save, because the parser
    // modelled two components and the builder wrote two back.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Org Person',
      'ORG:Company;Department;Team;Squad',
      'UID:org-001',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.organization).toBe('Company')
    expect(parsed.department).toBe('Department')
    expect(parsed.orgUnits).toEqual(['Team', 'Squad'])
    expect(contactToVCard(parsed)).toContain('ORG:Company;Department;Team;Squad')
    expect(model(roundTrip(raw))).toEqual(model(parsed))
  })

  it('keeps a deeper ORG component when the ones before it are empty', () => {
    // ORG:Company;;Team is legal: the department level is simply blank, and
    // collapsing it would move the team up a level.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Org Person',
      'ORG:Company;;Team',
      'UID:org-002',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.department).toBeUndefined()
    expect(parsed.orgUnits).toEqual(['Team'])
    expect(contactToVCard(parsed)).toContain('ORG:Company;;Team')
  })

  it('writes PREF once when the type it was given already carries it', () => {
    // A contact built elsewhere, or one whose type was typed by hand, can
    // arrive with PREF already inside the type. Appending the flag on top of
    // it would write TYPE=CELL,PREF,PREF.
    const written = contactToVCard({
      uid: 'pref-004',
      displayName: 'Pref Person',
      raw: '',
      emails: [],
      phones: [{ value: '+34600000000', type: 'CELL,PREF', pref: true }],
      addresses: []
    })

    expect(written).toContain('TEL;TYPE=CELL,PREF:+34600000000')
    expect(written).not.toContain('PREF,PREF')
  })

  it('keeps an ORG level left blank between two that are filled', () => {
    // ORG:Company;Department;;Team puts the team two levels under the
    // department. Closing the gap promotes it one level.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Org Person',
      'ORG:Company;Department;;Team',
      'UID:org-003',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.orgUnits).toEqual(['', 'Team'])
    expect(contactToVCard(parsed)).toContain('ORG:Company;Department;;Team')
    expect(model(roundTrip(raw))).toEqual(model(parsed))
  })

  it('keeps a unit on a card that names no company at all', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Org Person',
      'ORG:;;Team',
      'UID:org-004',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.organization).toBeUndefined()
    expect(parsed.department).toBeUndefined()
    expect(parsed.orgUnits).toEqual(['Team'])
    expect(contactToVCard(parsed)).toContain('ORG:;;Team')
    expect(model(roundTrip(raw))).toEqual(model(parsed))
  })

  it('keeps the preferred flag of an email and a phone', () => {
    // PREF is a hint and not a type, so the parser is right to keep it out of
    // `type`. Writing nothing back made the preferred entry stop being
    // preferred, which reorders every client that sorts by it.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Pref Person',
      'EMAIL;TYPE=INTERNET,PREF:first@example.com',
      'EMAIL;TYPE=INTERNET:second@example.com',
      'TEL;TYPE=CELL;TYPE=PREF:+34600000000',
      'UID:pref-001',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.emails[0]).toMatchObject({ value: 'first@example.com', pref: true })
    expect(parsed.emails[1].pref).toBeUndefined()
    expect(parsed.phones[0]).toMatchObject({ type: 'CELL', pref: true })

    const written = contactToVCard(parsed)
    expect(written).toContain('EMAIL;TYPE=INTERNET,PREF:first@example.com')
    expect(written).toContain('EMAIL;TYPE=INTERNET:second@example.com')
    expect(written).toContain('TEL;TYPE=CELL,PREF:+34600000000')
    expect(model(roundTrip(raw))).toEqual(model(parsed))
  })

  it('writes PREF on its own when the entry has no type', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Pref Person',
      'EMAIL;PREF=1:only@example.com',
      'UID:pref-002',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.emails[0]).toMatchObject({ value: 'only@example.com', pref: true })
    expect(parsed.emails[0].type).toBeUndefined()
    expect(contactToVCard(parsed)).toContain('EMAIL;TYPE=PREF:only@example.com')
  })

  it('keeps the preferred flag of an address', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Pref Person',
      'ADR;TYPE=HOME,PREF:;;Main Street 1;Town;;00000;Spain',
      'UID:pref-003',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.addresses[0]).toMatchObject({ type: 'HOME', pref: true })
    expect(contactToVCard(parsed)).toContain('ADR;TYPE=HOME,PREF:')
    expect(model(roundTrip(raw))).toEqual(model(parsed))
  })

  it('keeps a photo held as a URL instead of deleting it from the server', () => {
    // The URL is deliberately not fetched, to keep a third party from being
    // told when the card is read. Not fetching it is the right call; deleting
    // it from somebody's address book because of it is not.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Photo Person',
      'PHOTO;VALUE=URI:https://example.com/face.jpg',
      'UID:photo-001',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.photoUrl).toBeUndefined()
    expect(contactToVCard(parsed)).toContain('PHOTO;VALUE=URI:https://example.com/face.jpg')
    expect(model(roundTrip(raw))).toEqual(model(parsed))
  })

  it('keeps the second photo of a card that carries two', () => {
    const inline = 'a'.repeat(80)
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Photo Person',
      `PHOTO;ENCODING=b;TYPE=JPEG:${inline}`,
      'PHOTO;VALUE=URI:https://example.com/second.jpg',
      'UID:photo-002',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.photoUrl).toContain('data:image/jpeg;base64,')
    // Skipping it so a stale second line cannot overwrite the good one is
    // right; dropping it is what the save then did.
    expect(contactToVCard(parsed)).toContain('PHOTO;VALUE=URI:https://example.com/second.jpg')
  })

  it('keeps a photo whose inline payload the parser could not make sense of', () => {
    // No ENCODING, and short enough to fail the base64 heuristic. The app
    // cannot show it, which is not a reason to erase it.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Photo Person',
      'PHOTO;TYPE=JPEG:c2hvcnQ=',
      'UID:photo-003',
      'END:VCARD'
    )
    const parsed = parseVCard(raw, 'fallback')
    expect(parsed.photoUrl).toBeUndefined()
    expect(contactToVCard(parsed)).toContain('PHOTO;TYPE=JPEG:c2hvcnQ=')
    expect(model(roundTrip(raw))).toEqual(model(parsed))
  })

  it('keeps showing the same photo when a card carries two of them', () => {
    const first = `${'a'.repeat(79)}=`
    const second = `${'b'.repeat(79)}=`
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Photo Person',
      `PHOTO;ENCODING=b;TYPE=JPEG:${first}`,
      `PHOTO;ENCODING=b;TYPE=JPEG:${second}`,
      'UID:photo-005',
      'END:VCARD'
    )
    const once = parseVCard(raw, 'fallback')
    const twice = roundTrip(raw)

    // Preserving the second one must not promote it: writing it above the
    // first would swap which photo the app shows on every single save.
    expect(once.photoUrl).toContain(first)
    expect(twice.photoUrl).toBe(once.photoUrl)
    expect(twice.unrecognized).toEqual(once.unrecognized)
  })

  it('takes the preserved photos away when the picture is removed', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Photo Person',
      `PHOTO;ENCODING=b;TYPE=JPEG:${'a'.repeat(80)}`,
      'PHOTO;VALUE=URI:https://example.com/second.jpg',
      'item1.X-ABLABEL:Work direct',
      'UID:photo-006',
      'END:VCARD'
    )
    const bare = withoutPhotos(parseVCard(raw, 'fallback'))
    const written = contactToVCard(bare)

    // Deleting the picture has to delete all of them: the preserved one would
    // otherwise be the one shown next, and there is no screen to remove it.
    expect(written).not.toContain('PHOTO')
    // Everything else it was keeping stays kept.
    expect(written).toContain('item1.X-ABLABEL:Work direct')
    expect(parseVCard(written, 'fallback').photoUrl).toBeUndefined()
  })

  it('writes a 4.0 card back as the 3.0 it actually is', () => {
    // The output is vCard 3.0 syntax throughout: ENCODING=b for the photo,
    // TYPE=PREF for the preferred flag, TEL as a plain number. Declaring 4.0
    // over that would be a lie in the header that every reader then acts on,
    // which is worse than the downgrade. Pinned so an attempt to "fix" the
    // version without converting the body fails here.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Four Person',
      'EMAIL;PREF=1:four@example.com',
      'UID:four-001',
      'END:VCARD'
    )
    const written = contactToVCard(parseVCard(raw, 'fallback'))

    expect(written).toContain('VERSION:3.0')
    expect(written).not.toContain('VERSION:4.0')
    expect(written).toContain('EMAIL;TYPE=PREF:four@example.com')
  })

  it('does not write a photo twice when it could read it', () => {
    const inline = 'a'.repeat(80)
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Photo Person',
      `PHOTO;ENCODING=b;TYPE=JPEG:${inline}`,
      'UID:photo-004',
      'END:VCARD'
    )
    const written = contactToVCard(parseVCard(raw, 'fallback'))

    // Preserving the lines it cannot model must not mean keeping a copy of
    // the one it can: that would grow the card on every save.
    expect(written.match(/^PHOTO/gm) ?? []).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// Issue #49, second half: resolveType() now accepts only known type tokens, so
// an unknown parameter no longer shows up as the value type. Dropping it would
// swap a wrong label for silent data loss, which is the bug #47 is about.
// ---------------------------------------------------------------------------

describe("a birthday whose year nobody knows (Apple's 1604)", () => {
  const card = (bday: string) =>
    ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Ana', 'N:;Ana;;;', bday, 'END:VCARD'].join('\r\n')

  it('reads the marker iOS and DAVx5 write', () => {
    // vCard 3.0 has no yearless date, so the year is a placeholder and the
    // parameter says to ignore it (#242).
    const contact = parseVCard(card('BDAY;X-APPLE-OMIT-YEAR=1604:1604-05-04'), 'fallback')
    expect(contact.birthday).toBe('--0504')
  })

  it("reads iCloud's bare placeholder, which carries no parameter at all", () => {
    const contact = parseVCard(card('BDAY;VALUE=DATE:1604-05-04'), 'fallback')
    expect(contact.birthday).toBe('--0504')
  })

  it('keeps the 29th of February, which is why the placeholder is a leap year', () => {
    const contact = parseVCard(card('BDAY;X-APPLE-OMIT-YEAR=1604:1604-02-29'), 'fallback')
    expect(contact.birthday).toBe('--0229')
  })

  it('believes the marker even when the value carries some other year', () => {
    // The parameter is an explicit statement that the year is not real; the
    // value disagreeing with it does not make the year known.
    const contact = parseVCard(card('BDAY;X-APPLE-OMIT-YEAR=1604:19850504'), 'fallback')
    expect(contact.birthday).toBe('--0504')
  })

  it('writes it back as --MMDD rather than as the placeholder', () => {
    // Writing 1604 back would make every other 3.0 client show the year, which
    // is the defect being fixed.
    const contact = parseVCard(card('BDAY;X-APPLE-OMIT-YEAR=1604:1604-05-04'), 'fallback')
    expect(contactToVCard(contact)).toContain('BDAY:--0504')
    expect(contactToVCard(contact)).not.toContain('1604')
  })

  it('leaves a real birthday alone', () => {
    expect(parseVCard(card('BDAY:19850504'), 'fallback').birthday).toBe('19850504')
    expect(parseVCard(card('BDAY:1604-05-04T00:00:00Z'), 'fallback').birthday).toBe(
      '1604-05-04T00:00:00Z'
    )
  })
})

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

  it('writes a parameter name that cannot break the line it is on', () => {
    // A name arrives as whatever sat before the "=", spaces included. Written
    // as it came, the line no longer parses and the whole property is lost,
    // which is worse than the parameter it was trying to keep.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Param Person',
      'EMAIL;X SKYPE=handle:param@example.com',
      'UID:param-005',
      'END:VCARD'
    )
    const written = contactToVCard(parseVCard(raw, 'fallback'))

    expect(written).toContain('EMAIL;XSKYPE=handle:param@example.com')
    expect(roundTrip(raw).emails[0].value).toBe('param@example.com')
  })

  it('does not turn an empty address with a label into an address', () => {
    // Seven empty components are an empty address however much metadata the
    // line carries, and inventing one puts a blank block on the contact.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Param Person',
      'ADR;TYPE=HOME;LABEL=Casa:;;;;;;',
      'UID:param-006',
      'END:VCARD'
    )

    expect(parseVCard(raw, 'fallback').addresses).toEqual([])
  })

  it('drops a parameter it cannot write safely instead of breaking the line', () => {
    const contact = parseVCard(
      ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Ana', 'N:;Ana;;;', 'TEL:+34600000000', 'END:VCARD'].join(
        '\r\n'
      ),
      'fallback'
    )
    contact.phones[0].extraParams = ['LABEL=he said "hi"', 'X-OK=fine']
    const out = contactToVCard(contact)
    expect(out).not.toContain('he said')
    expect(out).toContain('X-OK=fine')
  })
})

describe('group cards round-trip', () => {
  it('writes a 4.0 group back in the 3.0 spelling this app emits', () => {
    // KIND and MEMBER are vCard 4.0 properties (RFC 6350 §6.1.4, §6.6.5). The
    // builder declares VERSION:3.0, so the group must be written as
    // X-ADDRESSBOOKSERVER-KIND / -MEMBER, the 3.0 spelling Apple exports, or a
    // 3.0 reader would not recognise it as a group at all.
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Friends',
      'KIND:group',
      'MEMBER:urn:uuid:11111111-1111-1111-1111-111111111111',
      'UID:group-001',
      'END:VCARD'
    )
    const written = contactToVCard(parseVCard(raw, 'fallback'))

    expect(written).toContain('VERSION:3.0')
    expect(written).toContain('X-ADDRESSBOOKSERVER-KIND:group')
    expect(written).toContain(
      'X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:11111111-1111-1111-1111-111111111111'
    )
    // No bare KIND:group property line: the group is declared only in the
    // 3.0 spelling (a plain substring check would also match the X- line).
    expect(written).not.toMatch(/(^|\r\n)KIND:group(\r\n|$)/)
    // And the rewritten card still reads back as a group with its member.
    const reparsed = parseVCard(written, 'fallback')
    expect(reparsed.kind).toBe('group')
    expect(reparsed.members).toEqual(['urn:uuid:11111111-1111-1111-1111-111111111111'])
  })

  it('preserves an Apple 3.0 group verbatim through a save', () => {
    const raw = card(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Friends',
      'X-ADDRESSBOOKSERVER-KIND:group',
      'X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:22222222-2222-2222-2222-222222222222',
      'UID:group-002',
      'END:VCARD'
    )
    const written = contactToVCard(parseVCard(raw, 'fallback'))

    expect(written).toContain('X-ADDRESSBOOKSERVER-KIND:group')
    expect(written).toContain(
      'X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:22222222-2222-2222-2222-222222222222'
    )
    expect(parseVCard(written, 'fallback').members).toEqual([
      'urn:uuid:22222222-2222-2222-2222-222222222222'
    ])
  })
})

// ---------------------------------------------------------------------------
// Issue #240: EMAIL, TEL and ADR are lists of objects, so each one hangs its own
// `extraParams` and survives a save. The properties stored as a single field had
// nowhere to put theirs and lost them: a card written by Apple or Google came
// back with its parameters stripped, which is the same silent loss `TEL;X-SKYPE:`
// used to suffer.
// ---------------------------------------------------------------------------

describe('parameters on the properties stored as a single field (#240)', () => {
  const one = (line: string) =>
    card('BEGIN:VCARD', 'VERSION:3.0', 'UID:p', 'FN:Ana', 'N:Probe;Ana;;;', line, 'END:VCARD')

  const emitted = (line: string, prop: string) =>
    contactToVCard(parseVCard(one(line), 'fallback'))
      .split(/\r?\n/)
      .filter((l) => l.toUpperCase().startsWith(prop))
      .join(' | ')

  it.each([
    ['NOTE;LANGUAGE=es:Una nota', 'NOTE'],
    ['TITLE;X-ROLE=main:Jefa', 'TITLE'],
    ['ORG;X-DEPT=rrhh:Empresa;RRHH', 'ORG'],
    ['NICKNAME;X-SRC=import:Anita', 'NICKNAME'],
    ['CATEGORIES;X-SRC=import:amigos,trabajo', 'CATEGORIES'],
    ['FN;X-F=1:Ana', 'FN'],
    ['N;X-N=1:Probe;Ana;;;', 'N']
  ])('writes %s back as it came', (line, prop) => {
    expect(emitted(line, prop)).toBe(line)
  })

  it('keeps TYPE, which nothing reads on these properties', () => {
    // unknownParams() drops TYPE because EMAIL, TEL and ADR read it into `type`.
    // A NICKNAME has no type in this model, so dropping it would lose it.
    expect(emitted('NICKNAME;TYPE=work:Anita', 'NICKNAME')).toBe('NICKNAME;TYPE=work:Anita')
  })

  it('keeps more than one parameter, in the order they arrived', () => {
    expect(emitted('NOTE;X-A=1;X-B=2:Dos', 'NOTE')).toBe('NOTE;X-A=1;X-B=2:Dos')
  })

  it('does not re-emit how the value was encoded on the wire', () => {
    // The builder writes decoded values, so CHARSET and ENCODING would describe
    // an encoding that is no longer there.
    expect(emitted('NOTE;CHARSET=UTF-8:Una nota', 'NOTE')).toBe('NOTE:Una nota')
  })

  it('leaves a property with no parameters exactly as it was', () => {
    expect(emitted('NOTE:Una nota', 'NOTE')).toBe('NOTE:Una nota')
    expect(parseVCard(one('NOTE:Una nota'), 'fallback').propParams).toBeUndefined()
  })

  it('keeps an ordinary birthday parameter', () => {
    // The value itself normalises to the 3.0 form, which is not this change.
    expect(emitted('BDAY;X-FOO=1:1985-05-04', 'BDAY')).toBe('BDAY;X-FOO=1:19850504')
  })

  it("does not write back Apple's omitted-year marker, which the parser consumed", () => {
    // #243 reads the marker and drops the placeholder year with it, so the value
    // leaves as --0504. Re-emitting the parameter would claim a 1604 that is no
    // longer in the value, and other clients would show the year again.
    const out = contactToVCard(parseVCard(one('BDAY;X-APPLE-OMIT-YEAR=1604:1604-05-04'), 'f'))
    expect(out).toContain('BDAY:--0504')
    expect(out).not.toContain('1604')
  })

  it('survives a second round trip, which is what a save after a save is', () => {
    const once = contactToVCard(parseVCard(one('NOTE;LANGUAGE=es:Una nota'), 'fallback'))
    const twice = contactToVCard(parseVCard(once, 'fallback'))
    expect(twice).toContain('NOTE;LANGUAGE=es:Una nota')
    expect(twice).toBe(once)
  })

  it('does not invent the key when nothing on the card carries parameters', () => {
    const contact = parseVCard(one('TITLE:Jefa'), 'fallback')
    expect(contact.propParams).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// Issue #268: URL was the last modelled property dropping its parameters on a
// save. It is repeatable, so the propParams map keyed by property name could
// not carry them - two URLs would share one set - and its TYPE had no model.
// Websites are now objects, the same shape EMAIL, TEL and ADR already had.
// ---------------------------------------------------------------------------
describe('parameters on URL entries (#268)', () => {
  const one = (...lines: string[]) =>
    card('BEGIN:VCARD', 'VERSION:3.0', 'UID:p', 'FN:Ana', 'N:Probe;Ana;;;', ...lines, 'END:VCARD')

  const urls = (out: string) => out.split(/\r?\n/).filter((l) => l.toUpperCase().startsWith('URL'))

  it('writes a typed URL back as it came', () => {
    const out = contactToVCard(parseVCard(one('URL;TYPE=HOME:https://ana.example'), 'fallback'))
    expect(urls(out)).toEqual(['URL;TYPE=HOME:https://ana.example'])
  })

  it('keeps a parameter the app does not model', () => {
    const out = contactToVCard(
      parseVCard(one('URL;MEDIATYPE=text/html:https://ana.example'), 'fallback')
    )
    expect(urls(out)).toEqual(['URL;MEDIATYPE=text/html:https://ana.example'])
  })

  it('keeps a type the editor does not offer as an option', () => {
    const out = contactToVCard(parseVCard(one('URL;TYPE=HOMEPAGE:https://ana.example'), 'fallback'))
    expect(urls(out)).toEqual(['URL;TYPE=HOMEPAGE:https://ana.example'])
  })

  it('gives each URL its own parameters, which a property-keyed map could not do', () => {
    const raw = one('URL;TYPE=HOME:https://ana.example', 'URL;TYPE=WORK:https://work.example')
    const contact = parseVCard(raw, 'fallback')
    expect(contact.websites?.map((w) => w.type)).toEqual(['HOME', 'WORK'])
    expect(urls(contactToVCard(contact))).toEqual([
      'URL;TYPE=HOME:https://ana.example',
      'URL;TYPE=WORK:https://work.example'
    ])
  })

  it('leaves a plain URL as a plain URL and invents no type', () => {
    const contact = parseVCard(one('URL:https://ana.example'), 'fallback')
    expect(contact.websites).toEqual([{ value: 'https://ana.example', type: undefined }])
    expect(urls(contactToVCard(contact))).toEqual(['URL:https://ana.example'])
  })

  it('keeps the preferred flag, which vCard 3.0 writes inside TYPE', () => {
    const out = contactToVCard(
      parseVCard(one('URL;TYPE=HOME,PREF:https://ana.example'), 'fallback')
    )
    expect(urls(out)).toEqual(['URL;TYPE=HOME,PREF:https://ana.example'])
  })

  it('survives a second round trip', () => {
    const once = contactToVCard(parseVCard(one('URL;TYPE=WORK;X-NOTE=1:https://work.example'), 'f'))
    const twice = contactToVCard(parseVCard(once, 'f'))
    expect(once).toContain('URL;TYPE=WORK;X-NOTE=1:https://work.example')
    expect(twice).toBe(once)
  })
})

describe('what another client wrote and this app does not edit', () => {
  const wrap = (...lines: string[]) =>
    card('BEGIN:VCARD', 'VERSION:3.0', 'UID:u', 'FN:Ana', ...lines, 'END:VCARD')
  const save = (raw: string) => contactToVCard(parseVCard(raw, 'u'))
  const unfolded = (raw: string) => raw.replace(/\r\n /g, '').split('\r\n')

  it.each([
    ['NOTE', 'note'],
    ['TITLE', 'title'],
    ['ORG', 'organization'],
    ['NICKNAME', 'nickname']
  ] as const)('keeps a second %s, and shows the same one after every save', (prop, field) => {
    const raw = wrap(`${prop}:one`, `${prop};LANGUAGE=es:two`)
    const once = save(raw)
    const twice = save(once)
    for (const out of [once, twice]) {
      expect(unfolded(out)).toEqual(
        expect.arrayContaining([`${prop}:one`, `${prop};LANGUAGE=es:two`])
      )
      expect(parseVCard(out, 'u')[field]).toBe('one')
    }
  })

  it('joins the categories of several lines', () => {
    expect(parseVCard(wrap('CATEGORIES:a,b', 'CATEGORIES:b,c'), 'u').categories).toEqual([
      'a',
      'b',
      'c'
    ])
  })

  it('keeps a list of nicknames a list', () => {
    const raw = wrap('NICKNAME:Anita,Nita')
    expect(parseVCard(raw, 'u').nickname).toBe('Anita, Nita')
    expect(unfolded(save(raw))).toContain('NICKNAME:Anita,Nita')
  })

  it.each([
    ['PHOTO;ENCODING=b;TYPE=image/png:AAAA', 'data:image/png;base64,AAAA'],
    [
      'PHOTO;ENCODING=b;TYPE="X-EVOLUTION-UNKNOWN":AAAA',
      'data:image/x-evolution-unknown;base64,AAAA'
    ],
    ['PHOTO;VALUE=uri:data:image/svg+xml;base64,AAAA', 'data:image/svg+xml;base64,AAAA'],
    [
      'PHOTO;VALUE=uri:data:image/jpeg;charset=utf-8;base64,AAAA',
      'data:image/jpeg;charset=utf-8;base64,AAAA'
    ],
    ['PHOTO;VALUE=uri:data:image/svg+xml,%3Csvg/%3E', 'data:image/svg+xml,%3Csvg/%3E']
  ])('keeps the photo in %s', (line, url) => {
    const first = parseVCard(wrap(line), 'u')
    expect(first.photoUrl).toBe(url)
    expect(parseVCard(contactToVCard(first), 'u').photoUrl).toBe(url.replace(';charset=utf-8', ''))
  })

  it('removes a grouped photo along with the rest', () => {
    const contact = parseVCard(
      wrap('PHOTO;ENCODING=b;TYPE=PNG:AAAA', 'item2.PHOTO;ENCODING=b;TYPE=PNG:BBBB'),
      'u'
    )
    expect(contactToVCard(withoutPhotos(contact))).not.toContain('PHOTO')
  })

  it('reads a quoted parameter with separators in it', () => {
    const line = 'ADR;TYPE=HOME;LABEL="Piso 3: izq; Madrid":;;Calle Mayor 1;Madrid;;28001;ES'
    const [address] = parseVCard(wrap(line), 'u').addresses
    expect(address).toMatchObject({ street: 'Calle Mayor 1', postalCode: '28001', country: 'ES' })
    expect(unfolded(save(wrap(line)))).toContain(line)
  })

  it('still reads a line with a quote that never closes', () => {
    expect(parseVCard(wrap('TEL;X-A="b:123'), 'u').phones[0].value).toBe('123')
  })

  it('keeps an equals sign a line was folded after', () => {
    const raw = wrap('URL:https://example.org/view?document=', ' abcdef12345&lang=es')
    expect(parseVCard(raw, 'u').websites?.[0].value).toBe(
      'https://example.org/view?document=abcdef12345&lang=es'
    )
  })

  it('keeps a label attached to its own entry', () => {
    const lines = [
      'item1.EMAIL:a@example.org',
      'item1.X-ABLabel:Club',
      'item2.TEL:123',
      'item2.X-ABLabel:Boat',
      'item3.URL:https://example.org',
      'item4.ADR:;;Street 1;Town;;;',
      'item5.NOTE:n',
      'item5.X-ABLabel:About'
    ]
    expect(unfolded(save(wrap(...lines)))).toEqual(expect.arrayContaining(lines))
  })
})
