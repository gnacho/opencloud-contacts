import type { ContactAddress } from '../types/contact'
import { newUid } from './uid'
import type { Translate } from './relationship-labels'

/**
 * Thunderbird CSV import (German + English column headers)
 */

interface TypedValue {
  value: string
  type?: string
}

export interface CsvContact {
  firstName: string
  lastName: string
  displayName: string
  nickname: string
  email1: string
  email2: string
  telWork: string
  telHome: string
  fax: string
  pager: string
  mobile: string
  homeStreet: string
  homeStreet2: string
  homeCity: string
  homeState: string
  homeZip: string
  homeCountry: string
  workStreet: string
  workStreet2: string
  workCity: string
  workState: string
  workZip: string
  workCountry: string
  title: string
  department: string
  organization: string
  website1: string
  website2: string
  birthYear: string
  birthMonth: string
  birthDay: string
  custom1: string
  custom2: string
  custom3: string
  custom4: string
  notes: string
  /** Extension column "Gruppen"/"Categories": JSON array of category names */
  categories?: string[]
  /** Extension column "Weitere Telefonnummern"/"Other Phones": JSON array of
   * phones whose type has no Thunderbird column (VOICE, …) */
  extraPhones?: TypedValue[]
  /** Extension columns "Weitere E-Mail-Adressen"/"Other Emails" and "Weitere
   * Webseiten"/"Other Web Pages": the entries after the second of each. */
  extraEmails?: TypedValue[]
  extraWebsites?: TypedValue[]
  /** Extension column "Weitere Adressen"/"Other Addresses": JSON array of the
   * contact's addresses, complete. Present only when the standard columns
   * cannot carry them whole - a post office box, a unit, or more addresses
   * than the two columns hold - and then it is the only source for them, so an
   * address is never split between the columns and this cell (#220). */
  otherAddresses?: ContactAddress[]
}

// Computed once - avoids recreating keys on every imported row. Only the
// plain string fields: categories/extraPhones/otherAddresses are parsed
// separately from the JSON extension columns.
/** The address components this app models, for reading the extension cell. */
const ADDRESS_KEYS = [
  'poBox',
  'extended',
  'street',
  'city',
  'region',
  'postalCode',
  'country',
  'type'
] as const

const CONTACT_KEYS = [
  'firstName',
  'lastName',
  'displayName',
  'nickname',
  'email1',
  'email2',
  'telWork',
  'telHome',
  'fax',
  'pager',
  'mobile',
  'homeStreet',
  'homeStreet2',
  'homeCity',
  'homeState',
  'homeZip',
  'homeCountry',
  'workStreet',
  'workStreet2',
  'workCity',
  'workState',
  'workZip',
  'workCountry',
  'title',
  'department',
  'organization',
  'website1',
  'website2',
  'birthYear',
  'birthMonth',
  'birthDay',
  'custom1',
  'custom2',
  'custom3',
  'custom4',
  'notes'
] satisfies readonly (keyof CsvContact)[]

