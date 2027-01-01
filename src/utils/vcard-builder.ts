import type { Contact } from '../types/contact'

function esc(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
}

/**
 * Build a ;TYPE= parameter. Parameter values are written unquoted, so only
 * characters that cannot end the parameter or the line are kept - prevents
 * property injection from crafted TYPE values of server-supplied vCards.
 */
/**
 * The TYPE parameter, with PREF appended when the entry is the preferred one.
 *
 * PREF rides inside TYPE because the output is vCard 3.0, where that is where
 * it lives (RFC 2426 §5.1). It is appended rather than merged into the type
 * string so it cannot be mistaken for one on the way back in.
 */
function typeParam(type?: string, pref?: boolean): string {
  const parts = (type?.replace(/[^A-Za-z0-9,_-]/g, '') ?? '')
    .split(',')
    .filter((part) => part && part.toUpperCase() !== 'PREF')
  if (pref) parts.push('PREF')
  return parts.length ? `;TYPE=${parts.join(',')}` : ''
}

/**
 * Write back parameters this app does not model, so saving a contact does not
 * strip what another client put there (LABEL=, MEDIATYPE=, ALTID=, X-SKYPE).
 *
 * A parameter value holding a comma, a semicolon or a colon has to be quoted
 * (RFC 6350 3.3). Anything a quote cannot contain safely, which is a double
 * quote or a control character, means the parameter is dropped rather than
 * written: an unparseable line costs more than a lost LABEL.
 */
