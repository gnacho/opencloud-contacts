import type {
  Contact,
  ContactAddress,
  ContactEmail,
  ContactPhone,
  ContactWebsite
} from '../types/contact'

const QUOTED_PRINTABLE_LINE = /^[^:]*;(?:ENCODING=)?"?QUOTED-PRINTABLE"?[;:]/i

/**
 * Splits a card into its logical lines: a continuation line starts with a space
 * or tab, and a quoted-printable value goes on after a trailing "=" (RFC 2045
 * §6.7). That second rule is for the lines that say they are quoted-printable:
 * anywhere else the "=" belongs to the value, as base64 padding or as part of a
 * URL that was folded right after it.
 */
function unfold(raw: string): string[] {
  const lines: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const last = lines.length - 1
    const previous = lines[last] ?? ''
    if (
      previous.endsWith('=') &&
      QUOTED_PRINTABLE_LINE.test(previous) &&
      !/^END:VCARD/i.test(line)
    ) {
      lines[last] = previous.slice(0, -1) + line.replace(/^[ \t]/, '')
    } else if (last >= 0 && /^[ \t]/.test(line)) {
      lines[last] = previous + line.slice(1)
    } else {
      lines.push(line)
    }
  }
  return lines
}

/**
 * Unescape vCard text values (RFC 6350 §3.4).
 * Single-pass so \\n → \n and \\\\ → \\ are handled correctly.
 */
function unescapeVCard(value: string): string {
  return value.replace(/\\(\\|n|N|,|;)/g, (_, c) => {
    if (c === 'n' || c === 'N') return '\n'
    if (c === ',') return ','
    if (c === ';') return ';'
    if (c === '\\') return '\\'
    return c
  })
}

/**
 * Split a vCard list value on a delimiter char that is NOT escaped.
 * Used for ';' (structured values) and ',' (CATEGORIES).
 */
function splitOnUnescaped(value: string, delimiter: string): string[] {
  const parts: string[] = []
  let current = ''
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\' && i + 1 < value.length) {
      current += value[i] + value[i + 1]
      i++
    } else if (value[i] === delimiter) {
      parts.push(current)
      current = ''
    } else {
      current += value[i]
    }
  }
  parts.push(current)
  return parts
}

/**
 * Split a vCard structured value on ';' that are NOT escaped (i.e. not preceded by \).
 * Example: "Doe\\;Smith;Jane" → ["Doe\\;Smith", "Jane"]
 * Each component is then passed through unescapeVCard by the caller.
 */
function splitStructured(value: string): string[] {
  return splitOnUnescaped(value, ';')
}

/** Split on a delimiter outside double quotes (RFC 6350 §3.3). */
function splitOnUnquoted(text: string, delimiter: string): string[] {
  const parts = ['']
  let quoted = false
  for (const ch of text) {
    if (ch === '"') quoted = !quoted
    if (ch === delimiter && !quoted) parts.push('')
    else parts[parts.length - 1] += ch
  }
  return parts
}

/** Where the value starts: the first ':' that is not inside a quoted parameter. */
function valueColon(line: string): number {
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted
    else if (line[i] === ':' && !quoted) return i
  }
  // A quote that never closes: better the first ':' than no value at all.
  return line.indexOf(':')
}

interface ParsedLine {
  name: string
  group?: string
  params: Record<string, string>
  value: string
}

/**
 * Splits a vCard property line into name+params and value.
 * Example: "EMAIL;TYPE=INTERNET,WORK:foo@bar.com"
 *   → { name: "EMAIL", params: { TYPE: "INTERNET,WORK" }, value: "foo@bar.com" }
 */
