import { describe, it, expect } from 'vitest'
import { exportContactsToCSV } from './csv-exporter'
import type { Contact } from '../types/contact'
import { parseThunderbirdCSV, csvContactToVCard } from './csv-importer'

/** Identity translate, so the tests assert the English source strings. */
const id = (msgid: string): string => msgid

describe('parseThunderbirdCSV', () => {
  it('parses comma-separated Thunderbird CSV', () => {
    const csv = [
      'First Name,Last Name,Display Name,Primary Email',
      'John,Doe,John Doe,john@example.com'
    ].join('\r\n')
    const contacts = parseThunderbirdCSV(csv)
    expect(contacts).toHaveLength(1)
    expect(contacts[0].firstName).toBe('John')
    expect(contacts[0].email1).toBe('john@example.com')
  })

  it('parses semicolon-separated CSV (German Thunderbird locale)', () => {
    const csv = [
      'Vorname;Nachname;Anzeigename;Primäre E-Mail-Adresse',
      'Hans;Müller;Hans Müller;hans@example.de'
    ].join('\r\n')
    const contacts = parseThunderbirdCSV(csv)
    expect(contacts).toHaveLength(1)
    expect(contacts[0].firstName).toBe('Hans')
    expect(contacts[0].email1).toBe('hans@example.de')
  })

  it('skips rows with no identifying data', () => {
    const csv = ['First Name,Last Name,Primary Email', ',,', 'Jane,Doe,jane@example.com'].join(
      '\r\n'
    )
    const contacts = parseThunderbirdCSV(csv)
    expect(contacts).toHaveLength(1)
    expect(contacts[0].firstName).toBe('Jane')
  })
})

describe('csvContactToVCard', () => {
  it('serializes pager number as TEL;TYPE=PAGER', () => {
    const { vcard } = csvContactToVCard(
      { ...emptyContact(), firstName: 'A', pager: '0123' },
      undefined,
      id
    )
    expect(vcard).toContain('TEL;TYPE=PAGER:0123')
  })

  it('serializes department into ORG field', () => {
    const { vcard } = csvContactToVCard(
      {
        ...emptyContact(),
        firstName: 'A',
        organization: 'ACME',
        department: 'IT'
      },
      undefined,
      id
    )
    expect(vcard).toContain('ORG:ACME;IT')
  })

  it('serializes custom fields as X-CUSTOMn', () => {
    const { vcard } = csvContactToVCard(
      {
        ...emptyContact(),
        firstName: 'A',
        custom1: 'foo',
        custom3: 'bar'
      },
      undefined,
      id
    )
    expect(vcard).toContain('X-CUSTOM1:foo')
    expect(vcard).toContain('X-CUSTOM3:bar')
  })

  it('includes home address when only homeState is set', () => {
    const { vcard } = csvContactToVCard(
      { ...emptyContact(), firstName: 'A', homeState: 'Bayern' },
      undefined,
      id
    )
    expect(vcard).toContain('ADR;TYPE=HOME:;;')
    expect(vcard).toContain(';Bayern;')
  })

  it('includes home address when only homeStreet2 is set', () => {
    const { vcard } = csvContactToVCard(
      { ...emptyContact(), firstName: 'A', homeStreet2: 'Apt 2' },
      undefined,
      id
    )
    expect(vcard).toContain('ADR;TYPE=HOME:;;Apt 2;')
  })

  it('includes work address when only workState is set', () => {
    const { vcard } = csvContactToVCard(
      { ...emptyContact(), firstName: 'A', workState: 'Berlin' },
      undefined,
      id
    )
    expect(vcard).toContain('ADR;TYPE=WORK:;;')
    expect(vcard).toContain(';Berlin;')
  })

  it('ignores a non-numeric birth year instead of injecting it', () => {
    const c = {
      ...emptyContact(),
      firstName: 'A',
      birthYear: '1990\r\nX-EVIL:1',
      birthMonth: '4',
      birthDay: '3'
    }
    const { vcard } = csvContactToVCard(c, undefined, id)
    expect(vcard).not.toContain('BDAY')
    expect(vcard).not.toContain('X-EVIL')
  })
})

function emptyContact() {
  return {
    firstName: '',
    lastName: '',
    displayName: '',
    nickname: '',
    email1: '',
    email2: '',
    telWork: '',
    telHome: '',
    fax: '',
    pager: '',
    mobile: '',
    homeStreet: '',
    homeStreet2: '',
    homeCity: '',
    homeState: '',
    homeZip: '',
    homeCountry: '',
    workStreet: '',
    workStreet2: '',
    workCity: '',
    workState: '',
    workZip: '',
    workCountry: '',
    title: '',
    department: '',
    organization: '',
    website1: '',
    website2: '',
    birthYear: '',
    birthMonth: '',
    birthDay: '',
    custom1: '',
    custom2: '',
    custom3: '',
    custom4: '',
    notes: ''
  }
}

