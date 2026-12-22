/**
 * What a failed request to the prm module tells the user.
 *
 * Same split as `cardDAVMessage` and for the same reason: `usePRM`,
 * `useJournal` and `usePRMSettings` each stored `err.message` and their views
 * rendered it verbatim, so a Spanish user read `body is required`, `invalid
 * topic` or the literal `HTTP 400`. The thrower reports facts - a status, and
 * the backend's own explanation when it sent one - and the wording is decided
 * here, once, in the language the app is running in.
 *
 * The backend's explanation is a harder case than CardDAV's. A 400 from the
 * prm module is usually a validation failure with a cause the user can act on
 * (`2023-02 has no day 29`, `that relationship is already recorded`), and that
 * text is the only specific thing anybody has. It is also English, and the
 * module sends no code to translate instead. So it is shown, framed by a
 * translated sentence that says where it came from, rather than presented as
 * the app's own words. When there is no explanation, the frame is all there is
 * and the detail is left out entirely.
 */

import { PRMRequestError, PRMUnavailableError } from './prm-client'
import type { Translate } from './relationship-labels'

/**
 * The topic the user typed cannot be an ntfy topic, caught before the request.
 *
 * A class rather than the string `'invalid-topic'` the composable used to put
 * in its error state: the view compared against that literal to decide which
 * sentence to show, which is a contract no type checked and no reader could
 * find from either side.
 */
export class InvalidTopicError extends Error {
  constructor() {
    super('invalid ntfy topic')
    this.name = 'InvalidTopicError'
  }
}

/**
 * The change was saved and the read that followed it was not.
 *
 * It exists to keep two different facts from wearing the same sentence. The
 * panel reloads its collection and refreshes the overview after every write,
 * and a failure there used to land in the error state as itself, so a 500 on
 * the reload read `The server failed to answer. Try again in a moment.` - a
 * claim the write did not happen, and advice that posts it a second time. What
 * is true is the opposite: it did happen, and only the view is behind.
 *
 * The cause is carried for the console, not for the user: which read failed
 * changes nothing about what they should do.
 */
export class StaleAfterWriteError extends Error {
  constructor(readonly reason: unknown) {
    super('the change was saved but the panel could not be refreshed')
    this.name = 'StaleAfterWriteError'
  }
}

export function prmMessage(err: unknown, $gettext: Translate): string {
  if (err instanceof InvalidTopicError) {
    return $gettext('Use 1 to 64 letters, digits, hyphens or underscores, with no spaces.')
  }

  // Before the status cases: a saved change is not a failed request, whatever
  // the read that came after it answered.
  if (err instanceof StaleAfterWriteError) {
    return $gettext('Your change was saved, but what is shown may be out of date.')
  }

  if (err instanceof PRMRequestError) {
    switch (err.status) {
      case 401:
        return $gettext('Your session has expired. Reload the page to sign in again.')
      case 403:
        return $gettext('The server refused: you do not have permission for that.')
      case 404:
        return $gettext('That is no longer there. Reload the page to see what is.')
      case 409:
        return (
          detailed(err, $gettext) ??
          $gettext('It was changed somewhere else. Reload the page and try again.')
        )
      case 413:
        return $gettext('The server rejected it as too large.')
      default:
        if (err.status >= 500) {
          return $gettext('The server failed to answer. Try again in a moment.')
        }
        // Everything else in the 4xx range is the module saying no to the
        // change itself, which is where its own explanation belongs.
        return detailed(err, $gettext) ?? $gettext('The server rejected the change.')
    }
  }

  // Handled by the caller, which hides the panel instead of printing anything.
  // Reaching here means something stored it as a message, so say the
  // actionable half rather than the class name.
  if (err instanceof PRMUnavailableError) {
    return $gettext('Personal relationship state is not available right now.')
  }

  // A bug, a parse failure, anything unforeseen. The user gets a sentence they
  // can report; the real text goes to the console, which is where the person
  // who can fix it will look.
  if (err) {
    console.error('[contacts] unexpected prm failure:', err)
  }
  return $gettext('Something went wrong. Try again in a moment.')
}

/**
 * The server's own explanation, framed so it reads as a quotation and not as
 * the app's wording. Undefined when the response had no body.
 */
function detailed(err: PRMRequestError, $gettext: Translate): string | undefined {
  if (!err.detail) return undefined
  return $gettext('The server rejected the change: %{detail}', { detail: err.detail })
}
