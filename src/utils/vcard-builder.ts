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
 * characters that cannot end the parameter or the line are kept — prevents
 * property injection from crafted TYPE values of server-supplied vCards.
 */
function typeParam(type?: string): string {
  const value = type?.replace(/[^A-Za-z0-9,_-]/g, '') ?? ''
  return value ? `;TYPE=${value}` : ''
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

/** Write the PREF hint back as a parameter so the preferred entry stays preferred. */
function prefParam(pref?: number): string {
  return pref !== undefined ? `;PREF=${pref}` : ''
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

export function contactToVCard(contact: Contact): string {
  // VERSION is always written as 3.0. The builder serializes 3.0 syntax
  // (ENCODING=b photos, escaped text, ...), so preserving an incoming
  // VERSION:4.0 would require a full 4.0 serialization (data-URI photos, no
  // ENCODING, PREF=1 semantics) that is out of scope for this fix. A 4.0 card
  // is therefore normalized to 3.0 on save while its fields are preserved.
  // See issue #48.
  const out: string[] = ['BEGIN:VCARD', 'VERSION:3.0', `UID:${esc(contact.uid)}`]
  const push = (line: string) => out.push(foldLine(line))

  push(`FN:${esc(contact.displayName)}`)

  push(
    `N:${esc(contact.lastName ?? '')};${esc(contact.firstName ?? '')};${esc(contact.middleName ?? '')};${esc(contact.prefix ?? '')};${esc(contact.suffix ?? '')}`
  )

  for (const email of contact.emails) {
    push(`EMAIL${typeParam(email.type)}${prefParam(email.pref)}${extraParamsFragment(email.extraParams)}:${esc(email.value)}`)
  }

  for (const phone of contact.phones) {
    push(`TEL${typeParam(phone.type)}${prefParam(phone.pref)}${extraParamsFragment(phone.extraParams)}:${esc(phone.value)}`)
  }

  if (contact.organization || contact.department || contact.orgUnits?.length) {
    const orgParts = [contact.organization ?? '', contact.department ?? '', ...(contact.orgUnits ?? [])]
    while (orgParts.length > 1 && orgParts[orgParts.length - 1] === '') orgParts.pop()
    push(`ORG:${orgParts.map(esc).join(';')}`)
  }
  if (contact.title) push(`TITLE:${esc(contact.title)}`)
  if (contact.nickname) push(`NICKNAME:${esc(contact.nickname)}`)

  for (const addr of contact.addresses) {
    push(
      `ADR${typeParam(addr.type)}${prefParam(addr.pref)}${extraParamsFragment(addr.extraParams)}:${esc(addr.poBox ?? '')};${esc(addr.extended ?? '')};${esc(addr.street ?? '')};${esc(addr.city ?? '')};${esc(addr.region ?? '')};${esc(addr.postalCode ?? '')};${esc(addr.country ?? '')}`
    )
  }

  if (contact.birthday) {
    push(`BDAY:${formatBirthday(contact.birthday)}`)
  }

  for (const url of contact.websites ?? []) {
    if (url.trim()) push(`URL:${esc(url.trim())}`)
  }

  if (contact.categories?.length) {
    push(`CATEGORIES:${contact.categories.map(esc).join(',')}`)
  }

  if (contact.custom1) push(`X-CUSTOM1:${esc(contact.custom1)}`)
  if (contact.custom2) push(`X-CUSTOM2:${esc(contact.custom2)}`)
  if (contact.custom3) push(`X-CUSTOM3:${esc(contact.custom3)}`)
  if (contact.custom4) push(`X-CUSTOM4:${esc(contact.custom4)}`)

  // Properties the parser does not model ride along verbatim (already-folded
  // lines are refolded), so saving cannot erase them from the server.
  for (const line of contact.unrecognized ?? []) push(line)

  if (contact.note) push(`NOTE:${esc(contact.note)}`)

  // Photo: vCard 3.0 inline base64 (ENCODING=b), intentionally NOT folded.
  // Radicale/vobject corrupts folded base64: it doesn't unfold CRLF+SP continuation
  // lines before base64-decoding, so chunk boundaries corrupt the binary data.
  // DAVx5 also sends PHOTO unfolded — matching that behaviour avoids the bug.
  // vCard 4.0 data URIs are not used because vobject splits on ',' and drops the payload.
  if (contact.photoUrl?.match(/^data:image\/(\w+);base64,/)) {
    const mimeMatch = contact.photoUrl.match(/^data:image\/(\w+);base64,(.+)$/)
    if (mimeMatch) {
      const mediaType = mimeMatch[1].toUpperCase()
      const base64Data = mimeMatch[2]
      out.push(`PHOTO;ENCODING=b;TYPE=${mediaType}:${base64Data}`)
    }
  }

  out.push('END:VCARD')
  return out.join('\r\n')
}
