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
