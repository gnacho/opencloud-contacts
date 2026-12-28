import { describe, it, expect } from 'vitest'
import { mailtoHref, telHref, webHref } from './links'

describe('mailtoHref', () => {
  it('keeps a normal address readable', () => {
    expect(mailtoHref('jane.doe@example.com')).toBe('mailto:jane.doe@example.com')
  })

  it('encodes characters that would add header fields or recipients', () => {
    expect(mailtoHref('a@b.de?bcc=evil@x.de&body=hi')).toBe(
      'mailto:a@b.de%3Fbcc%3Devil@x.de%26body%3Dhi'
    )
    expect(mailtoHref('a@b.de,evil@x.de')).toBe('mailto:a@b.de%2Cevil@x.de')
    expect(mailtoHref('a@b.de#x')).toBe('mailto:a@b.de%23x')
  })
})

describe('telHref - a number that can be dialled', () => {
  it('keeps a global number with its visual separators', () => {
    // The example from RFC 3966 section 1, verbatim. The separators are part
    // of the grammar and the RFC keeps them on purpose, so the URI stays
    // something a person can read back.
    expect(telHref('+1-201-555-0123')).toBe('tel:+1-201-555-0123')
    expect(telHref('+34.600.123.456')).toBe('tel:+34.600.123.456')
    expect(telHref('+49(30)1234567')).toBe('tel:+49(30)1234567')
  })

  it('drops the spaces E.123 recommends writing a number with', () => {
    // Section 5.1.1: tel URIs "MUST NOT use spaces in visual separators to
    // avoid excessive escaping". This is the case that made the old
    // implementation wrong, and it is the way most address books store a
    // number.
    expect(telHref('+34 600 123 456')).toBe('tel:+34600123456')
    expect(telHref('+1 (201) 555 0123')).toBe('tel:+1(201)5550123')
  })

  it('drops the whitespace around a number as well', () => {
    expect(telHref('  +34600123456\n')).toBe('tel:+34600123456')
    // A non-breaking space arrives from a card whose number was pasted out of
    // a web page, and reads as an ordinary one.
    expect(telHref('+34\u00a0600\u00a0123')).toBe('tel:+34600123')
    // So does a zero-width space, which reads as nothing at all: the number
    // looks perfectly ordinary in the field and in the card.
    expect(telHref('+34\u200b600123')).toBe('tel:+34600123')
  })

  it('drops the slash a German or French number is written with', () => {
    // "030/1234567" is how the number is printed, and the slash separates the
    // area code from the rest rather than carrying any of it.
    expect(telHref('030/1234567')).toBe('tel:0301234567')
    expect(telHref('+49 30/12 34 56')).toBe('tel:+4930123456')
  })

  it('keeps a local number, which needs no plus', () => {
    expect(telHref('5550123')).toBe('tel:5550123')
    expect(telHref('555-0123')).toBe('tel:555-0123')
  })

  it('keeps the star of a keypad code', () => {
    // A local number may hold "*" and "#", which is how a short code or a
    // carrier feature is stored.
    expect(telHref('*21')).toBe('tel:*21')
  })

  it('encodes the hash of a keypad code, which is the one thing it must', () => {
    // A literal "#" in an href is the start of the fragment as far as the
    // browser is concerned, so the digit never reaches the dialler. "%23" is
    // against the letter of section 3, which says the reserved characters are
    // not equivalent to their encoding, and is the only form that arrives.
    expect(telHref('*21#')).toBe('tel:*21%23')
    expect(telHref('#31#600123456')).toBe('tel:%2331%23600123456')
  })
})

describe('telHref - a number that cannot', () => {
  it('refuses a number written with letters', () => {
    // Section 5.1.2: the format does not support the keypad notation. Letters
    // cannot be dropped the way a space can, because "1-800-FLOWERS" would
    // become "1-800-", a number that exists and is not this one.
    expect(telHref('1-800-FLOWERS')).toBeNull()
    expect(telHref('+1-555-IETF-RFC')).toBeNull()
  })

  it('refuses one whose letters happen to be hex digits', () => {
    // A literal reading of phonedigit-hex accepts "1-800-FACADE" and rejects
    // "1-800-FLOWERS", which is an absurd place to draw the line for a phone
    // number. HEXDIG is in the grammar for the keypad identifiers of section
    // 5.1.3, not so that a number can be spelled out.
    expect(telHref('1-800-FACADE')).toBeNull()
    expect(telHref('DEAD-BEEF')).toBeNull()
  })

  it('refuses a number carrying URI delimiters', () => {
    // This is what the percent-encoding was there to stop, and refusing is a
    // stronger answer than encoding: the characters cannot appear at all.
    expect(telHref('+34600123456;ext=22')).toBeNull()
    expect(telHref('+34600123456?x=1')).toBeNull()
    expect(telHref('123#y')).toBeNull()
    expect(telHref('+34600,123')).toBeNull()
  })

  it('refuses a hash or a star after a plus, which the grammar does not allow', () => {
    // "*" and "#" are phonedigit-hex, which only appears in local-number.
    expect(telHref('+34*600')).toBeNull()
    expect(telHref('+34600#')).toBeNull()
  })

  it('refuses something with no digit in it at all', () => {
    expect(telHref('')).toBeNull()
    expect(telHref('   ')).toBeNull()
    expect(telHref('+')).toBeNull()
    expect(telHref('---')).toBeNull()
    expect(telHref('()')).toBeNull()
  })

  it('refuses a plus that is not at the front', () => {
    expect(telHref('34+600123456')).toBeNull()
    expect(telHref('00+34600')).toBeNull()
  })

  it('refuses an attempt to smuggle a scheme in', () => {
    expect(telHref('javascript:alert(1)')).toBeNull()
    expect(telHref('tel:+34600123456')).toBeNull()
  })
})

describe('webHref', () => {
  it('links an http or https address', () => {
    expect(webHref('https://ana.example')).toBe('https://ana.example/')
    expect(webHref('http://ana.example/path')).toBe('http://ana.example/path')
  })

  it('tolerates the whitespace a stored value arrives with', () => {
    expect(webHref('  https://ana.example  ')).toBe('https://ana.example/')
  })

  it('refuses any scheme that is not http or https', () => {
    expect(webHref('javascript:alert(1)')).toBeNull()
    expect(webHref('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(webHref('ftp://ana.example')).toBeNull()
    expect(webHref('mailto:ana@example.com')).toBeNull()
  })

  it('refuses what is not a URL at all', () => {
    expect(webHref('')).toBeNull()
    expect(webHref('   ')).toBeNull()
    expect(webHref('ana.example')).toBeNull()
    expect(webHref('https://')).toBeNull()
  })
})
