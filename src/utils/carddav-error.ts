/**
 * What a failed CardDAV request tells the user.
 *
 * The composable used to throw formatted English sentences
 * (`PROPFIND failed: 404 Not Found`) and every view rendered `err.message`
 * verbatim, so a Spanish user of a Spanish-language app read an HTTP verb and
 * a status code. The status is the right thing to *carry*: a 403 after a token
 * expiry, a 507 out of quota and a 412 conflict are three different things to
 * say and only one of them is worth retrying.
 *
 * So the thrower reports facts - operation, status, target - and the wording
 * is decided here, once, in the language the app is running in.
 *
 * Two kinds of message are deliberately not translated and never shown:
 * the URL guards in `useCardDAV` (a discovery response pointing somewhere else
 * is a report for whoever reads the console, not something a user can act on)
 * and the session invariants (`No user logged in`), which cannot happen in a
 * rendered app. Both arrive here as plain `Error`s and get the generic
 * message, with the real text logged.
 */

import type { Translate } from './relationship-labels'

/** A CardDAV request the server answered with a status we cannot use. */
export class CardDAVError extends Error {
  readonly operation: string
  readonly status: number
  readonly statusText: string
  readonly target?: string

  constructor(operation: string, status: number, statusText = '', target?: string) {
    // The message stays an English developer sentence on purpose: it is what
    // lands in the console and in a bug report. Nothing renders it.
    super(`${operation} failed${target ? ` for ${target}` : ''}: ${status} ${statusText}`.trim())
    this.name = 'CardDAVError'
    this.operation = operation
    this.status = status
    this.statusText = statusText
    this.target = target
  }

  /** The part of a failure worth quoting to the user, for a report: the verb
   *  and the status, without the href, which can hold a contact's name. */
  get detail(): string {
    return `${this.operation} ${this.status}${this.statusText ? ` ${this.statusText}` : ''}`
  }
}

/** Discovery found no address book to work with. Not a transport failure: a
 *  real state of the account, and one the user can resolve. */
export class NoAddressBookError extends Error {
  constructor() {
    super('No address book found')
    this.name = 'NoAddressBookError'
  }
}

/** Build a `CardDAVError` from the response that failed, so the two dozen
 *  throw sites stay one line each and cannot disagree about the shape. */
export function davFailure(
  operation: string,
  response: { status: number; statusText?: string },
  target?: string
): CardDAVError {
  return new CardDAVError(operation, response.status, response.statusText ?? '', target)
}

/**
 * The sentence to show for a failure, in the current language.
 *
 * Anything that is not a recognised CardDAV failure gets a generic message and
 * a console entry, which is what keeps a developer string from reaching the
 * screen: the catch blocks in the views are broad, so the safe default has to
 * live here rather than in each of them.
 */
export function cardDAVMessage(err: unknown, $gettext: Translate): string {
  if (err instanceof NoAddressBookError) {
    return $gettext('No address book found. Create one to start adding contacts.')
  }

  if (err instanceof CardDAVError) {
    switch (err.status) {
      case 401:
        return $gettext('Your session has expired. Reload the page to sign in again.')
      case 403:
        return $gettext('The server refused: you do not have permission for that.')
      case 404:
        return $gettext(
          'That is no longer on the server. Reload the contacts to see what is there now.'
        )
      // Not the same answer as a 412, though they shared this branch once.
      // RFC 9110 section 15.5.10: a 409 is a conflict with the current state
      // that the user "might be able to resolve and resubmit" - so the advice
      // is to change something. Reloading and sending the same thing answers
      // 409 again: the name is still refused (RFC 4918 section 9.2.1, which is
      // the status a renamed book comes back with), the parent collection
      // still does not exist (section 9.3.1), the uid is still in use (RFC
      // 6352 section 6.3.2.1). All three used to read as "it was changed on
      // another device", which is none of them (#206).
      case 409:
        return $gettext(
          'The server refused that because it conflicts with what is already there. Change it and try again.'
        )
      // The If-Match meaning, and correct for it: the validator sent with the
      // edit no longer matches, so the current version is worth fetching and
      // the same edit may then apply.
      case 412:
        return $gettext(
          'It was changed on the server or on another device. Reload the contacts and try again.'
        )
      case 413:
        return $gettext('The server rejected it as too large. A smaller photo may help.')
      case 423:
        return $gettext('Another client has this locked. Try again in a moment.')
      case 507:
        return $gettext('The server is out of space.')
      default:
        return err.status >= 500
          ? $gettext('The server failed to answer (%{detail}). Try again in a moment.', {
              detail: err.detail
            })
          : $gettext('The server rejected the request (%{detail}).', { detail: err.detail })
    }
  }

  // `fetch` rejects with a TypeError when the request never reached a server:
  // no connection, DNS, a blocked origin. There is no status to report and the
  // advice is different from any of the above.
  if (err instanceof TypeError) {
    return $gettext('Could not reach the server. Check your connection and try again.')
  }

  console.error('[carddav]', err)
  return $gettext('Something went wrong. The details are in the browser console.')
}
