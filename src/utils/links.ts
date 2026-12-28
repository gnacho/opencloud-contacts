/**
 * Build a mailto: link for a single address. Characters that would start
 * mailto header fields (?, &, #) or add recipients (,) are percent-encoded,
 * so a crafted address cannot prefill cc/bcc/subject/body.
 */
export function mailtoHref(email: string): string {
  return `mailto:${encodeURIComponent(email.trim()).replace(/%40/g, '@')}`
}

/**
 * Separators a phone number is printed with that the tel: grammar has no room
 * for. Whitespace is the one E.123 recommends and RFC 3966 §5.1.1 forbids
 * outright; the slash is how a German or French number is written down
 * ("030/1234567"). Neither carries any of the number, so dropping them leaves
 * the same number, which is why they are removed rather than rejected.
 *
 * `\s` already covers the non-breaking space and the narrow one a number is
 * often pasted with - checked rather than assumed, after spelling `\u00a0` out
 * here and finding that removing it changed nothing. The zero-width space is
 * the one it does not cover, and it is the worst of them: invisible in the
 * field, invisible in the card, and enough on its own to make a number
 * undiallable.
 */
const PRINTED_SEPARATOR = /[\s\u200b/]/g

/**
 * A global number: "+", then digits with RFC 3966 visual separators between
 * them, and at least one digit.
 *
 *   global-number-digits = "+" *phonedigit DIGIT *phonedigit
 *   phonedigit           = DIGIT / [ visual-separator ]
 *   visual-separator     = "-" / "." / "(" / ")"
 */
const GLOBAL_NUMBER = /^\+[\d\-.()]*\d[\d\-.()]*$/

/**
 * A local number, which may also hold the two keypad characters:
 *
 *   local-number-digits = *phonedigit-hex (HEXDIG / "*" / "#") *phonedigit-hex
 *
 * The HEXDIG of the grammar is deliberately not accepted here: it would let
 * the letters of a number written as "1-800-FLOWERS" through, and §5.1.2 says
 * the format does not support that notation, so half of it would survive as
 * digits that are not the number.
 */
const LOCAL_NUMBER = /^[\d*#\-.()]*[\d*#][\d*#\-.()]*$/

/**
 * Build a tel: URI for a phone number as a card stores it, or null when the
 * number cannot be expressed as one.
 *
 * Returning null is the point of the signature: a card can hold anything a
 * person typed, and an anchor that dials something other than the number
 * printed inside it is worse than plain text. The callers render the number
 * without a link in that case.
 *
 * Percent-encoding is not a way out here. RFC 3966 §3 says that the reserved
 * characters, among them "?", ";" and "=", are *not* equivalent to their
 * encoding, and §5.1.1 says spaces are forbidden specifically "to avoid
 * excessive escaping". Encoding them, which is what this used to do, produced
 * a URI that no grammar rule in the document matches.
 *
 * The one exception is "#", a valid local-number digit that cannot appear
 * literally in an href: a browser parses it as the start of the fragment and
 * the digit never reaches the dialler. "%23" is the only form that arrives,
 * so it is used knowingly, against the letter of §3.
 */
export function telHref(phone: string): string | null {
  const compact = phone.replace(PRINTED_SEPARATOR, '')

  if (compact.startsWith('+')) {
    return GLOBAL_NUMBER.test(compact) ? `tel:${compact}` : null
  }

  if (!LOCAL_NUMBER.test(compact)) return null
  return `tel:${compact.replace(/#/g, '%23')}`
}

/**
 * A clickable href for a website a card stores, or null when it is not a safe
 * one.
 *
 * vCard allows anything as a `URL:` value, and neither the editor nor the CSV
 * importer adds a scheme a user left out. Only http and https become links: a
 * card from another client can carry `URL:javascript:...`, and that must be
 * printed as text, not turned into an anchor. Parsing first also keeps a
 * string that is not a URL at all from being offered as one.
 */
export function webHref(url: string): string | null {
  const raw = url.trim()
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null
  } catch {
    return null
  }
}
