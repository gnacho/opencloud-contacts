/**
 * Exports contacts as a Thunderbird-compatible CSV file.
 * Column order and headers match the German Thunderbird export format
 * so the file can be re-imported without field mapping issues. Extension
 * columns ("Gruppen" and the "Weitere ..." ones) are appended after the
 * Thunderbird set: Thunderbird ignores them, and this app's importer maps
 * them back, so what has no Thunderbird column survives a round-trip. The photo is not exportable to CSV (no column can
 * carry binary data sanely); the vCard remains the lossless format.
 *
 * The header strings are a FILE FORMAT, not UI: Thunderbird keys on these
 * exact German words to map columns when it re-imports the file, so they are
 * intentionally left untranslated (the app's own UI is localised, the file it
 * writes is not). Translating "Vorname" would break the round-trip with a
 * German Thunderbird install and buys nothing for a Spanish one, which is why
 * the i18n parity gate must never flag them.
 */

import type { Contact } from '../types/contact'
import type { ContactAddress } from '../types/contact'

const HEADERS = [
  'Vorname',
  'Nachname',
  'Anzeigename',
  'Spitzname',
  'Primäre E-Mail-Adresse',
  'Sekundäre E-Mail-Adresse',
  'Messenger-Name',
  'Tel. dienstlich',
  'Tel. privat',
  'Fax-Nummer',
  'Pager-Nummer',
  'Mobil-Tel.-Nr.',
  'Privat: Adresse',
  'Privat: Adresse 2',
  'Privat: Ort',
  'Privat: Bundesland',
  'Privat: PLZ',
  'Privat: Land',
  'Dienstlich: Adresse',
  'Dienstlich: Adresse 2',
  'Dienstlich: Ort',
  'Dienstlich: Bundesland',
  'Dienstlich: PLZ',
  'Dienstlich: Land',
  'Arbeitstitel',
  'Abteilung',
  'Organisation',
  'Webseite 1',
  'Webseite 2',
  'Geburtsjahr',
  'Geburtsmonat',
  'Geburtstag',
  'Benutzerdef. 1',
  'Benutzerdef. 2',
  'Benutzerdef. 3',
  'Benutzerdef. 4',
  'Notizen',
  'Gruppen',
  'Weitere Telefonnummern',
  'Weitere E-Mail-Adressen',
  'Weitere Webseiten',
  'Weitere Adressen'
]

// Cells starting with these characters are evaluated as formulas by
// spreadsheet apps (CSV injection, e.g. =HYPERLINK(...) or DDE payloads).
const FORMULA_TRIGGER = /^[=+\-@\t\r]/
// Plain numbers such as "+49 30 1234" cannot call functions and must stay
// intact so phone numbers survive a re-import unchanged.
const PLAIN_NUMBER = /^[+-]?[\d\s()./-]+$/

/**
 * Prefix formula-like values with ' so spreadsheets treat them as text.
 * Applied per ';'-separated segment as well: Excel in German and other
 * European locales splits CSV on ';' regardless of our ',' delimiter, so
 * "x;=HYPERLINK(...)" would otherwise land in its own formula cell.
 * The importer strips these apostrophes again (see csv-importer).
 */
export function neutralizeFormula(value: string): string {
  return value
    .split(';')
    .map((seg) => (FORMULA_TRIGGER.test(seg) && !PLAIN_NUMBER.test(seg) ? `'${seg}` : seg))
    .join(';')
}