function parseLine(line: string): ParsedLine {
  const colonIdx = valueColon(line)
  if (colonIdx === -1) return { name: line, params: {}, value: '' }

  const namePart = line.substring(0, colonIdx)
  const value = line.substring(colonIdx + 1)

  const segments = splitOnUnquoted(namePart, ';')
  // RFC 6350 §3.3 allows a group prefix ("item1.TEL", "AppleMail.EMAIL"): it is
  // part of the property name, not of the value. Apple clients use one group per
  // data line. Without stripping it, "ITEM1.TEL" matches no case below and the
  // line is dropped - and because the field never reaches the contact, saving
  // afterwards erases it from the server as well. It is returned apart because
  // it is what ties "item1.X-ABLabel" to its entry.
  const rawName = segments[0]
  const lastDot = rawName.lastIndexOf('.')
  const name = (lastDot === -1 ? rawName : rawName.substring(lastDot + 1)).toUpperCase()
  const group = lastDot > 0 ? rawName.substring(0, lastDot) : undefined
  const params: Record<string, string> = {}

  for (let i = 1; i < segments.length; i++) {
    const eqIdx = segments[i].indexOf('=')
    if (eqIdx === -1) {
      // Bare flag: e.g. EMAIL;WORK;INTERNET:... - store as key with empty value
      params[segments[i].toUpperCase()] = ''
    } else {
      const key = segments[i].substring(0, eqIdx).toUpperCase()
      // The quotes are how the value was written, and the builder adds them back
      // when it needs them.
      const value = segments[i].substring(eqIdx + 1).replace(/"/g, '')
      // Repeated parameters are a list, not an overwrite: "TEL;type=CELL;type=pref"
      // must keep BOTH values (vCard 4.0 §5.4 allows comma-separated parameter
      // values). Keeping only the last one used to turn "CELL,pref" into "pref",
      // so an iPhone mobile was labelled "pref" and lost its type on save.
      params[key] = key in params ? `${params[key]},${value}` : value
    }
  }

  return { name, group, params, value }
}

/**
 * Resolve type string from params.
 * Handles both TYPE=WORK and bare flags (EMAIL;WORK;INTERNET:...).
 * Non-type param keys (ENCODING, CHARSET, VALUE, LANGUAGE, LABEL, ...) are
 * excluded: only known type tokens win, so an unknown parameter never leaks
 * into the visible type (issue #49).
 */
// PREF marks the preferred entry (RFC 6350 §5.4); it is a hint, not a type.
// It must not win over the real type, so it is filtered out of the result.
const PREF_KEY = 'PREF'

/**
 * Whether this property is the preferred one.
 *
 * Three spellings reach here and all three mean the same thing: `TYPE=PREF` in
 * a list (3.0), a bare `PREF` flag, and `PREF=1` (4.0, where the number is a
 * ranking). The flag is read separately from the type so it cannot be mistaken
 * for one, and written back separately for the same reason.
 */
function isPreferred(params: Record<string, string>): boolean {
  if (params['TYPE']?.split(',').some((t) => t.trim().toUpperCase() === PREF_KEY)) return true
  return Object.keys(params).some((k) => k.toUpperCase() === PREF_KEY)
}

// Bare-flag type tokens we recognize (EMAIL;INTERNET;WORK, TEL;CELL, ADR;HOME).
// Any other parameter key (LABEL=, MEDIATYPE=, ALTID=, SORT-AS=, PID=, ...) is
// metadata or an unknown parameter and must not be shown as the value type.
const KNOWN_TYPES = new Set([
  'HOME',
  'WORK',
  'CELL',
  'VOICE',
  'FAX',
  'VIDEO',
  'PAGER',
  'TEXT',
  'TEXTPHONE',
  'MSG',
  'BBS',
  'MODEM',
  'CAR',
  'ISDN',
  'PCS',
  'MAIN',
  'OTHER',
  'INTERNET',
  'X400',
  'DOM',
  'INTL',
  'POSTAL',
  'PARCEL'
])

function resolveType(params: Record<string, string>): string | undefined {
  // "TYPE=CELL,pref" (single list) and "type=CELL;type=pref" (now merged into a
  // list by parseLine) both surface here; drop PREF and keep the meaningful part.
  // Trimmed before anything is decided about a token: `isPreferred` already
  // trims, and without the same treatment here the two disagree on the same
  // parameter. `TYPE=CELL, PREF` kept PREF in the visible label, which is the
  // one thing the comment above PREF_KEY says must not happen, and
  // `TYPE=PREF, CELL` produced a type beginning with a space, which matches
  // nothing that compares type strings further down.
  // Upper-cased as well as trimmed, because the type is matched against a
  // fixed list of options in the edit dialogs and `TEL;type=cell:` is what
  // plenty of clients write. A lower-case type matched nothing there and the
  // dropdown went blank, telling the user the phone had no type at all (#167).
  // Only the type is normalised: parameters this app does not model are
  // re-emitted verbatim by the builder, so upper-casing those would rewrite
  // somebody's `X-ABLABEL` value on the way back out.
  const fromType = params['TYPE']
    ? params['TYPE']
        .split(',')
        .map((t) => t.trim().toUpperCase())
        .filter((t) => t && t !== PREF_KEY)
    : []
  if (fromType.length) return fromType.join(',')
  // No upper-casing here: parseLine already stores every parameter key upper
  // case, so a bare `TEL;cell:` arrives as the key `CELL`. Measured - adding a
  // `.toUpperCase()` to this filter kills no test, because there is nothing
  // left to normalise.
  const bareFlags = Object.keys(params).filter(
    (k) => k !== 'TYPE' && k !== PREF_KEY && KNOWN_TYPES.has(k)
  )
  return bareFlags.length ? bareFlags.join(',') : undefined
}

/**
 * Parameters this app neither models nor recognizes as a type.
 *
 * resolveType() only accepts known type tokens, which is what issue #49 asked
 * for, but dropping the rest would trade a wrong label for silent data loss:
 * `TEL;X-SKYPE:` came back as a bare `TEL:` on save. They are kept verbatim
 * and written back by the builder.
 *
 * ENCODING, CHARSET and VALUE describe how the value was written on the wire.
 * The builder writes decoded values, so re-emitting those would describe a
 * encoding that is no longer there.
 */
const VALUE_ENCODING_KEYS = new Set(['ENCODING', 'CHARSET', 'VALUE', 'QUOTED-PRINTABLE', 'BASE64'])

/**
 * Apple's placeholder year for a birthday whose year is not known. vCard 3.0
 * has no yearless date, so iOS and DAVx5 write `BDAY;X-APPLE-OMIT-YEAR=1604:
 * 1604-04-15`, and iCloud writes the same value with no parameter at all. The
 * year is a leap year on purpose, so that the 29th of February can be said.
 */
const OMIT_YEAR = '1604'

/**
 * A birthday, with the yearless form read as what it means (#242).
 *
 * Taking 1604 for a real year showed contacts as born four centuries ago and,
 * because the parameter is not carried through a save, spread that to every
 * other client reading the card afterwards. This app models a birthday with no
 * year and writes it as `--MMDD`, which is also the better output here: writing
 * the 1604 form back would make other 3.0 clients show the year, which is the
 * thing being fixed.
 *
 * The parameter is a marker and is believed outright. A bare 1604 is a
 * judgement, and the one that covers iCloud's cards: it is Apple's placeholder,
 * and nobody in an address book was born in 1604.
 */
function birthdayValue(value: string, params: Record<string, string>): string {
  const date = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(value)
  if (!date) return value
  if (!('X-APPLE-OMIT-YEAR' in params) && date[1] !== OMIT_YEAR) return value
  return `--${date[2]}${date[3]}`
}

function unknownParams(params: Record<string, string>): string[] | undefined {
  const kept = Object.entries(params)
    .filter(
      ([k]) =>
        k.toUpperCase() !== 'TYPE' &&
        k.toUpperCase() !== PREF_KEY &&
        !KNOWN_TYPES.has(k.toUpperCase()) &&
        !VALUE_ENCODING_KEYS.has(k.toUpperCase())
    )
    .map(([k, v]) => (v === '' ? k : `${k}=${v}`))
  return kept.length ? kept : undefined
}

/**
 * EMAIL, TEL and ADR are lists of objects, so each one can carry its own
 * `extraParams`. The properties this app stores as a single field had nowhere
 * to put them and lost them on save: `NOTE;LANGUAGE=es` came back as a bare
 * `NOTE:` (#240), which is the same silent loss `TEL;X-SKYPE:` used to suffer.
 *
 * They go under the property name, which is unambiguous because the parser
 * keeps a single value per card for each of these.
 *
 * The filter is wider than `unknownParams`, deliberately. That one drops TYPE
 * and PREF because EMAIL, TEL and ADR read them into `type` and `pref`; on a
 * NICKNAME or a NOTE nothing reads them, so dropping them would lose them.
 * What is still dropped describes how the value was written on the wire, and
 * the builder writes decoded values.
 */
function keepParams(
  contact: Contact,
  prop: string,
  params: Record<string, string>,
  alsoDrop?: ReadonlySet<string>
): void {
  const kept = Object.entries(params)
    .filter(([k]) => !VALUE_ENCODING_KEYS.has(k.toUpperCase()) && !alsoDrop?.has(k.toUpperCase()))
    .map(([k, v]) => (v === '' ? k : `${k}=${v}`))
  const extra = kept.length ? kept : undefined
  if (!extra) return
  if (!contact.propParams) contact.propParams = {}
  contact.propParams[prop] = extra
}

/**
 * Not written back, on purpose: the parser reads this marker and drops the
 * placeholder year with it, so the value leaves here as `--0504` (#243).
 * Re-emitting the parameter would claim a 1604 that is no longer in the value.
 */
const BDAY_HANDLED_PARAMS: ReadonlySet<string> = new Set(['X-APPLE-OMIT-YEAR'])

/**
 * Decodes quoted-printable encoding.
 */
function decodeQuotedPrintable(input: string): string {
  return (
    input
      // Unreachable from the only caller, and kept on purpose: by the time a
      // value gets here it has been through unfold() and a split on /\r?\n/, so
      // it cannot contain a line break at all. A sweep confirms it - mutating
      // this to /=\n/ kills no test and no test can be written for it from
      // parseVCard - and it stays because the soft break is part of what
      // quoted-printable means, and the next caller may not come pre-split.
      .replace(/=\r?\n/g, '')
      .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
  )
}

/**
 * Text from the bytes quoted-printable spelled out. With no CHARSET they are
 * read as UTF-8, and when they are not valid in their charset, or the charset is
 * not one the browser knows, they are left one character per byte.
 */
function decodeBytes(binary: string, charset = 'utf-8'): string {
  if (/[^\x00-\xff]/.test(binary)) return binary
  try {
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    return new TextDecoder(charset, { fatal: true }).decode(bytes)
  } catch {
    return binary
  }
}

/** Properties a card can repeat and this app models as one field. */
const SINGLE_FIELDS: ReadonlySet<string> = new Set(['ORG', 'TITLE', 'NOTE', 'NICKNAME'])

/**
 * Decodes base64 photo data into a data URI.
 */
function decodeBase64Photo(data: string, mimeType = 'image/jpeg'): string {
  const clean = data.replace(/\s/g, '')
  return `data:${mimeType};base64,${clean}`
}

/**
 * Parses a single vCard block (BEGIN:VCARD … END:VCARD) into a Contact object.
 */
export function parseVCard(raw: string, uid: string): Contact {
  const lines = unfold(raw).filter((l) => l.trim())

  const contact: Contact = {
    uid,
    displayName: '',
    emails: [],
    phones: [],
    addresses: [],
    raw
  }

  const seen = new Set<string>()
  for (const line of lines) {
    if (line.startsWith('BEGIN:') || line.startsWith('END:')) continue

    const { name, group, params, value } = parseLine(line)

    const encoding =
      'QUOTED-PRINTABLE' in params ? 'QUOTED-PRINTABLE' : params['ENCODING']?.toUpperCase()
    let decoded = value
    if (encoding === 'QUOTED-PRINTABLE') {
      decoded = decodeBytes(decodeQuotedPrintable(value), params['CHARSET'])
    }

    if (SINGLE_FIELDS.has(name)) {
      // This app shows one of each. The others are kept as they came, or a save
      // would delete them.
      if (seen.has(name)) {
        contact.unrecognized = [...(contact.unrecognized ?? []), line]
        continue
      }
      if (decoded.replace(/[;,\s]/g, '')) {
        seen.add(name)
        if (group) contact.propGroups = { ...contact.propGroups, [name]: group }
      }
    }

    switch (name) {
      case 'FN':
        contact.displayName = unescapeVCard(decoded).trim()
        keepParams(contact, 'FN', params)
        break

      case 'N': {
        // N:Last;First;Middle;Prefix;Suffix - split on unescaped ';'
        const parts = splitStructured(decoded).map((p) => unescapeVCard(p).trim())
        contact.lastName = parts[0] || undefined
        contact.firstName = parts[1] || undefined
        contact.middleName = parts[2] || undefined
        contact.prefix = parts[3] || undefined
        contact.suffix = parts[4] || undefined
        keepParams(contact, 'N', params)
        break
      }

      case 'UID':
        contact.uid = unescapeVCard(decoded).trim() || uid
        break

      case 'ORG': {
        // ORG: "Company;Department[;Team;…]". The first two have fields of
        // their own; the rest are kept as they came, because a card that names
        // a team is naming a real level of somebody's employer and a save that
        // quietly flattens it is a save that edits their job.
        const orgParts = splitStructured(decoded)
        contact.organization = unescapeVCard(orgParts[0]).trim() || undefined
        if (orgParts[1]) contact.department = unescapeVCard(orgParts[1]).trim() || undefined
        const units = orgParts.slice(2).map((part) => unescapeVCard(part).trim())
        // Trailing empties are padding and carry nothing; the ones in between
        // are a level left blank and have to survive.
        while (units.length && !units[units.length - 1]) units.pop()
        if (units.length) contact.orgUnits = units
        keepParams(contact, 'ORG', params)
        break
      }

      case 'TITLE':
        contact.title = unescapeVCard(decoded).trim() || undefined
        keepParams(contact, 'TITLE', params)
        break

      case 'NOTE':
        contact.note = unescapeVCard(decoded).trim() || undefined
        keepParams(contact, 'NOTE', params)
        break

      case 'NICKNAME':
        // A comma-separated list (RFC 6350 §6.2.3), edited as one field.
        contact.nickname =
          splitOnUnescaped(decoded, ',')
            .map((n) => unescapeVCard(n).trim())
            .filter(Boolean)
            .join(', ') || undefined
        keepParams(contact, 'NICKNAME', params)
        break

      case 'BDAY':
        contact.birthday = birthdayValue(unescapeVCard(decoded).trim(), params) || undefined
        keepParams(contact, 'BDAY', params, BDAY_HANDLED_PARAMS)
        break

      case 'CATEGORIES': {
        const cats = splitOnUnescaped(decoded, ',')
          .map((c) => unescapeVCard(c).trim())
          .filter(Boolean)
        if (cats.length) contact.categories = [...new Set([...(contact.categories ?? []), ...cats])]
        keepParams(contact, 'CATEGORIES', params)
        break
      }

      case 'URL': {
        // Same shape as EMAIL/TEL/ADR, so each entry carries its own TYPE,
        // preference and any parameter this app does not model (#268).
        const site: ContactWebsite = {
          value: unescapeVCard(decoded).trim(),
          type: resolveType(params)
        }
        if (isPreferred(params)) site.pref = true
        const extraUrl = unknownParams(params)
        if (extraUrl) site.extraParams = extraUrl
        if (group) site.group = group
        if (site.value) {
          if (!contact.websites) contact.websites = []
          contact.websites.push(site)
        }
        break
      }

      case 'EMAIL': {
        const email: ContactEmail = {
          value: unescapeVCard(decoded).trim(),
          type: resolveType(params)
        }
        if (isPreferred(params)) email.pref = true
        const extraEmail = unknownParams(params)
        if (extraEmail) email.extraParams = extraEmail
        if (group) email.group = group
        if (email.value) contact.emails.push(email)
        break
      }

      case 'TEL': {
        // vCard 4.0 phones are URIs ("TEL;VALUE=uri:tel:+34…"). The app model
        // keeps plain numbers: with the scheme, the Call button breaks and the
        // URI is written back to the server on save.
        const phone: ContactPhone = {
          value: unescapeVCard(decoded).trim().replace(/^tel:/i, ''),
          type: resolveType(params)
        }
        if (isPreferred(params)) phone.pref = true
        const extraPhone = unknownParams(params)
        if (extraPhone) phone.extraParams = extraPhone
        if (group) phone.group = group
        if (phone.value) contact.phones.push(phone)
        break
      }

      case 'ADR': {
        // ADR:POBox;Extended;Street;City;Region;PostalCode;Country
        const parts = splitStructured(decoded).map((p) => unescapeVCard(p).trim())
        const address: ContactAddress = {
          poBox: parts[0] || undefined,
          extended: parts[1] || undefined,
          street: parts[2] || undefined,
          city: parts[3] || undefined,
          region: parts[4] || undefined,
          postalCode: parts[5] || undefined,
          country: parts[6] || undefined,
          type: resolveType(params) || undefined
        }
        if (isPreferred(params)) address.pref = true
        const extraAddress = unknownParams(params)
        if (extraAddress) address.extraParams = extraAddress
        // Parameters alone are not an address: an ADR whose seven components
        // are all empty is still empty, whatever it carries as metadata.
        if (
          Object.entries(address).some(
            ([k, v]) => k !== 'type' && k !== 'pref' && k !== 'extraParams' && v
          )
        ) {
          if (group) address.group = group
          contact.addresses.push(address)
        }
        break
      }

      case 'PHOTO': {
        // A PHOTO this parser does not turn into `photoUrl` is kept verbatim
        // instead of dropped, the same way an unmodelled property is: the app
        // not being able to show a photo is not a reason for a save to delete
        // it from somebody's address book.
        const keep = () => {
          contact.unrecognized = [...(contact.unrecognized ?? []), line]
        }
        // Only accept the first PHOTO property - skip subsequent ones so a
        // valid inline base64 photo (e.g. ENCODING=b from DAVx5) is not
        // overwritten by a stale or broken second PHOTO line.
        if (contact.photoUrl) {
          keep()
          break
        }
        const valueType = params['VALUE']?.toUpperCase()
        if (encoding === 'B' || encoding === 'BASE64') {
          // Inline base64 - vCard 3.0 standard (ENCODING=b or ENCODING=BASE64)
          const mediaType = (params['TYPE']?.split(/[,;]/)[0] ?? 'jpeg')
            .toLowerCase()
            .replace(/^image\//, '')
          contact.photoUrl = decodeBase64Photo(decoded, `image/${mediaType}`)
        } else if (decoded.trim().startsWith('data:')) {
          // Inline data URI - vCard 4.0 (DAVx5, modern clients).
          // Radicale bug #1863: incorrectly escapes ';' as '\;' in URI values.
          // unescapeVCard fixes '\;' → ';' so the data URI stays valid.
          contact.photoUrl = unescapeVCard(decoded.trim())
        } else if (valueType === 'URI' || valueType === 'URL' || decoded.startsWith('http')) {
          // External URL: not fetched, to keep a third party from being told
          // when the card is read. Kept on the card all the same.
          keep()
        } else {
          // Fallback: raw base64 without ENCODING param (some clients omit it).
          // Validate: only base64 chars, at least 50 chars to avoid false positives.
          const clean = decoded.replace(/\s/g, '')
          if (clean.length >= 50 && /^[A-Za-z0-9+/]+=*$/.test(clean)) {
            const rawType = params['TYPE']?.split(/[,;]/)[0]
            const mediaType = rawType
              ? rawType.includes('/')
                ? rawType.toLowerCase()
                : `image/${rawType.toLowerCase()}`
              : 'image/jpeg'
            contact.photoUrl = `data:${mediaType};base64,${clean}`
          } else {
            // Not something this build can read as an image. Still the user's
            // photo, and a client that understands it should keep finding it.
            keep()
          }
        }
        break
      }

      case 'X-CUSTOM1':
        contact.custom1 = unescapeVCard(decoded).trim() || undefined
        break
      case 'X-CUSTOM2':
        contact.custom2 = unescapeVCard(decoded).trim() || undefined
        break
      case 'X-CUSTOM3':
        contact.custom3 = unescapeVCard(decoded).trim() || undefined
        break
      case 'X-CUSTOM4':
        contact.custom4 = unescapeVCard(decoded).trim() || undefined
        break

      case 'KIND':
      case 'X-ADDRESSBOOKSERVER-KIND': {
        // KIND is a vCard 4.0 property (RFC 6350 §6.1.4); Apple's 3.0 export
        // spells it X-ADDRESSBOOKSERVER-KIND. Only `group` is modelled, because
        // it is the one value that changes how a card is shown. Any other KIND
        // (individual, org, location) falls through to `unrecognized`, so a
        // save writes back what it never understood instead of rewriting it.
        const kind = unescapeVCard(decoded).trim().toLowerCase()
        if (kind === 'group') {
          contact.kind = 'group'
        } else {
          contact.unrecognized = [...(contact.unrecognized ?? []), line]
        }
        break
      }

      case 'MEMBER':
      case 'X-ADDRESSBOOKSERVER-MEMBER': {
        // MEMBER (RFC 6350 §6.6.5) names one member of a group by URI; the 3.0
        // spelling is X-ADDRESSBOOKSERVER-MEMBER. The value is stored raw so
        // the builder writes it back exactly; resolution to a contact strips
        // the urn:uuid: prefix on the way in.
        const member = unescapeVCard(decoded).trim()
        if (member) contact.members = [...(contact.members ?? []), member]
        break
      }

      default: {
        // Keep what we do not model instead of dropping it: the builder
        // writes these lines back verbatim, so saving cannot silently erase
        // them from the server. VERSION is the one exception - the builder
        // already emits its own VERSION line.
        if (name !== 'VERSION') {
          contact.unrecognized = [...(contact.unrecognized ?? []), line]
        }
        break
      }
    }
  }

  // Fallback display name
  if (!contact.displayName) {
    const parts = [
      contact.prefix,
      contact.firstName,
      contact.middleName,
      contact.lastName,
      contact.suffix
    ]
    const name = parts.filter(Boolean).join(' ').trim()
    contact.displayName = name || contact.organization || contact.emails[0]?.value || uid
  }

  return contact
}

/**
 * Decodes XML character entities in vCard text extracted from a CardDAV response.
 * Radicale serializes CR as &#13; (required by XML spec to prevent line-end
 * normalisation). Without decoding, folded vCard lines are not unfolded correctly
 * and binary fields like PHOTO get &#13; injected into their base64 data.
 */
export function decodeXmlEntities(text: string): string {
  return (
    text
      .replace(/&#13;/g, '\r')
      .replace(/&#10;/g, '\n')
      .replace(/&#xD;/gi, '\r')
      .replace(/&#xA;/gi, '\n')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      // &amp; goes last, not first. Decoding it first turns the escaped text
      // "&amp;lt;" into "&lt;" and then into "<", so a note whose literal
      // content is "&lt;b&gt;" came back as "<b>". Unescaping runs from the
      // most specific entity down to the ampersand itself.
      .replace(/&amp;/g, '&')
  )
}

/**
 * Parses a CardDAV REPORT XML response and returns all contacts.
 * Uses regex to handle namespace prefixes reliably (e.g. <d:response>, <CR:address-data>).
 */
export function parseCardDAVReport(
  xmlText: string
): { href: string; vcardRaw: string; etag?: string }[] {
  const results: { href: string; vcardRaw: string; etag?: string }[] = []

  const responseRegex = /<[^:>]*:?response[^>]*>([\s\S]*?)<\/[^:>]*:?response>/gi
  let responseMatch: RegExpExecArray | null

  while ((responseMatch = responseRegex.exec(xmlText)) !== null) {
    const block = responseMatch[1]

    const hrefMatch = /<[^:>]*:?href[^>]*>([\s\S]*?)<\/[^:>]*:?href>/i.exec(block)
    // The href is XML text as well, so a path containing an ampersand
    // arrives escaped and an undecoded one would not resolve.
    const href = hrefMatch ? decodeXmlEntities(hrefMatch[1].trim()) : ''

    const addrMatch = /<[^:>]*:?address-data[^>]*>([\s\S]*?)<\/[^:>]*:?address-data>/i.exec(block)
    const vcardRaw = addrMatch ? decodeXmlEntities(addrMatch[1].trim()) : ''

    // The ETag is what makes concurrent-edit detection possible: it is stored
    // on the Contact and sent back as If-Match on update, so overwriting a
    // version changed by another client fails with 412 instead of silently
    // replacing it.
    const etagMatch = /<[^:>]*:?getetag[^>]*>([\s\S]*?)<\/[^:>]*:?getetag>/i.exec(block)
    const etag = etagMatch ? decodeXmlEntities(etagMatch[1].trim()) : undefined

    if (vcardRaw && vcardRaw.includes('BEGIN:VCARD')) {
      results.push({ href, vcardRaw, etag })
    }
  }

  return results
}

/**
 * Parses a PROPFIND XML response and returns the address book collections it
 * describes, with their display names. Uses regex (same approach as
 * parseCardDAVReport) to handle namespace prefixes like <d:response>,
 * <d:href>, <card:addressbook> reliably.
 */
/**
 * An address book as a PROPFIND describes it: where it lives and what it is
 * called. The two are independent, which is the whole point: the href is the
 * collection path and does not move, the display name is a property a rename
 * changes.
 */
export interface AddressBookEntry {
  href: string
  displayName?: string
}

/**
 * The first non-2xx status inside the propstat elements of a Multi-Status
 * body, or null when every one of them succeeded or none could be read.
 *
 * A PROPPATCH that gets as far as processing its body MUST answer Multi-Status
 * (RFC 4918 section 9.2), with the real outcome inside propstat and 403, 409 or
 * 424 as the common refusals (section 9.2.1). A 207 is `ok`, so a caller that
 * trusts the envelope reports a refused property change as a change that
 * happened (#203).
 *
 * Null for an empty or unreadable body on purpose: no readable status is not
 * evidence of a failure, and guessing one there would break every rename
 * against a server whose body this app does not understand.
 */
export function firstFailedPropstatStatus(xmlText: string): number | null {
  const propstatRegex = /<[^:>]*:?propstat[^>]*>([\s\S]*?)<\/[^:>]*:?propstat>/gi
  let match: RegExpExecArray | null

  while ((match = propstatRegex.exec(xmlText)) !== null) {
    const statusMatch = /<[^:>]*:?status[^>]*>([\s\S]*?)<\/[^:>]*:?status>/i.exec(match[1])
    if (!statusMatch) continue
    // "HTTP/1.1 403 Forbidden" - the code is the one run of digits that is a
    // status, not the 1.1 of the version, so it is read after the space.
    const code = /\s(\d{3})\b/.exec(statusMatch[1])
    if (!code) continue
    const status = Number(code[1])
    // Two parts of this line are deliberate and not covered, measured by
    // mutation rather than assumed. Dropping the space from the pattern above
    // changes nothing for any real input - no HTTP version has three digits in
    // a row - and `status < 200` only matters for a 1xx inside a propstat,
    // which no server sends. Both are kept because "not 2xx" is the rule being
    // expressed, and a test for either would be a test against a fact.
    if (status < 200 || status > 299) return status
  }

  return null
}

export function parseAddressBookPropfind(xmlText: string): AddressBookEntry[] {
  const books: AddressBookEntry[] = []

  const responseRegex = /<[^:>]*:?response[^>]*>([\s\S]*?)<\/[^:>]*:?response>/gi
  let responseMatch: RegExpExecArray | null

  while ((responseMatch = responseRegex.exec(xmlText)) !== null) {
    const block = responseMatch[1]

    // Check for addressbook resourcetype (matches <card:addressbook/>, <addressbook/>, etc.)
    if (!/<[^:>]*:?addressbook[\s/>]/i.test(block)) continue

    const hrefMatch = /<[^:>]*:?href[^>]*>([\s\S]*?)<\/[^:>]*:?href>/i.exec(block)
    // The href is XML text as well, so a path containing an ampersand
    // arrives escaped and an undecoded one would not resolve.
    const href = hrefMatch ? decodeXmlEntities(hrefMatch[1].trim()) : ''
    if (!href) continue

    // The PROPFIND has always asked for displayname; it used to be parsed and
    // dropped. It is the only thing that follows a rename, since a DAV rename
    // is a PROPPATCH of displayname and leaves the collection path alone.
    const nameMatch = /<[^:>]*:?displayname[^>]*>([\s\S]*?)<\/[^:>]*:?displayname>/i.exec(block)
    const displayName = nameMatch ? decodeXmlEntities(nameMatch[1].trim()) : ''

    books.push(displayName ? { href, displayName } : { href })
  }

  return books
}
