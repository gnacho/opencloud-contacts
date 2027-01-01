import { describe, it, expect } from 'vitest'
import type { Contact } from '../types/contact'
import { exportContactsToCSV, neutralizeFormula } from './csv-exporter'
import { parseThunderbirdCSV, csvContactToVCard } from './csv-importer'

/** Identity translate, so the tests assert the English source strings. */
const id = (msgid: string): string => msgid

function makeContact(overrides: Partial<Contact> = {}): Contact {
  return {
    uid: 'contact-1',
    displayName: 'Jane Doe',
    emails: [],
    phones: [],
    addresses: [],
    raw: '',
    ...overrides
  }
}

describe('neutralizeFormula', () => {
  it('prefixes formula-like values', () => {
    expect(neutralizeFormula('=HYPERLINK("https://evil")')).toBe(`'=HYPERLINK("https://evil")`)
    expect(neutralizeFormula('+SUM(A1)')).toBe(`'+SUM(A1)`)
    expect(neutralizeFormula("-2+3+cmd|' /C calc'!A0")).toBe(`'-2+3+cmd|' /C calc'!A0`)
    expect(neutralizeFormula('@SUM(A1)')).toBe(`'@SUM(A1)`)
    expect(neutralizeFormula('\t=1')).toBe(`'\t=1`)
  })

  it('leaves plain numbers and ordinary text unchanged', () => {
    expect(neutralizeFormula('+49 (0)30 123-456')).toBe('+49 (0)30 123-456')
    expect(neutralizeFormula('-1.5')).toBe('-1.5')
    expect(neutralizeFormula('Jane Doe')).toBe('Jane Doe')
    expect(neutralizeFormula('')).toBe('')
  })

  it('neutralizes formulas after ";" for spreadsheets using ";" as delimiter', () => {
    expect(neutralizeFormula('x;=HYPERLINK("https://evil")')).toBe(`x;'=HYPERLINK("https://evil")`)
    expect(neutralizeFormula("x;=cmd|' /C calc'!A0")).toBe(`x;'=cmd|' /C calc'!A0`)
    expect(neutralizeFormula('a;@SUM(A1);b')).toBe(`a;'@SUM(A1);b`)
    // plain numbers and ordinary text after ';' stay intact
    expect(neutralizeFormula('Tel;+49 30 1234')).toBe('Tel;+49 30 1234')
    expect(neutralizeFormula('a;b;c')).toBe('a;b;c')
  })
})

describe('exportContactsToCSV', () => {
  it('neutralizes formulas and round-trips through the importer', () => {
    const csv = exportContactsToCSV([
      makeContact({
        displayName: '=HYPERLINK("https://evil";"Klick")',
        phones: [{ value: '+49 30 1234', type: 'CELL' }]
      })
    ])
    expect(csv).toContain(`"'=HYPERLINK(""https://evil"";""Klick"")"`)
    expect(csv).toContain(',+49 30 1234,')

    const [imported] = parseThunderbirdCSV(csv)
    expect(imported.displayName).toBe('=HYPERLINK("https://evil";"Klick")')
    expect(imported.mobile).toBe('+49 30 1234')
  })

  it('round-trips formulas hidden behind ";" through the importer', () => {
    const note = 'Notiz;=HYPERLINK("https://evil")'
    const csv = exportContactsToCSV([makeContact({ note })])
    expect(csv).toContain(`Notiz;'=HYPERLINK(""https://evil"")`)

    const [imported] = parseThunderbirdCSV(csv)
    expect(imported.notes).toBe(note)
  })
})

describe('export/import round-trip fidelity', () => {
  it('round-trips a tab-led formula value through the importer', () => {
    const csv = exportContactsToCSV([makeContact({ note: '\t=1+1' })])
    const [imported] = parseThunderbirdCSV(csv)
    expect(imported.notes).toBe('\t=1+1')
  })

  it('documents the apostrophe-before-trigger ambiguity as a known loss', () => {
    // neutralizeFormula escapes a leading formula trigger with a ' prefix, so
    // a value that itself starts with '= cannot be told apart from an escaped
    // one on re-import; the apostrophe is lost by design.
    const [imported] = parseThunderbirdCSV(exportContactsToCSV([makeContact({ note: `'=title` })]))
    expect(imported.notes).toBe('=title')
  })

  it('round-trips categories through the extension column', () => {
    const csv = exportContactsToCSV([makeContact({ categories: ['Familie', 'VIP;X'] })])
    const [imported] = parseThunderbirdCSV(csv)
    expect(imported.categories).toEqual(['Familie', 'VIP;X'])
  })

  it('round-trips phones of types the Thunderbird columns do not know', () => {
    const csv = exportContactsToCSV([
      makeContact({
        phones: [
          { value: '+49 30 1', type: 'VOICE' },
          { value: '12345', type: 'X-UNKNOWN' },
          { value: '+34 600', type: 'CELL' }
        ]
      })
    ])
    const [imported] = parseThunderbirdCSV(csv)
    expect(imported.mobile).toBe('+34 600')
    expect(imported.extraPhones).toEqual([
      { value: '+49 30 1', type: 'VOICE' },
      { value: '12345', type: 'X-UNKNOWN' }
    ])
  })
})