describe('csvContactToVCard - extension columns', () => {
  function roundTrip(contact: Partial<Contact>): ReturnType<typeof parseThunderbirdCSV>[number] {
    const full: Contact = {
      uid: 'c-1',
      displayName: 'Jane Doe',
      emails: [],
      phones: [],
      addresses: [],
      raw: '',
      ...contact
    }
    const [row] = parseThunderbirdCSV(exportContactsToCSV([full]))
    return row
  }

  it('writes categories and unlisted phone types back into the vCard', () => {
    const row = roundTrip({
      categories: ['Familie'],
      phones: [{ value: '+49 30 1', type: 'VOICE' }]
    })
    const { vcard } = csvContactToVCard(row, undefined, id)

    expect(vcard).toContain('CATEGORIES:Familie')
    expect(vcard).toContain('TEL;TYPE=VOICE:+49 30 1')
  })

  it('lets explicit categories win over the import default category', () => {
    const row = roundTrip({ categories: ['Familie'] })
    const { vcard } = csvContactToVCard(row, 'Import 2026', id)

    expect(vcard).toContain('CATEGORIES:Familie')
    expect(vcard).not.toContain('Import 2026')
  })

  it('keeps the default category when the row has none', () => {
    const row = roundTrip({})
    const { vcard } = csvContactToVCard(row, 'Import 2026', id)

    expect(vcard).toContain('CATEGORIES:Import 2026')
  })
})

describe('csvContactToVCard - dates that cannot exist (issue #155)', () => {
  const row = (over: Partial<Parameters<typeof csvContactToVCard>[0]>) =>
    csvContactToVCard(
      parseThunderbirdCSV(
        [
          'Display Name,Birth Year,Birth Month,Birth Day',
          `Ada,${over.birthYear ?? ''},${over.birthMonth ?? ''},${over.birthDay ?? ''}`
        ].join('\r\n')
      )[0],
      undefined,
      id
    ).vcard

  it('does not write a 31st of February', () => {
    expect(row({ birthYear: '2025', birthMonth: '2', birthDay: '31' })).not.toContain('BDAY')
  })

  it('does not write a 31st of a 30-day month', () => {
    expect(row({ birthYear: '2025', birthMonth: '4', birthDay: '31' })).not.toContain('BDAY')
  })

  it('does not write a 29th of February of a year that had none', () => {
    expect(row({ birthYear: '2025', birthMonth: '2', birthDay: '29' })).not.toContain('BDAY')
  })

  it('writes the 29th of February of a leap year', () => {
    expect(row({ birthYear: '2024', birthMonth: '2', birthDay: '29' })).toContain('BDAY:20240229')
  })

  it('writes the 29th of February when no year is given', () => {
    // Somebody born on a 29th of February has that birthday every year, and a
    // row that does not name a year cannot be told it was not a leap one.
    expect(row({ birthMonth: '2', birthDay: '29' })).toContain('BDAY:--0229')
  })

  it('writes the 31st of a month that has one', () => {
    expect(row({ birthYear: '2025', birthMonth: '1', birthDay: '31' })).toContain('BDAY:20250131')
  })

  it('writes a yearless birthday rather than dropping it', () => {
    expect(row({ birthMonth: '12', birthDay: '10' })).toContain('BDAY:--1210')
  })

  it('writes nothing when the month is out of range', () => {
    expect(row({ birthYear: '2025', birthMonth: '13', birthDay: '1' })).not.toContain('BDAY')
  })
})

describe('csvContactToVCard - an unusable year is not an unknown one (issue #155)', () => {
  it('writes no date when the year is present but not four digits', () => {
    // Distinct from an empty year, which means "unknown" and now yields
    // `--MMDD`. A year of `19xx` means the row is wrong, and a wrong row gets
    // no date rather than a plausible-looking one.
    const { vcard } = csvContactToVCard(
      parseThunderbirdCSV(
        ['Display Name,Birth Year,Birth Month,Birth Day', 'Ada,19xx,12,10'].join('\r\n')
      )[0],
      undefined,
      id
    )
    expect(vcard).not.toContain('BDAY')
  })
})

