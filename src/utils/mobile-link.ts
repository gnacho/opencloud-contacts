/**
 * The connection this app hands to the phone app
 * ([ocrm-mobile](https://github.com/gnacho/ocrm-mobile)), as a QR to scan or
 * as text to paste: `ocrm1:` followed by base64url of a small JSON object with
 * the server, the login, an app token and the address books.
 *
 * This file is the writer of a format whose reader is `ConnectionCode.decode`
 * in that client. The reader refuses anything that is not a complete version 1
 * code, so a field left out here does not degrade: it produces a code the
 * phone rejects, with no way for its user to tell what is missing. That is why
 * `encodeConnectionCode` refuses to build one instead.
 *
 * What travels in it is an **account-wide app password**. Everything about the
 * shape of this module follows from that: the code is never persisted, the
 * token is minted for the phone alone (its own label, so it can be revoked
 * without logging this app out), and an insecure origin is reported rather
 * than quietly encoded, because the phone will refuse it anyway and the only
 * thing a silent code achieves is sending a credential over clear text first.
 */

/** Prefix and version. The phone matches the prefix before anything else, so a
 *  format change is a new prefix and not a flag inside the payload. */
export const CODE_PREFIX = 'ocrm1:'
const CODE_VERSION = 1

/**
 * The label every token minted for a phone carries.
 *
 * It is what makes the pairing list possible: `GET /auth-app/tokens` returns
 * every app token of the account, including the hourly ones this app mints for
 * CardDAV (`contacts-app`) and whatever other clients the user has. Listing or
 * revoking by anything other than the label would show, and offer to break,
 * credentials this screen knows nothing about.
 */
export const PHONE_TOKEN_LABEL = 'ocrm-mobile'

/**
 * How long a phone's token lasts.
 *
 * A year, not the hour the CardDAV tokens get: this one is typed into a device
 * that syncs in the background, and an expiry the user has to notice is an app
 * that silently stops working. Verified against OpenCloud 7.x: the server
 * honours the requested duration rather than capping it, and answers with the
 * resulting `expiration_date`, which is what the screen shows and what the
 * phone stores.
 */
export const PHONE_TOKEN_EXPIRY = '8760h'

export interface PhoneConnection {
  /** Origin the phone talks to, without a trailing slash. */
  server: string
  /** The login Basic auth accepts, which is not the account UUID. */
  user: string
  /** App token minted for this phone. Never stored anywhere by this app. */
  token: string
  /** Address book collection paths: both the CardDAV collections and the keys
   *  the relationship module stores state by. */
  books: string[]
  /** ISO-8601 instant the token expires, as the server reported it. */
  expires?: string
}

/** A connection that cannot be encoded, naming the fields that are missing so
 *  the failure is a report and not a code the phone rejects. */
export class IncompleteConnectionError extends Error {
  readonly missing: string[]

  constructor(missing: string[]) {
    super(`Connection code is missing: ${missing.join(', ')}`)
    this.name = 'IncompleteConnectionError'
    this.missing = missing
  }
}

/**
 * Whether the phone will accept a code for this server.
 *
 * The client refuses a plain `http://` server unless it is a debug build, and
 * it is right to: the code is a password. A release build of the app would
 * show its user "insecure server" and nothing else, so the warning belongs on
 * this side, where there is someone who can act on it.
 */
export function isSecureServer(server: string): boolean {
  return /^https:\/\//i.test(server.trim())
}

/**
 * The code for a connection.
 *
 * Throws `IncompleteConnectionError` when a field the reader requires is
 * missing or blank. `expires` is the only optional one: a server that does not
 * report an expiry is a server whose tokens do not expire, which is a fact to
 * pass on rather than a reason to refuse.
 */
export function encodeConnectionCode(connection: PhoneConnection): string {
  const server = connection.server.trim().replace(/\/+$/, '')
  const user = connection.user.trim()
  const token = connection.token.trim()
  const books = connection.books.map((b) => b.trim()).filter(Boolean)

  const missing: string[] = []
  if (!server) missing.push('server')
  if (!user) missing.push('user')
  if (!token) missing.push('token')
  if (!books.length) missing.push('books')
  if (missing.length) throw new IncompleteConnectionError(missing)

  // `v` first so a reader that logs the payload sees the version before
  // anything it may not understand. The token is not logged by this app at all.
  const payload: Record<string, unknown> = { v: CODE_VERSION, server, user, token, books }
  if (connection.expires) payload.expires = connection.expires

  return CODE_PREFIX + base64Url(JSON.stringify(payload))
}

/**
 * base64url without padding, over the UTF-8 bytes of the text.
 *
 * `btoa` alone is not enough: it throws on any character above U+00FF, and a
 * login or an address book name can hold one. The bytes are encoded first and
 * fed to `btoa` as latin1, which is the one thing it does correctly.
 */
function base64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