describe('a birthday whose year is unknown (issue #155)', () => {
  it('round-trips through the CSV instead of vanishing', () => {
    // `--MMDD` is what this app's own vCard builder writes for a yearless
    // birthday and what its parser reads back, so losing it on export loses a
    // date the app otherwise keeps. A CSV export is the way out of here.
    const csv = exportContactsToCSV([makeContact({ birthday: '--1210' })])
    const [imported] = parseThunderbirdCSV(csv)

    expect(imported.birthYear).toBe('')
    expect(imported.birthMonth).toBe('12')
    expect(imported.birthDay).toBe('10')
    expect(csvContactToVCard(imported, undefined, id).vcard).toContain('BDAY:--1210')
  })

  it('still round-trips a full date', () => {
    const csv = exportContactsToCSV([makeContact({ birthday: '1815-12-10' })])
    const [imported] = parseThunderbirdCSV(csv)

    expect(imported.birthYear).toBe('1815')
    expect(csvContactToVCard(imported, undefined, id).vcard).toContain('BDAY:18151210')
  })

  it('accepts the dashed yearless form the parser also allows', () => {
    const csv = exportContactsToCSV([makeContact({ birthday: '--12-10' })])
    const [imported] = parseThunderbirdCSV(csv)

    expect(imported.birthMonth).toBe('12')
    expect(imported.birthDay).toBe('10')
  })

  it('leaves the cells empty for something that is not a date at all', () => {
    const csv = exportContactsToCSV([makeContact({ birthday: 'sometime in spring' })])
    const [imported] = parseThunderbirdCSV(csv)

    expect(imported.birthMonth).toBe('')
    expect(imported.birthDay).toBe('')
  })
})