describe('parseThunderbirdCSV - the lines a mutation sweep found nothing holding down (issue #156)', () => {
  it('reads a file that starts with the BOM Thunderbird writes', () => {
    // Characterisation rather than a guard: `trim()` treats U+FEFF as
    // whitespace, so the explicit strip in normalizeHeader and the trim cover
    // each other and neither can be mutated away on its own. Measured:
    // `'\uFEFFVorname'.trim() === 'Vorname'`. The test is here for the input,
    // not for the line.
    const csv = ['\uFEFFVorname;Nachname;Anzeigename', 'Ada;Lovelace;Ada Lovelace'].join('\r\n')
    const [c] = parseThunderbirdCSV(csv)

    expect(c.firstName).toBe('Ada')
    expect(c.lastName).toBe('Lovelace')
  })

  it('reads a header whose column names were padded with spaces', () => {
    // This is what actually holds the trimming down, on the first column and
    // on the rest: a hand-edited export with a space after the separator
    // otherwise matches nothing in the column map and imports as nothing.
    const csv = [' Vorname ; Nachname ; Anzeigename ', 'Ada;Lovelace;Ada Lovelace'].join('\r\n')
    const [c] = parseThunderbirdCSV(csv)

    expect(c.firstName).toBe('Ada')
    expect(c.lastName).toBe('Lovelace')
  })

  it('reads a comma-separated file whose header also contains a semicolon', () => {
    // The separator is decided by counting, and on a tie it must stay with the
    // comma: a `>=` here reads the whole header as one unmapped column and the
    // file imports as nothing.
    const csv = ['Display Name,Tags;old', 'Ada Lovelace,x'].join('\r\n')
    const [c] = parseThunderbirdCSV(csv)

    expect(c?.displayName).toBe('Ada Lovelace')
  })

  it('refuses a file with an unclosed quote instead of importing half of it', () => {
    // A truncated export otherwise comes in silently, with the contacts after
    // the break missing and nothing said.
    const csv = ['Display Name,Notes', 'Ada,"note that never ends'].join('\r\n')

    expect(() => parseThunderbirdCSV(csv)).toThrow(/unclosed quote/i)
  })

  it('ignores the elements of the categories column that are not strings', () => {
    const csv = ['Display Name,Categories', 'Ada,"[""Friends"",42,null]"'].join('\r\n')
    const [c] = parseThunderbirdCSV(csv)

    expect(c.categories).toEqual(['Friends'])
  })
})

describe('csvContactToVCard - the two injection guards (issue #156)', () => {
  const vcardOf = (csv: string): string =>
    csvContactToVCard(parseThunderbirdCSV(csv)[0], undefined, id).vcard

  it('sanitises the phone type, so a crafted cell cannot add a property', () => {
    // The comment above the sanitiser says this is what it is for. Deleting it
    // left the whole suite green.
    const csv = [
      'Display Name,Other Phones',
      'Ada,"[{""value"":""+34600111222"",""type"":""WORK\\r\\nX-EVIL:1""}]"'
    ].join('\r\n')
    const vcard = vcardOf(csv)

    // Asserted as a line, not as a substring: the sanitiser keeps `-`, so
    // `X-EVIL` survives inside the type text. What must not happen is it
    // becoming a property of its own.
    expect(vcard).not.toMatch(/^X-EVIL/m)
    expect(vcard.split('\r\n').filter((l) => l.startsWith('TEL'))).toHaveLength(1)
    expect(vcard).toContain('+34600111222')
  })

  it('escapes a newline inside a field, so a quoted multiline cell cannot either', () => {
    // CSV allows a field to span lines when quoted, so the input really can
    // carry a CRLF; unescaped it would end the NOTE line and start another
    // property.
    const csv = ['Display Name,Notes', 'Ada,"first line\r\nX-EVIL:1"'].join('\r\n')
    const vcard = vcardOf(csv)

    expect(vcard).not.toMatch(/^X-EVIL:1$/m)
    expect(vcard).toContain('NOTE:first line\\nX-EVIL:1')
  })

  it('folds a line of 76 octets, which is one too many', () => {
    // RFC 6350 §3.2 puts the limit at 75. Off by one it is not a round-trip
    // failure here but a line other clients may reject.
    const note = 'n'.repeat(76 - 'NOTE:'.length)
    const vcard = vcardOf(['Display Name,Notes', `Ada,${note}`].join('\r\n'))
    const noteLine = vcard.split('\r\n').find((l) => l.startsWith('NOTE:'))!

    expect(new TextEncoder().encode(noteLine).length).toBeLessThanOrEqual(75)
    expect(vcard).toContain('\r\n ')
  })
})
