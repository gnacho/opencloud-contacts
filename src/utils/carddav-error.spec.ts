import { describe, it, expect, vi, afterEach } from 'vitest'
import { createGettext } from 'vue3-gettext'
import translations from '../../l10n/translations.json'
import { CardDAVError, NoAddressBookError, davFailure, cardDAVMessage } from './carddav-error'

/**
 * Asserted in Spanish, against the real `l10n/translations.json`, because the
 * defect this replaces was invisible in English: `PROPFIND failed: 404 Not
 * Found` reads as a terse message rather than as an untranslated one, and
 * every one of these sentences used to reach a Spanish user exactly like that.
 *
 * `createGettext` is the same machinery the app installs, just without an app
 * around it, so a missing or misspelled msgid shows up here as the English
 * fallback rather than as a passing test.
 */
const es = createGettext({
  availableLanguages: { en: 'English', es: 'Español' },
  defaultLanguage: 'es',
  translations,
  silent: true
}).$gettext

const en = createGettext({
  availableLanguages: { en: 'English', es: 'Español' },
  defaultLanguage: 'en',
  translations,
  silent: true
}).$gettext

afterEach(() => {
  vi.restoreAllMocks()
})

describe('what a CardDAV failure says', () => {
  it('tells an expired session from a refusal', () => {
    expect(cardDAVMessage(new CardDAVError('PROPFIND', 401), es)).toBe(
      'Tu sesión ha caducado. Recarga la página para volver a iniciar sesión.'
    )
    expect(cardDAVMessage(new CardDAVError('PUT', 403), es)).toBe(
      'El servidor lo ha rechazado: no tienes permiso para eso.'
    )
  })

  it('names the quota and the size limit, which are the two the user can act on', () => {
    expect(cardDAVMessage(new CardDAVError('PUT', 507), es)).toBe(
      'El servidor se ha quedado sin espacio.'
    )
    expect(cardDAVMessage(new CardDAVError('PUT', 413), es)).toBe(
      'El servidor lo ha rechazado por tamaño. Una foto más pequeña puede ayudar.'
    )
  })

  it('treats a 404 as something to reload rather than an error to report', () => {
    expect(cardDAVMessage(new CardDAVError('DELETE', 404), es)).toBe(
      'Ya no está en el servidor. Recarga los contactos para ver qué hay ahora.'
    )
  })

  it('quotes the operation and the status for anything it has no wording for', () => {
    // The fallback is where a report comes from, so the raw status has to
    // survive: "the server rejected the request" alone is unactionable for
    // whoever reads the bug report, and 418 is not worth a sentence of its own.
    expect(cardDAVMessage(new CardDAVError('REPORT', 418, "I'm a teapot"), en)).toBe(
      "The server rejected the request (REPORT 418 I'm a teapot)."
    )
    expect(cardDAVMessage(new CardDAVError('PUT', 503, 'Service Unavailable'), es)).toBe(
      'El servidor no ha podido responder (PUT 503 Service Unavailable). Inténtalo de nuevo en un momento.'
    )
  })

  it('separates a server that answered badly from one that never answered', () => {
    // fetch rejects with a TypeError when the request did not reach a server,
    // so there is no status to quote and the advice is about the connection.
    expect(cardDAVMessage(new TypeError('Failed to fetch'), es)).toBe(
      'No se ha podido conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.'
    )
  })

  it('answers the empty account with what to do about it', () => {
    expect(cardDAVMessage(new NoAddressBookError(), es)).toBe(
      'No se ha encontrado ninguna libreta. Crea una para empezar a añadir contactos.'
    )
  })
})

describe('errors that are not for the user', () => {
  it('never shows a developer message, and logs it instead', () => {
    // The URL guards and the session invariants of useCardDAV are reports for
    // whoever reads the console: a discovery response pointing at another
    // origin is not something a user can do anything with. The catch blocks in
    // the views are broad, so this default is what keeps those sentences off
    // the screen.
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const internal = new Error('Rejected CardDAV URL with unexpected origin: https://evil.example')

    expect(cardDAVMessage(internal, es)).toBe(
      'Algo ha fallado. Los detalles están en la consola del navegador.'
    )
    expect(logged).toHaveBeenCalledWith('[carddav]', internal)
  })

  it('says the same for a thrown non-error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(cardDAVMessage('nope', en)).toBe(
      'Something went wrong. The details are in the browser console.'
    )
  })
})

describe('the error itself', () => {
  it('keeps operation, status and target for the console', () => {
    const err = davFailure('PUT', { status: 507, statusText: 'Insufficient Storage' }, 'ana.vcf')

    expect(err.status).toBe(507)
    expect(err.operation).toBe('PUT')
    expect(err.target).toBe('ana.vcf')
    expect(err.message).toBe('PUT failed for ana.vcf: 507 Insufficient Storage')
  })

  it('leaves the target out of what the user is shown', () => {
    // An href carries a contact's uid and sometimes its name, and it means
    // nothing to the person reading the message, so `detail` stops at the
    // status even though the console message does not.
    const err = davFailure('DELETE', { status: 500 }, '/carddav/u-1/contacts/ana.vcf')

    expect(err.detail).toBe('DELETE 500')
    expect(cardDAVMessage(err, en)).not.toContain('ana.vcf')
  })

  it('survives a response with no status text, which HTTP/2 does not send', () => {
    const err = davFailure('MKCOL', { status: 409 })

    expect(err.detail).toBe('MKCOL 409')
    expect(err.message).toBe('MKCOL failed: 409')
  })
})
