import { describe, it, expect } from 'vitest'
import {
  CODE_PREFIX,
  encodeConnectionCode,
  IncompleteConnectionError,
  isSecureServer,
  PHONE_TOKEN_EXPIRY,
  PHONE_TOKEN_LABEL,
  type PhoneConnection
} from './mobile-link'

/**
 * The reader, reimplemented from `ConnectionCode.decode` of the phone client,
 * because that is the only assertion worth making here: a test that decoded
 * with the encoder's own helper would pass for a code no phone can read.
 *
 * It is deliberately strict in the same places the real one is: base64url
 * without padding, and a JSON object.
 */
function decodeLikeThePhone(code: string): Record<string, unknown> {
  expect(code.startsWith(CODE_PREFIX)).toBe(true)
  const body = code.slice(CODE_PREFIX.length)
  expect(body).not.toMatch(/[+/=]/)
  const padded = body.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>
}

function connection(overrides: Partial<PhoneConnection> = {}): PhoneConnection {
  return {
    server: 'https://cloud.example',
    user: 'ada@example.org',
    token: 'six word app token goes here',
    books: ['/carddav/8f21/contacts/'],
    expires: '2027-12-20T00:05:01+01:00',
    ...overrides
  }
}

describe('the code the phone reads', () => {
  it('carries every field the reader requires', () => {
    const payload = decodeLikeThePhone(encodeConnectionCode(connection()))

    expect(payload).toEqual({
      v: 1,
      server: 'https://cloud.example',
      user: 'ada@example.org',
      token: 'six word app token goes here',
      books: ['/carddav/8f21/contacts/'],
      expires: '2027-12-20T00:05:01+01:00'
    })
  })

  // The phone trims the trailing slash off the server and then builds every URL
  // as `server + book`, with the book starting at `/`. A code that kept the
  // slash would still work there, but the server string is also what the app
  // shows and stores, so it is normalised once, here.
  it('normalises the server to an origin without a trailing slash', () => {
    const payload = decodeLikeThePhone(
      encodeConnectionCode(connection({ server: 'https://cloud.example///' }))
    )

    expect(payload.server).toBe('https://cloud.example')
  })

  // A server with no token expiry is a fact to pass on. The field is left out
  // rather than sent as null, which the reader would take as a string.
  it('leaves out the expiry when the server reported none', () => {
    const payload = decodeLikeThePhone(encodeConnectionCode(connection({ expires: undefined })))

    expect('expires' in payload).toBe(false)
  })

  // btoa throws on anything above U+00FF, so a login with an accent used to be
  // a code that could not be built at all.
  it('survives a login that is not ASCII', () => {
    const payload = decodeLikeThePhone(encodeConnectionCode(connection({ user: 'begoña@casa.es' })))

    expect(payload.user).toBe('begoña@casa.es')
  })

  it('carries every address book, in order', () => {
    const books = ['/carddav/8f21/contacts/', '/carddav/8f21/work/', '/carddav/8f21/family/']

    const payload = decodeLikeThePhone(encodeConnectionCode(connection({ books })))

    expect(payload.books).toEqual(books)
  })

  it('drops blank book entries rather than sending them', () => {
    const payload = decodeLikeThePhone(
      encodeConnectionCode(connection({ books: ['', '/carddav/8f21/contacts/', '  '] }))
    )

    expect(payload.books).toEqual(['/carddav/8f21/contacts/'])
  })

  // The code is text a user may paste into a field on a phone, so it has to
  // survive the round trip through a clipboard and a QR: no padding, no
  // characters a URL or a shell would change.
  it('is url-safe text with no padding', () => {
    const code = encodeConnectionCode(connection({ books: ['/a/', '/b/', '/c/', '/d/'] }))

    expect(code.slice(CODE_PREFIX.length)).toMatch(/^[A-Za-z0-9_-]+$/)
  })
})

describe('a connection that cannot be encoded', () => {
  // The reader answers INCOMPLETE and the phone's user is told the code is
  // invalid, with no way to know which field was dropped. So this side refuses.
  it.each([
    ['server', connection({ server: '   ' })],
    ['user', connection({ user: '' })],
    ['token', connection({ token: '' })],
    ['books', connection({ books: [] })],
    ['books', connection({ books: ['', ' '] })]
  ])('is refused when %s is missing', (field, broken) => {
    expect(() => encodeConnectionCode(broken)).toThrowError(IncompleteConnectionError)

    try {
      encodeConnectionCode(broken)
    } catch (err) {
      expect((err as IncompleteConnectionError).missing).toContain(field)
    }
  })

  it('names every missing field at once, not the first one', () => {
    try {
      encodeConnectionCode({ server: '', user: '', token: '', books: [] })
      expect.unreachable('an empty connection was encoded')
    } catch (err) {
      expect((err as IncompleteConnectionError).missing).toEqual([
        'server',
        'user',
        'token',
        'books'
      ])
    }
  })
})

describe('what the phone will accept as a server', () => {
  it.each([
    ['https://cloud.example', true],
    ['HTTPS://cloud.example', true],
    ['  https://cloud.example  ', true],
    ['http://localhost:9200', false],
    ['http://cloud.example', false],
    ['cloud.example', false]
  ])('%s -> %s', (server, expected) => {
    expect(isSecureServer(server)).toBe(expected)
  })
})

describe('the token minted for a phone', () => {
  // Both are part of the contract with the server rather than preferences: the
  // label is how the pairing list finds the phone's tokens among the account's,
  // and the expiry is what the screen promises its user.
  it('is labelled apart from the ones this app uses for CardDAV', () => {
    expect(PHONE_TOKEN_LABEL).toBe('ocrm-mobile')
    expect(PHONE_TOKEN_LABEL).not.toBe('contacts-app')
  })

  it('lasts a year', () => {
    expect(PHONE_TOKEN_EXPIRY).toBe('8760h')
  })
})