describe('addresses the Thunderbird columns cannot carry (issue #220)', () => {
  /** The ADR lines of the vCard the importer builds, in order. */
  function adrOf(csv: string): string[] {
    const [imported] = parseThunderbirdCSV(csv)
    return csvContactToVCard(imported, undefined, id)
      .vcard.split(/\r?\n/)
      .filter((line) => line.startsWith('ADR'))
  }

  it('round-trips a post office box and a flat number', () => {
    // Neither has a column in this format, and `Home Address 2` is taken by
    // the second line of the street, so they used to be dropped in silence.
    const csv = exportContactsToCSV([
      makeContact({
        addresses: [
          { poBox: 'Apartado 42', city: 'Madrid', type: 'HOME' },
          { street: 'Calle Mayor 1', extended: '3º B', city: 'Madrid', type: 'WORK' }
        ]
      })
    ])

    expect(csv).toContain('Apartado 42')
    expect(adrOf(csv)).toEqual([
      'ADR;TYPE=HOME:Apartado 42;;;Madrid;;;',
      'ADR;TYPE=WORK:;3º B;Calle Mayor 1;Madrid;;;'
    ])
  })

  it('round-trips the addresses past the first HOME and the first WORK', () => {
    // `addrByType` finds the first of each: a third address was not exported
    // at all, whatever it said.
    const csv = exportContactsToCSV([
      makeContact({
        addresses: [
          { street: 'Calle Mayor 1', city: 'Madrid', type: 'HOME' },
          { street: 'Gran Vía 2', city: 'Madrid', type: 'HOME' },
          { street: 'Playa 3', city: 'Cádiz', type: 'OTHER' }
        ]
      })
    ])

    expect(adrOf(csv)).toEqual([
      'ADR;TYPE=HOME:;;Calle Mayor 1;Madrid;;;',
      'ADR;TYPE=HOME:;;Gran Vía 2;Madrid;;;',
      'ADR;TYPE=OTHER:;;Playa 3;Cádiz;;;'
    ])
  })

  // The three cases below are deliberately one cause each. The first drafts
  // put a PO box, a third address and an unknown type in the same contact, so
  // each rule was killed by the effect of another and three mutants that
  // disabled a rule on its own survived.

  it('round-trips a unit on a card with no post office box', () => {
    const csv = exportContactsToCSV([
      makeContact({ addresses: [{ street: 'Calle Mayor 1', extended: '3º B', type: 'WORK' }] })
    ])

    expect(adrOf(csv)).toEqual(['ADR;TYPE=WORK:;3º B;Calle Mayor 1;;;;'])
  })

  it('round-trips two addresses of the same type', () => {
    // One column set per type: the second HOME had nowhere to go.
    const csv = exportContactsToCSV([
      makeContact({
        addresses: [
          { street: 'Calle Mayor 1', type: 'HOME' },
          { street: 'Gran Vía 2', type: 'HOME' }
        ]
      })
    ])

    expect(adrOf(csv)).toEqual([
      'ADR;TYPE=HOME:;;Calle Mayor 1;;;;',
      'ADR;TYPE=HOME:;;Gran Vía 2;;;;'
    ])
  })

  it('round-trips an address whose type has no columns at all', () => {
    const csv = exportContactsToCSV([
      makeContact({ addresses: [{ street: 'Playa 3', city: 'Cádiz', type: 'OTHER' }] })
    ])

    expect(adrOf(csv)).toEqual(['ADR;TYPE=OTHER:;;Playa 3;Cádiz;;;'])
  })

  it('leaves the extension cell empty when the columns can carry them', () => {
    // Otherwise every export would repeat every address, and a file read by
    // Thunderbird would carry a column it has no use for.
    const csv = exportContactsToCSV([
      makeContact({
        addresses: [
          { street: 'Calle Mayor 1', city: 'Madrid', postalCode: '28001', type: 'HOME' },
          { street: 'Gran Vía 2', city: 'Madrid', type: 'WORK' }
        ]
      })
    ])

    expect(csv.split(/\r?\n/)[1].endsWith('"[]"')).toBe(true)
    expect(adrOf(csv)).toEqual([
      'ADR;TYPE=HOME:;;Calle Mayor 1;Madrid;;28001;',
      'ADR;TYPE=WORK:;;Gran Vía 2;Madrid;;;'
    ])
  })

  it('reads the extension cell instead of the columns, not both', () => {
    const csv = exportContactsToCSV([
      makeContact({
        addresses: [
          { poBox: 'Apartado 42', type: 'HOME' },
          { street: 'Gran Vía 2', city: 'Madrid', type: 'WORK' }
        ]
      })
    ])

    // The WORK address is in the columns as well, because a file opened in
    // Thunderbird has to show it. Reading both would import it twice.
    expect(csv).toContain('Gran Vía 2')
    expect(adrOf(csv)).toHaveLength(2)
  })

  it('ignores anything in that cell that is not an address', () => {
    const header = exportContactsToCSV([makeContact()]).split(/\r?\n/)[0]
    const cells = header.split(',').map(() => '')
    cells[2] = 'Ana'
    cells[cells.length - 1] =
      '"[{""street"":42},{""type"":""HOME""},null,{""street"":""Calle Mayor 1"",""evil"":""X-EVIL:1""}]"'
    const csv = [header, cells.join(',')].join('\r\n')

    // A hand-edited file reaches a vCard property: a number, an address with
    // only a type, and a key this app does not model are all dropped.
    expect(adrOf(csv)).toEqual(['ADR:;;Calle Mayor 1;;;;'])
  })
})

describe('more emails and websites than the columns hold', () => {
  it('come back from an import with their type', () => {
    const csv = exportContactsToCSV([
      makeContact({
        emails: [
          { value: 'a@example.org' },
          { value: 'b@example.org' },
          { value: 'c@example.org', type: 'WORK' }
        ],
        websites: [
          { value: 'https://1.example' },
          { value: 'https://2.example' },
          { value: 'https://3.example' }
        ]
      })
    ])
    const { vcard } = csvContactToVCard(parseThunderbirdCSV(csv)[0], undefined, (s) => s)
    expect(vcard.split('\r\n').filter((l) => /^(EMAIL|URL)/.test(l))).toEqual([
      'EMAIL;TYPE=INTERNET:a@example.org',
      'EMAIL;TYPE=INTERNET:b@example.org',
      'EMAIL;TYPE=WORK:c@example.org',
      'URL:https://1.example',
      'URL:https://2.example',
      'URL:https://3.example'
    ])
  })
})