// German and English Thunderbird column name → CsvContact field
const COLUMN_MAP: Record<string, keyof CsvContact> = {
  // German
  Vorname: 'firstName',
  Nachname: 'lastName',
  Anzeigename: 'displayName',
  Spitzname: 'nickname',
  'Primäre E-Mail-Adresse': 'email1',
  'Sekundäre E-Mail-Adresse': 'email2',
  'Tel. dienstlich': 'telWork',
  'Tel. privat': 'telHome',
  'Fax-Nummer': 'fax',
  'Pager-Nummer': 'pager',
  'Mobil-Tel.-Nr.': 'mobile',
  'Privat: Adresse': 'homeStreet',
  'Privat: Adresse 2': 'homeStreet2',
  'Privat: Ort': 'homeCity',
  'Privat: Bundesland': 'homeState',
  'Privat: PLZ': 'homeZip',
  'Privat: Land': 'homeCountry',
  'Dienstlich: Adresse': 'workStreet',
  'Dienstlich: Adresse 2': 'workStreet2',
  'Dienstlich: Ort': 'workCity',
  'Dienstlich: Bundesland': 'workState',
  'Dienstlich: PLZ': 'workZip',
  'Dienstlich: Land': 'workCountry',
  Arbeitstitel: 'title',
  Abteilung: 'department',
  Organisation: 'organization',
  'Webseite 1': 'website1',
  'Webseite 2': 'website2',
  Geburtsjahr: 'birthYear',
  Geburtsmonat: 'birthMonth',
  Geburtstag: 'birthDay',
  'Benutzerdef. 1': 'custom1',
  'Benutzerdef. 2': 'custom2',
  'Benutzerdef. 3': 'custom3',
  'Benutzerdef. 4': 'custom4',
  Notizen: 'notes',
  // Own extension columns (appended after the Thunderbird set; Thunderbird
  // ignores them, this importer maps them back)
  Gruppen: 'categories',
  Categories: 'categories',
  'Weitere Telefonnummern': 'extraPhones',
  'Other Phones': 'extraPhones',
  'Weitere E-Mail-Adressen': 'extraEmails',
  'Other Emails': 'extraEmails',
  'Weitere Webseiten': 'extraWebsites',
  'Other Web Pages': 'extraWebsites',
  'Weitere Adressen': 'otherAddresses',
  'Other Addresses': 'otherAddresses',
  // English
  'First Name': 'firstName',
  'Last Name': 'lastName',
  'Display Name': 'displayName',
  Nickname: 'nickname',
  'Primary Email': 'email1',
  'Secondary Email': 'email2',
  'Work Phone': 'telWork',
  'Home Phone': 'telHome',
  'Fax Number': 'fax',
  'Pager Number': 'pager',
  'Mobile Number': 'mobile',
  'Home Address': 'homeStreet',
  'Home Address 2': 'homeStreet2',
  'Home City': 'homeCity',
  'Home State': 'homeState',
  'Home ZipCode': 'homeZip',
  'Home Country': 'homeCountry',
  'Work Address': 'workStreet',
  'Work Address 2': 'workStreet2',
  'Work City': 'workCity',
  'Work State': 'workState',
  'Work ZipCode': 'workZip',
  'Work Country': 'workCountry',
  'Job Title': 'title',
  Department: 'department',
  Organization: 'organization',
  'Web Page 1': 'website1',
  'Web Page 2': 'website2',
  'Birth Year': 'birthYear',
  'Birth Month': 'birthMonth',
  'Birth Day': 'birthDay',
  'Custom 1': 'custom1',
  'Custom 2': 'custom2',
  'Custom 3': 'custom3',
  'Custom 4': 'custom4',
  Notes: 'notes'
}

/**
 * Strip UTF-8 BOM and surrounding whitespace from a header cell.
 *
 * The two halves overlap on purpose-ish: `trim()` already removes U+FEFF,
 * since ECMAScript counts it as whitespace (`'\uFEFF'.trim() === ''`). The
 * explicit strip is kept because it says what the input is - Thunderbird
 * writes a BOM - but it means neither half can be tested on its own, and a
 * mutation sweep that deletes either one stays green. What the tests do hold
 * down is the trimming itself, through a header padded with spaces.
 */
function normalizeHeader(s: string): string {
  return s.replace(/^\uFEFF/, '').trim()
}

/**
 * Detect whether a CSV header line uses ',' or ';' as separator.
 * Thunderbird on German locales exports with ';'.
 */
function detectSeparator(headerLine: string): ',' | ';' {
  const commas = (headerLine.match(/,/g) ?? []).length
  const semis = (headerLine.match(/;/g) ?? []).length
  return semis > commas ? ';' : ','
}

