import { describe, it, expect, vi, afterEach } from 'vitest'
import { createGettext } from 'vue3-gettext'
import translations from '../../l10n/translations.json'
import { PRMRequestError, PRMUnavailableError } from './prm-client'
import { InvalidTopicError, StaleAfterWriteError, prmMessage } from './prm-error'

/**
 * Asserted in Spanish, against the real `l10n/translations.json`, for the same
 * reason as `carddav-error.spec.ts`: in English `body is required` and
 * `HTTP 400` read as terse messages rather than as untranslated ones, and that
 * is exactly how they reached a Spanish user.
 *
 * `createGettext` is the machinery the app installs, without an app around it,
 * so a msgid that is missing or misspelled shows up here as English rather
 * than as a passing test.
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

describe('what a failed prm request says', () => {
  it('tells an expired session from a refusal', () => {
    expect(prmMessage(new PRMRequestError(401), es)).toBe(
      'Tu sesión ha caducado. Recarga la página para volver a iniciar sesión.'
    )
    expect(prmMessage(new PRMRequestError(403, 'forbidden'), es)).toBe(
      'El servidor lo ha rechazado: no tienes permiso para eso.'
    )
  })

  // 401 and 403 reuse the CardDAV msgids on purpose: the sentence a user needs
  // for an expired session does not depend on which half of the app noticed.
  it('says the same thing as the CardDAV path for the statuses they share', () => {
    expect(prmMessage(new PRMRequestError(401), en)).toBe(
      'Your session has expired. Reload the page to sign in again.'
    )
  })

  it('points a 404 at a stale page rather than at a missing module', () => {
    // A 404 on the whole namespace is caught earlier as PRMUnavailableError;
    // one that gets this far is a row somebody else deleted.
    expect(prmMessage(new PRMRequestError(404), es)).toBe(
      'Eso ya no está ahí. Recarga la página para ver lo que hay.'
    )
  })

  it('treats a 5xx as transient and says so', () => {
    expect(prmMessage(new PRMRequestError(500, 'boom'), es)).toBe(
      'El servidor no ha podido responder. Inténtalo de nuevo en un momento.'
    )
    // Not the backend's `boom`: a crash message is not a sentence a user can
    // act on, and the status already says what happened.
    expect(prmMessage(new PRMRequestError(500, 'boom'), es)).not.toContain('boom')
  })

  it('does not report a change that was saved as a request that failed', () => {
    // The 500 came from the read that followed the write, and wearing its own
    // sentence it told the user the change did not happen and to try again -
    // which writes it twice. What it has to say instead is that the change is
    // safe and only the view is behind.
    const stale = new StaleAfterWriteError(new PRMRequestError(500, 'boom'))
    expect(prmMessage(stale, es)).toBe(
      'Tu cambio se ha guardado, pero puede que lo que se muestra no esté actualizado.'
    )
    expect(prmMessage(stale, es)).not.toBe(prmMessage(new PRMRequestError(500, 'boom'), es))
    expect(prmMessage(stale, es)).not.toContain('boom')
  })

  // ---------------------------------------------------------------------
  // The backend's own explanation
  // ---------------------------------------------------------------------

  it('quotes the validation text of a 4xx, framed as a quotation', () => {
    // These are the only specific thing anybody has about why a write was
    // refused, and they are what the user has to change to get past it.
    expect(prmMessage(new PRMRequestError(400, '2023-02 has no day 29'), es)).toBe(
      'El servidor ha rechazado el cambio: 2023-02 has no day 29'
    )
    expect(prmMessage(new PRMRequestError(400, 'that relationship is already recorded'), es)).toBe(
      'El servidor ha rechazado el cambio: that relationship is already recorded'
    )
  })

  it('leaves the detail out instead of inventing "HTTP 400"', () => {
    // The defect: an empty error body became the literal string `HTTP 400`,
    // which views rendered as though the server had written it.
    expect(prmMessage(new PRMRequestError(400), es)).toBe('El servidor ha rechazado el cambio.')
    expect(prmMessage(new PRMRequestError(400), es)).not.toContain('HTTP')
    expect(prmMessage(new PRMRequestError(422), es)).toBe('El servidor ha rechazado el cambio.')
  })

  it('prefers the server explanation of a conflict to the generic one', () => {
    expect(prmMessage(new PRMRequestError(409, 'already paid'), es)).toBe(
      'El servidor ha rechazado el cambio: already paid'
    )
    expect(prmMessage(new PRMRequestError(409), es)).toBe(
      'Se ha cambiado en otro sitio. Recarga la página e inténtalo de nuevo.'
    )
  })

  it('names the size limit, which the user can act on', () => {
    expect(prmMessage(new PRMRequestError(413), es)).toBe('El servidor lo ha rechazado por tamaño.')
  })

  // ---------------------------------------------------------------------
  // The two that are not HTTP at all
  // ---------------------------------------------------------------------

  it('explains an invalid ntfy topic as the rule it broke', () => {
    // Caught before the request, so there is no status to map. It used to be
    // the bare string 'invalid-topic' in the composable's error state, with the
    // view comparing against that literal to pick this sentence.
    expect(prmMessage(new InvalidTopicError(), es)).toBe(
      'Usa de 1 a 64 letras, números, guiones o guiones bajos, sin espacios.'
    )
  })

  it('still has something to say if an unavailable module is ever rendered', () => {
    // The callers set available=false and show nothing for this one. Reaching
    // here means somebody stored it as a message, so say the actionable half
    // rather than `Personal relationship state is not available: HTTP 404`.
    expect(prmMessage(new PRMUnavailableError('HTTP 404'), es)).toBe(
      'Los datos de relaciones personales no están disponibles ahora mismo.'
    )
    expect(prmMessage(new PRMUnavailableError('HTTP 404'), es)).not.toContain('HTTP')
  })

  // ---------------------------------------------------------------------
  // Anything unforeseen
  // ---------------------------------------------------------------------

  it('gives a reportable sentence for an error it does not know, and logs the real one', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(prmMessage(new TypeError('x.map is not a function'), es)).toBe(
      'Algo ha ido mal. Inténtalo de nuevo en un momento.'
    )
    // The text that matters to whoever fixes it is not lost, it is moved to
    // where that person looks.
    expect(logged).toHaveBeenCalledOnce()
    expect(String(logged.mock.calls[0][1])).toContain('x.map is not a function')
  })

  it('says nothing unusual when there is no error, and logs nothing', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    // `prmMessage(error.value)` is computed even while the ref is null, since
    // the template decides whether to render it afterwards. That must not log.
    expect(prmMessage(null, es)).toBe('Algo ha ido mal. Inténtalo de nuevo en un momento.')
    expect(logged).not.toHaveBeenCalled()
  })

  it('never leaks a developer message, whatever the input', () => {
    // The invariant behind all of the above: `err.message` here is written for
    // a console, in English, and nothing built from it may reach the screen.
    const every = [
      new PRMRequestError(400),
      new PRMRequestError(401),
      new PRMRequestError(403),
      new PRMRequestError(404),
      new PRMRequestError(409),
      new PRMRequestError(413),
      new PRMRequestError(500),
      new PRMRequestError(503),
      new PRMUnavailableError('no access token'),
      new InvalidTopicError()
    ]
    vi.spyOn(console, 'error').mockImplementation(() => {})

    for (const err of every) {
      const message = prmMessage(err, es)
      expect(message, err.message).not.toContain('PRM request failed')
      expect(message, err.message).not.toContain('HTTP')
      expect(message, err.message).not.toContain('ntfy')
      // And it is Spanish: an untranslated msgid comes back as its English
      // self, which is the whole family of defects this file is about.
      expect(message, err.message).not.toBe(prmMessage(err, en))
    }
  })
})