function csvField(rawValue: string): string {
  const value = neutralizeFormula(rawValue)
  // Quote fields that contain comma, newline or double-quote
  if (value.includes('"') || value.includes(',') || value.includes('\n') || value.includes('\r')) {
    return '"' + value.replace(/"/g, '""') + '"'
  }
  return value
}

// Extension columns carry JSON (categories, extra phones). Always quoted:
// JSON contains '"' and ',', and a ';' inside a category would otherwise
// break re-imports of exports read with ';' as the delimiter.
function csvJsonField(value: unknown): string {
  return '"' + JSON.stringify(value).replace(/"/g, '""') + '"'
}

function parseBirthday(bday?: string): { year: string; month: string; day: string } {
  if (!bday) return { year: '', month: '', day: '' }
  const b = bday.replace(/-/g, '')
  if (b.length === 8) {
    return {
      year: b.slice(0, 4),
      month: String(parseInt(b.slice(4, 6), 10)),
      day: String(parseInt(b.slice(6, 8), 10))
    }
  }
  // A birthday whose year is unknown, which this app stores and displays:
  // `vcard-builder` writes `--MMDD`, the parser reads it back and `prm-format`
  // renders it. It used to leave all three cells empty, so exporting a contact
  // whose birthday is "10 December, year unknown" simply dropped the date -
  // and a CSV export is the way out of here, a backup or a move elsewhere.
  //
  // The three columns are separate, so an empty year beside a filled month and
  // day is exactly the shape a yearless birthday has in this layout.
  const yearless = /^--(\d{2})-?(\d{2})$/.exec(bday)
  if (yearless) {
    return { year: '', month: String(Number(yearless[1])), day: String(Number(yearless[2])) }
  }
  return { year: '', month: '', day: '' }
}

function phoneByType(phones: Contact['phones'], used: Set<number>, ...types: string[]): string {
  const t = types.map((t) => t.toUpperCase())
  const idx = phones.findIndex(
    (p, i) => !used.has(i) && p.type && t.some((x) => p.type!.toUpperCase().includes(x))
  )
  if (idx === -1) return ''
  used.add(idx)
  return phones[idx].value
}

/** Split a street field into [street1, street2] on newline (as stored by the importer). */
function splitStreet(street?: string): [string, string] {
  if (!street) return ['', '']
  const idx = street.search(/\r?\n/)
  if (idx === -1) return [street, '']
  return [street.slice(0, idx), street.slice(idx).replace(/^\r?\n/, '')]
}

/**
 * Whether the standard columns can carry these addresses without losing one.
 *
 * They cannot when there is a post office box or a unit, which have no column
 * in this format, or more than one HOME, more than one WORK, or an address of
 * any other type: `addrByType` finds the first of each and nothing else, so a
 * third address was not exported at all (#220).
 */
function addressesFitColumns(addresses: ContactAddress[]): boolean {
  let home = 0
  let work = 0
  for (const a of addresses) {
    if (a.poBox?.trim() || a.extended?.trim()) return false
    const types = (a.type ?? '')
      .toUpperCase()
      .split(/[,;]/)
      .map((t) => t.trim())
    if (types.includes('HOME')) home++
    else if (types.includes('WORK')) work++
    else return false
  }
  return home <= 1 && work <= 1
}

function addrByType(addresses: Contact['addresses'], type: string) {
  const t = type.toUpperCase()
  return addresses.find((a) =>
    a.type
      ?.toUpperCase()
      .split(/[,;]/)
      .map((s) => s.trim())
      .includes(t)
  )
}

function contactToRow(c: Contact): string[] {
  const home = addrByType(c.addresses, 'HOME') ?? {}
  const work = addrByType(c.addresses, 'WORK') ?? {}
  const bday = parseBirthday(c.birthday)

  const email1 = c.emails[0]?.value ?? ''
  const email2 = c.emails[1]?.value ?? ''

  const usedPhones = new Set<number>()
  const telWork = phoneByType(c.phones, usedPhones, 'WORK')
  const telHome = phoneByType(c.phones, usedPhones, 'HOME')
  const fax = phoneByType(c.phones, usedPhones, 'FAX')
  const pager = phoneByType(c.phones, usedPhones, 'PAGER')
  const mobile = phoneByType(c.phones, usedPhones, 'CELL', 'MOBILE')
  // Phones without a Thunderbird column (VOICE, …) ride in the extension
  // column so a round-trip does not drop them.
  const typed = (p: { value: string; type?: string }) => ({
    value: p.value,
    ...(p.type ? { type: p.type } : {})
  })
  const extraPhones = c.phones.filter((_, i) => !usedPhones.has(i)).map(typed)

  const standardCells = [
    c.firstName ?? '',
    c.lastName ?? '',
    c.displayName,
    c.nickname ?? '',
    email1,
    email2,
    '', // Messenger-Name - not stored
    telWork,
    telHome,
    fax,
    pager,
    mobile,
    splitStreet((home as any).street)[0],
    splitStreet((home as any).street)[1],
    (home as any).city ?? '',
    (home as any).region ?? '',
    (home as any).postalCode ?? '',
    (home as any).country ?? '',
    splitStreet((work as any).street)[0],
    splitStreet((work as any).street)[1],
    (work as any).city ?? '',
    (work as any).region ?? '',
    (work as any).postalCode ?? '',
    (work as any).country ?? '',
    c.title ?? '',
    c.department ?? '',
    c.organization ?? '',
    c.websites?.[0]?.value ?? '',
    c.websites?.[1]?.value ?? '',
    bday.year,
    bday.month,
    bday.day,
    c.custom1 ?? '',
    c.custom2 ?? '',
    c.custom3 ?? '',
    c.custom4 ?? '',
    c.note ?? ''
  ]

  // Standard cells go through csvField; the extension cells are pre-formatted
  // JSON (always quoted) and must not be escaped a second time.
  return [
    ...standardCells.map(csvField),
    csvJsonField(c.categories ?? []),
    csvJsonField(extraPhones),
    csvJsonField(c.emails.slice(2).map(typed)),
    csvJsonField((c.websites ?? []).slice(2).map(typed)),
    // All of them or none: when the columns cannot carry an address whole,
    // this cell is the complete set and the importer reads it instead of the
    // columns, so there is never half an address in each place. A plain
    // Thunderbird export has no such cell and is read from the columns as
    // before.
    csvJsonField(addressesFitColumns(c.addresses) ? [] : c.addresses)
  ]
}

export function exportContactsToCSV(contacts: Contact[]): string {
  const rows: string[] = [
    HEADERS.map(csvField).join(','),
    ...contacts.map((c) => contactToRow(c).join(','))
  ]
  return rows.join('\r\n')
}