/** RFC 4180 compliant CSV parser - handles quoted multiline fields */
function parseCSV(text: string, separator: ',' | ';'): string[][] {
  const records: string[][] = []
  let fields: string[] = []
  let current = ''
  let inQuotes = false
  let i = 0

  while (i < text.length) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        current += '"'
        i += 2
        continue
      } else if (ch === '"') {
        inQuotes = false
      } else {
        current += ch
      }
    } else {
      if (ch === '"') {
        inQuotes = true
      } else if (ch === separator) {
        fields.push(current)
        current = ''
      } else if (ch === '\r' && text[i + 1] === '\n') {
        fields.push(current)
        records.push(fields)
        fields = []
        current = ''
        i += 2
        continue
      } else if (ch === '\n') {
        fields.push(current)
        records.push(fields)
        fields = []
        current = ''
      } else {
        current += ch
      }
    }
    i++
  }

  if (inQuotes) throw new Error('Malformed CSV: unclosed quote')

  fields.push(current)
  if (fields.some((f) => f.trim())) records.push(fields)

  return records
}

function emptyContact(): CsvContact {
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

export function parseThunderbirdCSV(csvText: string): CsvContact[] {
  // Detect separator from first non-empty line (before full parse)
  const firstLine = csvText.slice(0, csvText.search(/\r?\n/))
  const separator = detectSeparator(firstLine)
  const records = parseCSV(csvText, separator)
  if (records.length < 2) return []

  // Build header → column index map; strip BOM from first cell
  const header = records[0].map((h, i) => (i === 0 ? normalizeHeader(h) : h.trim()))
  const fieldIndex = new Map<keyof CsvContact, number>()
  for (let i = 0; i < header.length; i++) {
    const key = COLUMN_MAP[header[i]]
    if (key) fieldIndex.set(key, i)
  }

  // Strip the ' prefix our CSV export adds to formula-like values, both at the
  // start of a field and after ';'. The trigger set must match FORMULA_TRIGGER
  // in csv-exporter (= + - @ tab CR) or a tab-led value round-trips with a
  // stray apostrophe.
  const get = (cols: string[], key: keyof CsvContact): string =>
    (cols[fieldIndex.get(key) ?? -1] ?? '').trim().replace(/(^|;)'(?=[=+\-@\t\r])/g, '$1')

  const parseJsonCell = <T>(cell: string | undefined): T | undefined => {
    if (!cell) return undefined
    try {
      return JSON.parse(cell) as T
    } catch {
      return undefined
    }
  }

  const contacts: CsvContact[] = []
  for (let i = 1; i < records.length; i++) {
    const cols = records[i]
    const c = emptyContact()
    for (const key of CONTACT_KEYS) {
      c[key] = get(cols, key)
    }
    const categories = parseJsonCell<unknown>(cols[fieldIndex.get('categories') ?? -1])
    if (Array.isArray(categories)) {
      c.categories = categories.filter((x): x is string => typeof x === 'string')
    }
    for (const key of ['extraPhones', 'extraEmails', 'extraWebsites'] as const) {
      const entries = parseJsonCell<unknown>(cols[fieldIndex.get(key) ?? -1])
      if (!Array.isArray(entries)) continue
      c[key] = entries
        .filter(
          (p): p is { value: string; type?: unknown } =>
            typeof p === 'object' &&
            p !== null &&
            typeof (p as { value?: unknown }).value === 'string'
        )
        .map((p) => ({
          value: p.value,
          ...(typeof p.type === 'string' ? { type: p.type } : {})
        }))
    }
    // Only the components this app models, each one a string: the cell comes
    // out of a file somebody may have edited by hand, and whatever it says
    // ends up in a vCard property.
    const otherAddresses = parseJsonCell<unknown>(cols[fieldIndex.get('otherAddresses') ?? -1])
    if (Array.isArray(otherAddresses)) {
      const parsed = otherAddresses
        .filter((a): a is Record<string, unknown> => typeof a === 'object' && a !== null)
        .map((a) => {
          const out: ContactAddress = {}
          for (const key of ADDRESS_KEYS) {
            const v = a[key]
            if (typeof v === 'string' && v.trim()) out[key] = v
          }
          return out
        })
        // A `type` on its own is not an address, the same rule the editor and
        // the detail view go by.
        .filter((a) => ADDRESS_KEYS.some((k) => k !== 'type' && a[k]))
      if (parsed.length) c.otherAddresses = parsed
    }
    if (!c.email1 && !c.firstName && !c.lastName && !c.displayName && !c.organization) continue
    contacts.push(c)
  }
  return contacts
}

/**
 * Days in a month, so that a date that cannot exist is not written out as if
 * it could. A bare `d <= 31` let through the 31st of February.
 *
 * With no year, February gets 29: the 29th of February is somebody's birthday,
 * and a row that does not say which year cannot be told it was not a leap one.
 */
function daysInMonth(month: number, year?: number): number {
  if (month === 2) {
    if (year === undefined) return 29
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

function escapeVCard(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
}

/**
 * Fold long vCard lines at 75 *octets* (RFC 6350 §3.2).
 * Uses TextEncoder so multi-byte UTF-8 characters are counted correctly.
 */
function foldLine(line: string): string {
  const encoder = new TextEncoder()
  if (encoder.encode(line).length <= 75) return line

  const parts: string[] = []
  let start = 0
  let isFirst = true

  while (start < line.length) {
    const limit = isFirst ? 75 : 74 // continuation lines have a leading space byte
    let end = start
    let bytes = 0

    while (end < line.length) {
      const cp = line.codePointAt(end)!
      const step = cp > 0xffff ? 2 : 1
      const charBytes = encoder.encode(line.slice(end, end + step)).length
      if (bytes + charBytes > limit) break
      bytes += charBytes
      end += step
    }

    if (end === start) end = start + 1 // safety: single char wider than limit
    parts.push(line.slice(start, end))
    start = end
    isFirst = false
  }

  return parts.join('\r\n ')
}

export function csvContactToVCard(
  c: CsvContact,
  defaultCategory: string | undefined,
  $gettext: Translate
): { uid: string; vcard: string } {
  const uid = newUid()
  const out: string[] = ['BEGIN:VCARD', 'VERSION:3.0', `UID:${uid}`]
  const push = (line: string) => out.push(foldLine(line))

  const fn =
    c.displayName ||
    [c.firstName, c.lastName].filter(Boolean).join(' ') ||
    c.organization ||
    c.email1 ||
    $gettext('Unknown')
  push(`FN:${escapeVCard(fn)}`)
  push(`N:${escapeVCard(c.lastName)};${escapeVCard(c.firstName)};;;`)

  if (c.nickname) push(`NICKNAME:${escapeVCard(c.nickname)}`)

  if (c.email1) push(`EMAIL;TYPE=INTERNET:${escapeVCard(c.email1)}`)
  if (c.email2) push(`EMAIL;TYPE=INTERNET:${escapeVCard(c.email2)}`)

  if (c.mobile) push(`TEL;TYPE=CELL:${escapeVCard(c.mobile)}`)
  if (c.telWork) push(`TEL;TYPE=WORK:${escapeVCard(c.telWork)}`)
  if (c.telHome) push(`TEL;TYPE=HOME:${escapeVCard(c.telHome)}`)
  if (c.fax) push(`TEL;TYPE=FAX:${escapeVCard(c.fax)}`)
  if (c.pager) push(`TEL;TYPE=PAGER:${escapeVCard(c.pager)}`)

  // Entries without a Thunderbird column, carried in the extension ones. The
  // type is sanitised like the vCard builder does, so a crafted value cannot
  // inject a property line.
  const pushTyped = (prop: string, entries: TypedValue[] = []) => {
    for (const p of entries) {
      if (!p.value) continue
      const type = p.type?.replace(/[^A-Za-z0-9,_-]/g, '') ?? ''
      push(`${prop}${type ? `;TYPE=${type}` : ''}:${escapeVCard(p.value)}`)
    }
  }
  pushTyped('EMAIL', c.extraEmails)
  pushTyped('TEL', c.extraPhones)

  if (c.organization || c.department) {
    push(`ORG:${escapeVCard(c.organization)};${escapeVCard(c.department)}`)
  }
  if (c.title) push(`TITLE:${escapeVCard(c.title)}`)

  // The extension cell, when there is one, is the complete set of addresses:
  // the exporter only writes it when the columns cannot carry them whole, and
  // then it writes all of them, so reading both would duplicate every address
  // that does fit (#220).
  if (c.otherAddresses?.length) {
    for (const a of c.otherAddresses) {
      const type = a.type?.trim()
      push(
        `ADR${type ? `;TYPE=${escapeVCard(type)}` : ''}:${escapeVCard(a.poBox ?? '')};${escapeVCard(
          a.extended ?? ''
        )};${escapeVCard(a.street ?? '')};${escapeVCard(a.city ?? '')};${escapeVCard(
          a.region ?? ''
        )};${escapeVCard(a.postalCode ?? '')};${escapeVCard(a.country ?? '')}`
      )
    }
  } else if (
    c.homeStreet ||
    c.homeStreet2 ||
    c.homeCity ||
    c.homeState ||
    c.homeZip ||
    c.homeCountry
  ) {
    const street = escapeVCard([c.homeStreet, c.homeStreet2].filter(Boolean).join('\n'))
    push(
      `ADR;TYPE=HOME:;;${street};${escapeVCard(c.homeCity)};${escapeVCard(c.homeState)};${escapeVCard(c.homeZip)};${escapeVCard(c.homeCountry)}`
    )
  }

  if (
    !c.otherAddresses?.length &&
    (c.workStreet || c.workStreet2 || c.workCity || c.workState || c.workZip || c.workCountry)
  ) {
    const street = escapeVCard([c.workStreet, c.workStreet2].filter(Boolean).join('\n'))
    push(
      `ADR;TYPE=WORK:;;${street};${escapeVCard(c.workCity)};${escapeVCard(c.workState)};${escapeVCard(c.workZip)};${escapeVCard(c.workCountry)}`
    )
  }

  // An empty year means the year is unknown; a year that is present but not
  // four digits means the row is wrong, and a wrong row gets no date at all.
  // The difference matters: `birthYear` of `1990\r\nX-EVIL:1` must not be read
  // as "no year given" and quietly turned into a birthday.
  const yearIsUsable = c.birthYear === '' || /^\d{4}$/.test(c.birthYear)
  if (c.birthMonth && c.birthDay && yearIsUsable) {
    const m = Number(c.birthMonth)
    const d = Number(c.birthDay)
    const hasYear = c.birthYear !== ''
    const year = hasYear ? Number(c.birthYear) : undefined
    if (m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(m, year)) {
      const md = `${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`
      // A row with a month and a day and no year is a birthday whose year is
      // unknown, not a broken row: `--MMDD` is what this app's own vCard
      // builder writes for one, and what its parser reads back. Requiring a
      // four-digit year dropped the date instead.
      push(`BDAY:${hasYear ? `${c.birthYear}${md}` : `--${md}`}`)
    }
  }

  if (c.website1) push(`URL:${escapeVCard(c.website1)}`)
  if (c.website2) push(`URL:${escapeVCard(c.website2)}`)
  pushTyped('URL', c.extraWebsites)

  if (c.custom1) push(`X-CUSTOM1:${escapeVCard(c.custom1)}`)
  if (c.custom2) push(`X-CUSTOM2:${escapeVCard(c.custom2)}`)
  if (c.custom3) push(`X-CUSTOM3:${escapeVCard(c.custom3)}`)
  if (c.custom4) push(`X-CUSTOM4:${escapeVCard(c.custom4)}`)

  // Categories carried in the "Gruppen" extension column win over the import
  // default category; the default applies only when the row has none.
  const categories = c.categories?.length ? c.categories : defaultCategory ? [defaultCategory] : []
  if (categories.length) push(`CATEGORIES:${categories.map(escapeVCard).join(',')}`)

  if (c.notes) push(`NOTE:${escapeVCard(c.notes)}`)

  out.push('END:VCARD')
  return { uid, vcard: out.join('\r\n') }
}