function extraParamsFragment(extra?: string[]): string {
  if (!extra?.length) return ''
  const out: string[] = []
  for (const raw of extra) {
    const eq = raw.indexOf('=')
    const key = (eq === -1 ? raw : raw.slice(0, eq)).replace(/[^A-Za-z0-9-]/g, '')
    if (!key) continue
    if (eq === -1) {
      out.push(`;${key}`)
      continue
    }
    const value = raw.slice(eq + 1)
    if (/["\r\n\x00-\x1f]/.test(value)) continue
    out.push(`;${key}=${/[,;:]/.test(value) ? `"${value}"` : value}`)
  }
  return out.join('')
}

/** The group prefix of a line, limited to the characters a group can have. */
function groupPrefix(group?: string): string {
  const name = group?.replace(/[^A-Za-z0-9.-]/g, '')
  return name ? `${name}.` : ''
}

/** Normalize dates to YYYYMMDD / --MMDD; anything else is written as escaped text. */
function formatBirthday(bday: string): string {
  const full = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(bday)
  if (full) return `${full[1]}${full[2]}${full[3]}`
  const noYear = /^--(\d{2})-?(\d{2})$/.exec(bday)
  if (noYear) return `--${noYear[1]}${noYear[2]}`
  return esc(bday)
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

/**
 * The same contact with every photo gone, preserved lines included.
 *
 * Removing the picture has to remove all of them: a card can carry a second
 * PHOTO that this app preserves without showing, and leaving it behind would
 * make the next read show a photo the user had just deleted, with no way to
 * get rid of it from here.
 */
export function withoutPhotos(contact: Contact): Contact {
  const kept = (contact.unrecognized ?? []).filter(
    (line) => !/^(?:[\w.-]+\.)?PHOTO[;:]/i.test(line)
  )
  return {
    ...contact,
    photoUrl: undefined,
    unrecognized: kept.length ? kept : undefined
  }
}

export function contactToVCard(contact: Contact): string {
  const out: string[] = ['BEGIN:VCARD', 'VERSION:3.0', `UID:${esc(contact.uid)}`]
  const push = (line: string) => out.push(foldLine(line))

  // Parameters on the single-field properties, kept verbatim rather than
  // dropped on save (#240). Same job extraParamsFragment does for the lists.
  const propParam = (prop: string) => extraParamsFragment(contact.propParams?.[prop])

  const propGroup = (prop: string) => groupPrefix(contact.propGroups?.[prop])

  push(`FN${propParam('FN')}:${esc(contact.displayName)}`)

  push(
    `N${propParam('N')}:${esc(contact.lastName ?? '')};${esc(contact.firstName ?? '')};${esc(contact.middleName ?? '')};${esc(contact.prefix ?? '')};${esc(contact.suffix ?? '')}`
  )

  for (const email of contact.emails) {
    push(
      `${groupPrefix(email.group)}EMAIL${typeParam(email.type, email.pref)}${extraParamsFragment(email.extraParams)}:${esc(email.value)}`
    )
  }

  for (const phone of contact.phones) {
    push(
      `${groupPrefix(phone.group)}TEL${typeParam(phone.type, phone.pref)}${extraParamsFragment(phone.extraParams)}:${esc(phone.value)}`
    )
  }

  if (contact.organization || contact.department || contact.orgUnits?.length) {
    // Every component, in order, with the blank levels kept: ORG:Company;;Team
    // says the team hangs off the company with no department between them, and
    // dropping the gap would promote the team.
    const parts = [esc(contact.organization ?? '')]
    if (contact.department || contact.orgUnits?.length) parts.push(esc(contact.department ?? ''))
    for (const unit of contact.orgUnits ?? []) parts.push(esc(unit))
    push(`${propGroup('ORG')}ORG${propParam('ORG')}:${parts.join(';')}`)
  }
  if (contact.title) push(`${propGroup('TITLE')}TITLE${propParam('TITLE')}:${esc(contact.title)}`)
  if (contact.nickname) {
    const names = contact.nickname
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean)
    push(`${propGroup('NICKNAME')}NICKNAME${propParam('NICKNAME')}:${names.map(esc).join(',')}`)
  }

  for (const addr of contact.addresses) {
    push(
      `${groupPrefix(addr.group)}ADR${typeParam(addr.type, addr.pref)}${extraParamsFragment(addr.extraParams)}:${esc(addr.poBox ?? '')};${esc(addr.extended ?? '')};${esc(addr.street ?? '')};${esc(addr.city ?? '')};${esc(addr.region ?? '')};${esc(addr.postalCode ?? '')};${esc(addr.country ?? '')}`
    )
  }

  if (contact.birthday) {
    push(`BDAY${propParam('BDAY')}:${formatBirthday(contact.birthday)}`)
  }

  for (const url of contact.websites ?? []) {
    if (url.value.trim()) {
      push(
        `${groupPrefix(url.group)}URL${typeParam(url.type, url.pref)}${extraParamsFragment(url.extraParams)}:${esc(url.value.trim())}`
      )
    }
  }

  if (contact.categories?.length) {
    push(`CATEGORIES${propParam('CATEGORIES')}:${contact.categories.map(esc).join(',')}`)
  }

  // KIND is a vCard 4.0 property (RFC 6350 §6.1.4); this builder emits 3.0
  // (VERSION:3.0 above), whose spelling is X-ADDRESSBOOKSERVER-KIND. A group
  // is written in the language of the version the app emits, so the clients
  // that produced it (iOS/macOS) keep reading it as a group.
  if (contact.kind === 'group') {
    push('X-ADDRESSBOOKSERVER-KIND:group')
  }

  for (const member of contact.members ?? []) {
    push(`X-ADDRESSBOOKSERVER-MEMBER:${esc(member)}`)
  }

  if (contact.custom1) push(`X-CUSTOM1:${esc(contact.custom1)}`)
  if (contact.custom2) push(`X-CUSTOM2:${esc(contact.custom2)}`)
  if (contact.custom3) push(`X-CUSTOM3:${esc(contact.custom3)}`)
  if (contact.custom4) push(`X-CUSTOM4:${esc(contact.custom4)}`)

  // Photo: vCard 3.0 inline base64 (ENCODING=b), intentionally NOT folded.
  // Radicale/vobject corrupts folded base64: it doesn't unfold CRLF+SP continuation
  // lines before base64-decoding, so chunk boundaries corrupt the binary data.
  // DAVx5 also sends PHOTO unfolded - matching that behaviour avoids the bug.
  // vCard 4.0 data URIs are not used because vobject splits on ',' and drops the payload.
  const photo = /^data:image\/([\w.+-]+)(?:;[^;,]*)*;base64,(.+)$/.exec(contact.photoUrl ?? '')
  if (photo) {
    out.push(`PHOTO;ENCODING=b;TYPE=${photo[1].toUpperCase()}:${photo[2]}`)
  } else if (contact.photoUrl?.startsWith('data:')) {
    // Not base64, so there is no 3.0 inline form for it. Escaped, which the
    // parser undoes.
    out.push(`PHOTO;VALUE=uri:${esc(contact.photoUrl)}`)
  }

  if (contact.note) push(`${propGroup('NOTE')}NOTE${propParam('NOTE')}:${esc(contact.note)}`)

  // Preserved lines come after the photo, and after every field, on purpose. A card can carry several
  // PHOTO properties and the parser keeps the first one it can read, so a
  // preserved second photo written above this one would become the first on
  // the next read and the contact would change face on every save. The same
  // goes for a second note or title.
  // Properties the parser does not model ride along verbatim (already-folded
  // lines are refolded), so saving cannot erase them from the server.
  for (const line of contact.unrecognized ?? []) push(line)

  out.push('END:VCARD')
  return out.join('\r\n')
}
