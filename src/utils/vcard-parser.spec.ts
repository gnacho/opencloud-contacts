import { describe, expect, it } from 'vitest'
import {
  firstFailedPropstatStatus,
  parseAddressBookPropfind,
  parseCardDAVReport,
  parseVCard
} from './vcard-parser'
import { contactToVCard } from './vcard-builder'

describe('parseVCard', () => {
  it('parses a minimal contact', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'UID:abc-123',
        'FN:Jane Doe',
        'N:Doe;Jane;;;',
        'EMAIL:jane@example.com',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.uid).toBe('abc-123')
    expect(contact.displayName).toBe('Jane Doe')
    expect(contact.firstName).toBe('Jane')
    expect(contact.lastName).toBe('Doe')
    expect(contact.emails).toEqual([{ value: 'jane@example.com', type: undefined }])
  })

  it('falls back to a generated display name when FN is missing', () => {
    const contact = parseVCard(
      ['BEGIN:VCARD', 'VERSION:3.0', 'N:Doe;Jane;;;', 'END:VCARD'].join('\r\n'),
      'fallback-id'
    )

    expect(contact.displayName).toBe('Jane Doe')
  })

  it('parses typed email, phone, address, website and birthday fields', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'EMAIL;TYPE=WORK,INTERNET:jane@example.com',
        'TEL;TYPE=CELL:+49 123',
        'ADR;TYPE=HOME:;;Main St 1;Berlin;BE;10115;DE',
        'URL:https://example.com',
        'BDAY:19900403',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.emails).toEqual([{ value: 'jane@example.com', type: 'WORK,INTERNET' }])
    expect(contact.phones).toEqual([{ value: '+49 123', type: 'CELL' }])
    expect(contact.addresses).toEqual([
      {
        street: 'Main St 1',
        city: 'Berlin',
        region: 'BE',
        postalCode: '10115',
        country: 'DE',
        type: 'HOME'
      }
    ])
    expect(contact.websites).toEqual([{ value: 'https://example.com' }])
    expect(contact.birthday).toBe('19900403')
  })

  it('accepts inline base64 photos and rejects external photo URIs', () => {
    const base64Contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'PHOTO;ENCODING=BASE64;TYPE=JPEG:AAABBB',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )
    const dataUriContact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'PHOTO;VALUE=URI:data:image/png;base64,CCCDDD',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )
    // External http URLs must be discarded to prevent third-party tracking
    const externalUriContact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'PHOTO;VALUE=URI:https://example.com/avatar.jpg',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(base64Contact.photoUrl).toBe('data:image/jpeg;base64,AAABBB')
    expect(dataUriContact.photoUrl).toBe('data:image/png;base64,CCCDDD')
    expect(externalUriContact.photoUrl).toBeUndefined()
  })

  it('uses only the first TYPE value when PHOTO has multiple TYPE tokens', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'PHOTO;ENCODING=BASE64;TYPE=JPEG,PNG:AAABBB',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )
    expect(contact.photoUrl).toBe('data:image/jpeg;base64,AAABBB')
  })

  it('unescapes escaped values in structured and text fields', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Doe\\, Jane',
        'N:Doe\\, Jr;Jane;;;',
        'NOTE:Line 1\\nLine 2',
        'ORG:ACME\\; Inc;R&D',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.displayName).toBe('Doe, Jane')
    expect(contact.lastName).toBe('Doe, Jr')
    expect(contact.note).toBe('Line 1\nLine 2')
    expect(contact.organization).toBe('ACME; Inc')
    expect(contact.department).toBe('R&D')
  })

  it('parses legacy bare TYPE parameters', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'EMAIL;INTERNET;WORK:jane@example.com',
        'TEL;CELL:+49123',
        'ADR;HOME:;;Main St;Berlin;;;DE',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.emails[0].type).toBe('INTERNET,WORK')
    expect(contact.phones[0].type).toBe('CELL')
    expect(contact.addresses[0].type).toBe('HOME')
  })

  it('parses department from ORG and custom fields', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'ORG:ACME;Engineering',
        'X-CUSTOM1:foo',
        'X-CUSTOM3:bar',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.organization).toBe('ACME')
    expect(contact.department).toBe('Engineering')
    expect(contact.custom1).toBe('foo')
    expect(contact.custom3).toBe('bar')
    expect(contact.custom2).toBeUndefined()
  })

  it('correctly decodes folded QUOTED-PRINTABLE soft-break lines', () => {
    const contact = parseVCard(
      'BEGIN:VCARD\r\nVERSION:3.0\r\nFN;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:M=C3=BCller=\r\n =20Test\r\nEND:VCARD',
      'fallback-id'
    )
    expect(contact.displayName).toBe('Müller Test')
  })
})

// Apple clients write one group per data line ("item1.EMAIL", "item2.TEL") and
// label it with a separate "itemN.X-ABLabel" line, which is what RFC 6350 §3.3
// describes. Every grouped property used to be dropped, and because the field
// never reached the Contact, saving the contact afterwards erased it from the
// server too: the card came back with only the ungrouped TEL.
describe('parseVCard - grouped properties', () => {
  const iosCard = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'PRODID:-//Apple Inc.//iPhone OS 17.5//EN',
    'N:Doe;Jane;;;',
    'FN:Jane Doe',
    'ORG:Acme;',
    'item1.EMAIL;type=INTERNET;type=pref:jane@example.com',
    'item1.X-ABLabel:_$!<Home>!$_',
    'item2.TEL;type=CELL;type=pref:+34 600 111 222',
    'item2.X-ABLabel:_$!<Mobile>!$_',
    'item3.URL:https://example.com',
    'item4.ADR;type=HOME:;;Main St 1;Berlin;;10115;DE',
    'item5.NOTE:Met at the conference',
    'TEL;type=WORK:+34 900 000 000',
    'END:VCARD'
  ].join('\r\n')

  it('reads every grouped property', () => {
    const contact = parseVCard(iosCard, 'fallback-id')

    expect(contact.emails.map((e) => e.value)).toEqual(['jane@example.com'])
    expect(contact.phones.map((p) => p.value)).toEqual(['+34 600 111 222', '+34 900 000 000'])
    expect(contact.websites).toMatchObject([{ value: 'https://example.com' }])
    expect(contact.addresses).toHaveLength(1)
    expect(contact.addresses[0].street).toBe('Main St 1')
    expect(contact.note).toBe('Met at the conference')
  })

  it('writes them back, so saving no longer erases them from the server', () => {
    const rebuilt = contactToVCard(parseVCard(iosCard, 'fallback-id'))

    expect(rebuilt).toContain('jane@example.com')
    expect(rebuilt).toContain('+34 600 111 222')
    expect(rebuilt).toContain('URL:https://example.com')
    expect(rebuilt).toContain('NOTE:Met at the conference')
    expect(rebuilt).toContain('ADR;TYPE=HOME:;;Main St 1;Berlin;;10115;DE')
  })

  it('survives a group name with dots and a grouped unknown property', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Group Test',
        'com.apple.abcdef.TEL;type=CELL:+34 611 222 333',
        'item1.X-ABLabel:_$!<Custom>!$_',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.phones.map((p) => p.value)).toEqual(['+34 611 222 333'])
  })
})

// Apple clients and Thunderbird write repeated parameters, e.g.
// "TEL;type=CELL;type=pref:+34 600 111 222". A plain object kept only the last
// one, so the phone was stored as type "pref" (labelled "pref" instead of
// "Mobile") and saving normalised the card to "TEL;TYPE=pref", losing CELL.
describe('parseVCard - base64 payloads next to other properties', () => {
  it('does not swallow a grouped property that follows a photo', () => {
    // Base64 padding ends the line in "=", which is also how quoted-printable
    // marks a soft break, so the next line is only safe if it is recognised as
    // a property. iOS writes "item1.X-ABLABEL", in lower case and with a group
    // prefix, and that used to be eaten by the photo.
    const payload = `${'a'.repeat(78)}==`
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        `PHOTO;ENCODING=b;TYPE=JPEG:${payload}`,
        'item1.X-ABLABEL:Work direct',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.photoUrl).toBe(`data:image/jpeg;base64,${payload}`)
    expect(contact.unrecognized).toEqual(['item1.X-ABLABEL:Work direct'])
  })

  it('still joins a real quoted-printable soft break', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'NOTE;ENCODING=QUOTED-PRINTABLE:first half=',
        'second half',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.note).toBe('first halfsecond half')
  })
})

describe('parseVCard - repeated parameters', () => {
  it('keeps every value of a repeated parameter as a list', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'TEL;type=CELL;type=pref:+34 600 111 222',
        'TEL;type=WORK;type=VOICE:+34 622 333 444',
        'EMAIL;type=INTERNET;type=pref:jane@example.com',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    // PREF leaves the type and becomes the flag it is, rather than being
    // dropped: the preferred entry stays preferred when the card is saved.
    expect(contact.phones).toEqual([
      { value: '+34 600 111 222', type: 'CELL', pref: true },
      { value: '+34 622 333 444', type: 'WORK,VOICE' }
    ])
    expect(contact.emails).toEqual([{ value: 'jane@example.com', type: 'INTERNET', pref: true }])
  })

  it('still accepts a single comma-separated TYPE list', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'TEL;TYPE=CELL,VOICE:+34 611 222 333',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.phones).toEqual([{ value: '+34 611 222 333', type: 'CELL,VOICE' }])
  })

  it('treats PREF as the flag it is instead of labelling the entry "pref"', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'TEL;TYPE=pref:+34 611 222 333',
        'TEL;PREF;CELL:+34 644 555 666',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.phones).toEqual([
      { value: '+34 611 222 333', type: undefined, pref: true },
      { value: '+34 644 555 666', type: 'CELL', pref: true }
    ])
  })

  it('writes the meaningful type back, so saving keeps it on the server', () => {
    const rebuilt = contactToVCard(
      parseVCard(
        [
          'BEGIN:VCARD',
          'VERSION:3.0',
          'FN:Jane Doe',
          'item2.TEL;type=CELL;type=pref:+34 600 111 222',
          'END:VCARD'
        ].join('\r\n'),
        'fallback-id'
      )
    )

    // The type is the type and PREF rides beside it, in upper case and at the
    // end: a lower case "pref" in the middle of the list is how it used to be
    // mistaken for a type.
    expect(rebuilt).toContain('TEL;TYPE=CELL,PREF:+34 600 111 222')
    expect(rebuilt).not.toContain('pref')
  })
})

describe('parseVCard - vCard 4.0 tel URIs and full ADR', () => {
  it('strips the tel: scheme from a VALUE=uri phone, keeping PREF as the flag', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:4.0',
        'FN:Jane',
        'TEL;PREF=1;VALUE=uri:tel:+34600111222',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.phones).toEqual([{ value: '+34600111222', type: undefined, pref: true }])
  })

  it('strips the tel: scheme even when VALUE=uri is absent', () => {
    const contact = parseVCard(
      ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Jane', 'TEL:tel:+34600111222', 'END:VCARD'].join('\r\n'),
      'fallback-id'
    )

    expect(contact.phones).toEqual([{ value: '+34600111222', type: undefined }])
  })

  it('keeps PO box and unit of an ADR and writes them back on save', () => {
    const raw = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Jane',
      'ADR;TYPE=HOME:PO Box 5;Apt 3;Main St 1;Berlin;;10115;DE',
      'END:VCARD'
    ].join('\r\n')
    const contact = parseVCard(raw, 'fallback-id')

    expect(contact.addresses).toEqual([
      {
        poBox: 'PO Box 5',
        extended: 'Apt 3',
        street: 'Main St 1',
        city: 'Berlin',
        region: undefined,
        postalCode: '10115',
        country: 'DE',
        type: 'HOME'
      }
    ])
    expect(contactToVCard(contact)).toContain(
      'ADR;TYPE=HOME:PO Box 5;Apt 3;Main St 1;Berlin;;10115;DE'
    )
  })

  it('keeps a vCard 3.0 ADR intact through a round-trip', () => {
    const raw = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Jane',
      'ADR;TYPE=WORK:Box 1;Floor 2;Street 3;City;ST;12345;US',
      'END:VCARD'
    ].join('\r\n')
    const contact = parseVCard(raw, 'fallback-id')

    expect(contact.addresses[0]).toMatchObject({ poBox: 'Box 1', extended: 'Floor 2' })
    expect(contactToVCard(contact)).toContain(
      'ADR;TYPE=WORK:Box 1;Floor 2;Street 3;City;ST;12345;US'
    )
  })
})

describe('parseVCard - unknown parameters are not value types (issue #49)', () => {
  it('does not treat LABEL, MEDIATYPE, ALTID, SORT-AS or PID as the type', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'ADR;LABEL="Work address":;;Main St 1;Berlin;;10115;DE',
        'TEL;MEDIATYPE=audio/basic:+49 123',
        'EMAIL;ALTID=2:jane@example.com',
        'TEL;SORT-AS="Doe":+49 456',
        'EMAIL;PID=1.1:john@example.com',
        'UID:unknown-params-001',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.addresses[0].type).toBeUndefined()
    expect(contact.phones[0].type).toBeUndefined()
    expect(contact.emails[0].type).toBeUndefined()
    expect(contact.phones[1].type).toBeUndefined()
    expect(contact.emails[1].type).toBeUndefined()
  })

  it('still resolves real bare-flag types and never writes the unknown parameter as TYPE', () => {
    const raw = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Jane Doe',
      'ADR;LABEL="Work":;;Main St 1;Berlin;;10115;DE',
      'TEL;CELL:+49 123',
      'END:VCARD'
    ].join('\r\n')
    const contact = parseVCard(raw, 'fallback-id')
    const rebuilt = contactToVCard(contact)

    expect(contact.addresses[0].type).toBeUndefined() // LABEL is not a type
    expect(contact.phones[0].type).toBe('CELL')
    expect(rebuilt).not.toContain('TYPE=LABEL')
    expect(rebuilt).toContain('TEL;TYPE=CELL:+49 123')
  })
})

describe('parseCardDAVReport', () => {
  it('extracts href, etag and vcard payloads from namespaced report XML', () => {
    const xml = `
      <d:multistatus xmlns:d="DAV:" xmlns:cr="urn:ietf:params:xml:ns:carddav">
        <d:response>
          <d:href>/carddav/book/jane.vcf</d:href>
          <d:propstat>
            <d:prop>
              <d:getetag>"abc-123"</d:getetag>
              <cr:address-data>BEGIN:VCARD
VERSION:3.0
FN:Jane Doe
END:VCARD</cr:address-data>
            </d:prop>
          </d:propstat>
        </d:response>
        <d:response>
          <d:href>/carddav/book/john.vcf</d:href>
          <d:propstat>
            <d:prop>
              <getetag>"def-456"</getetag>
              <cr:address-data>BEGIN:VCARD
VERSION:3.0
FN:John Doe
END:VCARD</cr:address-data>
            </d:prop>
          </d:propstat>
        </d:response>
      </d:multistatus>
    `

    expect(parseCardDAVReport(xml)).toEqual([
      {
        href: '/carddav/book/jane.vcf',
        vcardRaw: 'BEGIN:VCARD\nVERSION:3.0\nFN:Jane Doe\nEND:VCARD',
        etag: '"abc-123"'
      },
      {
        href: '/carddav/book/john.vcf',
        vcardRaw: 'BEGIN:VCARD\nVERSION:3.0\nFN:John Doe\nEND:VCARD',
        etag: '"def-456"'
      }
    ])
  })

  it('leaves etag undefined when the report carries no getetag', () => {
    const xml = `
      <d:multistatus xmlns:d="DAV:" xmlns:cr="urn:ietf:params:xml:ns:carddav">
        <d:response>
          <d:href>/carddav/book/jane.vcf</d:href>
          <d:propstat>
            <d:prop>
              <cr:address-data>BEGIN:VCARD
VERSION:3.0
FN:Jane Doe
END:VCARD</cr:address-data>
            </d:prop>
          </d:propstat>
        </d:response>
      </d:multistatus>
    `

    expect(parseCardDAVReport(xml)).toEqual([
      {
        href: '/carddav/book/jane.vcf',
        vcardRaw: 'BEGIN:VCARD\nVERSION:3.0\nFN:Jane Doe\nEND:VCARD'
      }
    ])
  })

  it('decodes an escaped ampersand in the href', () => {
    // The href is XML text like everything else, so a collection path with an
    // ampersand in it arrives escaped. An undecoded "&amp;" in the path would
    // be sent back verbatim on the next PUT and would not resolve.
    const xml = `
      <d:multistatus xmlns:d="DAV:" xmlns:cr="urn:ietf:params:xml:ns:carddav">
        <d:response>
          <d:href>/carddav/u-1/work%20&amp;%20home/jane.vcf</d:href>
          <d:propstat>
            <d:prop>
              <cr:address-data>BEGIN:VCARD
VERSION:3.0
FN:Jane Doe
END:VCARD</cr:address-data>
            </d:prop>
          </d:propstat>
        </d:response>
      </d:multistatus>
    `

    expect(parseCardDAVReport(xml)[0].href).toBe('/carddav/u-1/work%20&%20home/jane.vcf')
  })

  it('does not decode an entity twice', () => {
    // A NOTE whose literal content is "&lt;b&gt;" is escaped once more on the
    // wire, as "&amp;lt;b&amp;gt;". Decoding "&amp;" before the others turns it
    // into "&lt;b&gt;" and then into "<b>", which is not what the user typed
    // and which smuggles markup into a field that had none. Unescaping has to
    // run from the most specific entity down to the ampersand itself.
    const xml = `
      <d:multistatus xmlns:d="DAV:" xmlns:cr="urn:ietf:params:xml:ns:carddav">
        <d:response>
          <d:href>/carddav/book/jane.vcf</d:href>
          <d:propstat>
            <d:prop>
              <cr:address-data>BEGIN:VCARD
VERSION:3.0
FN:Jane Doe
NOTE:&amp;lt;b&amp;gt;
END:VCARD</cr:address-data>
            </d:prop>
          </d:propstat>
        </d:response>
      </d:multistatus>
    `

    expect(parseCardDAVReport(xml)[0].vcardRaw).toContain('NOTE:&lt;b&gt;')
  })
})

describe('firstFailedPropstatStatus', () => {
  const body = (...statuses: string[]) => `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:href>/carddav/u-1/b/</d:href>
${statuses
  .map(
    (st) => `    <d:propstat>
      <d:prop><d:displayname/></d:prop>
      <d:status>HTTP/1.1 ${st}</d:status>
    </d:propstat>`
  )
  .join('\n')}
  </d:response>
</d:multistatus>`

  it('finds the refusal a 207 is carrying', () => {
    expect(firstFailedPropstatStatus(body('403 Forbidden'))).toBe(403)
  })

  it('says nothing when every property was set', () => {
    expect(firstFailedPropstatStatus(body('200 OK'))).toBeNull()
  })

  it('reports the failure rather than the success beside it', () => {
    // RFC 4918 section 9.2: the instructions either all run or none do, so one
    // 424 next to a 200 is a request that did nothing.
    expect(firstFailedPropstatStatus(body('200 OK', '424 Failed Dependency'))).toBe(424)
  })

  it('reads any refusal code, not just the one it was written for', () => {
    expect(firstFailedPropstatStatus(body('409 Conflict'))).toBe(409)
    expect(firstFailedPropstatStatus(body('423 Locked'))).toBe(423)
  })

  it('says nothing about a body it cannot read', () => {
    // Not evidence of a failure: guessing one here would break renames against
    // a server whose Multi-Status this app does not understand.
    expect(
      firstFailedPropstatStatus('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"/>')
    ).toBeNull()
    expect(firstFailedPropstatStatus('')).toBeNull()
    expect(firstFailedPropstatStatus('not xml at all')).toBeNull()
  })

  it('reads a propstat whichever namespace prefix it wears', () => {
    const prefixed = `<D:multistatus xmlns:D="DAV:"><D:response><D:propstat>
      <D:status>HTTP/1.1 403 Forbidden</D:status>
    </D:propstat></D:response></D:multistatus>`
    expect(firstFailedPropstatStatus(prefixed)).toBe(403)
    const bare = `<multistatus><response><propstat>
      <status>HTTP/1.1 403 Forbidden</status>
    </propstat></response></multistatus>`
    expect(firstFailedPropstatStatus(bare)).toBe(403)
  })

  it('keeps looking past a propstat that has no status', () => {
    // Measured: skipping the first one by returning instead of continuing kept
    // the whole suite green, so a refusal behind a statusless propstat went
    // unseen and the rename was reported as done again.
    const mixed = `<d:multistatus xmlns:d="DAV:"><d:response>
      <d:propstat><d:prop><d:displayname/></d:prop></d:propstat>
      <d:propstat><d:status>HTTP/1.1 403 Forbidden</d:status></d:propstat>
    </d:response></d:multistatus>`
    expect(firstFailedPropstatStatus(mixed)).toBe(403)
  })

  it('ignores a propstat with no status at all', () => {
    const noStatus = `<d:multistatus xmlns:d="DAV:"><d:response><d:propstat>
      <d:prop><d:displayname/></d:prop>
    </d:propstat></d:response></d:multistatus>`
    expect(firstFailedPropstatStatus(noStatus)).toBeNull()
  })
})

describe('parseAddressBookPropfind', () => {
  it('finds namespaced address books in propfind responses', () => {
    const xml = `
      <d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
        <d:response>
          <d:href>/carddav/users/alice/contacts/</d:href>
          <d:propstat>
            <d:prop>
              <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
            </d:prop>
          </d:propstat>
        </d:response>
        <d:response>
          <d:href>/carddav/users/alice/</d:href>
          <d:propstat>
            <d:prop>
              <d:resourcetype><d:collection/></d:resourcetype>
            </d:prop>
          </d:propstat>
        </d:response>
      </d:multistatus>`

    const result = parseAddressBookPropfind(xml)
    expect(result).toEqual([{ href: '/carddav/users/alice/contacts/' }])
  })

  it('keeps the display name the server reports', () => {
    // Verbatim from davcloud, which is the server this app is deployed
    // against: the rename it implements is a PROPPATCH of DAV:displayname,
    // and the collection path never moves. So the display name is the only
    // thing that follows a rename, and dropping it meant the UI went on
    // labelling a book with a name the user had already changed.
    const xml = `
      <d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
        <d:response>
          <d:href>/carddav/u-1/def-addressbook/</d:href>
          <d:propstat>
            <d:prop>
              <d:displayname>Family &amp; friends</d:displayname>
              <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
            </d:prop>
          </d:propstat>
        </d:response>
      </d:multistatus>`

    expect(parseAddressBookPropfind(xml)).toEqual([
      { href: '/carddav/u-1/def-addressbook/', displayName: 'Family & friends' }
    ])
  })

  it('reports no display name when the collection has none', () => {
    // A book with no displayname set is normal, and must be distinguishable
    // from one named the empty string: the caller falls back to the last path
    // segment only in the first case.
    const xml = `
      <d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
        <d:response>
          <d:href>/carddav/u-1/contacts/</d:href>
          <d:propstat>
            <d:prop>
              <d:displayname/>
              <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
            </d:prop>
          </d:propstat>
        </d:response>
      </d:multistatus>`

    expect(parseAddressBookPropfind(xml)).toEqual([{ href: '/carddav/u-1/contacts/' }])
  })

  it('does not take the display name of a sibling collection', () => {
    // The display name has to come from inside the same response block as the
    // href. A regex run over the whole document would pair the first name it
    // found with every book.
    const xml = `
      <d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
        <d:response>
          <d:href>/carddav/u-1/</d:href>
          <d:propstat>
            <d:prop>
              <d:displayname>alice</d:displayname>
              <d:resourcetype><d:collection/></d:resourcetype>
            </d:prop>
          </d:propstat>
        </d:response>
        <d:response>
          <d:href>/carddav/u-1/work/</d:href>
          <d:propstat>
            <d:prop>
              <d:displayname>Work</d:displayname>
              <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
            </d:prop>
          </d:propstat>
        </d:response>
        <d:response>
          <d:href>/carddav/u-1/private/</d:href>
          <d:propstat>
            <d:prop>
              <d:displayname>Private</d:displayname>
              <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
            </d:prop>
          </d:propstat>
        </d:response>
      </d:multistatus>`

    expect(parseAddressBookPropfind(xml)).toEqual([
      { href: '/carddav/u-1/work/', displayName: 'Work' },
      { href: '/carddav/u-1/private/', displayName: 'Private' }
    ])
  })
})

describe('parseVCard - group cards (KIND:group)', () => {
  it('reads a vCard 4.0 group and its urn:uuid members', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:4.0',
        'FN:Friends',
        'KIND:group',
        'MEMBER:urn:uuid:11111111-1111-1111-1111-111111111111',
        'MEMBER:urn:uuid:22222222-2222-2222-2222-222222222222',
        'UID:group-001',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.kind).toBe('group')
    expect(contact.members).toEqual([
      'urn:uuid:11111111-1111-1111-1111-111111111111',
      'urn:uuid:22222222-2222-2222-2222-222222222222'
    ])
  })

  it('reads Apple vCard 3.0 spelling of the same card', () => {
    const contact = parseVCard(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Friends',
        'X-ADDRESSBOOKSERVER-KIND:group',
        'X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:11111111-1111-1111-1111-111111111111',
        'UID:group-002',
        'END:VCARD'
      ].join('\r\n'),
      'fallback-id'
    )

    expect(contact.kind).toBe('group')
    expect(contact.members).toEqual(['urn:uuid:11111111-1111-1111-1111-111111111111'])
  })

  it('leaves a non-group KIND in the preserved lines, not in kind', () => {
    const raw = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Jane',
      'KIND:individual',
      'UID:jane-001',
      'END:VCARD'
    ].join('\r\n')
    const contact = parseVCard(raw, 'fallback-id')

    expect(contact.kind).toBeUndefined()
    expect(contact.unrecognized).toContain('KIND:individual')
  })
})

/**
 * Written from a mutation sweep: each of these is the test that was missing
 * when a branch of the parser was flipped and the suite stayed green. The
 * shipped code already behaved this way in every case but the type label.
 */
describe('parseVCard, the edges a sweep found unguarded', () => {
  const card = (...body: string[]) =>
    ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Jane', ...body, 'END:VCARD'].join('\r\n')
  /** Same card with LF only, which is what some exporters write. */
  const lfCard = (...body: string[]) =>
    ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Jane', ...body, 'END:VCARD'].join('\n')

  it('unfolds a line folded with LF alone, not only with CRLF', () => {
    // A card with no CR at all still has folded lines, and a parser that only
    // knows CRLF leaves the continuation as a separate property, which is then
    // unknown and dropped.
    // The folding space is the marker, not part of the value (RFC 6350 §3.2),
    // so a word split across the fold comes back whole.
    const contact = parseVCard(lfCard('NOTE:unfol', ' ded note'), 'u')
    expect(contact.note).toBe('unfolded note')
  })

  it('reads \\N as a newline, the same as \\n', () => {
    // RFC 6350 §3.4 allows either case, and clients do write the upper one.
    expect(parseVCard(card('NOTE:line1\\Nline2'), 'u').note).toBe('line1\nline2')
    expect(parseVCard(card('NOTE:line1\\nline2'), 'u').note).toBe('line1\nline2')
  })

  it('unescapes a doubled backslash down to one', () => {
    expect(parseVCard(card('NOTE:path C:\\\\temp'), 'u').note).toBe('path C:\\temp')
  })

  it('survives a structured value that ends in a lone backslash', () => {
    // Only the structured values go through the split, so this has to be one of
    // them: without the bounds check the split reads past the end and appends
    // `undefined` to the last component.
    const contact = parseVCard(card('ADR;TYPE=HOME:;;Street 1;City;;;ES\\'), 'u')
    expect(contact.addresses?.[0]?.country).not.toContain('undefined')
    expect(contact.addresses?.[0]?.street).toBe('Street 1')
    // And a plain text value, which does not go through the split at all.
    expect(parseVCard(card('NOTE:trailing\\'), 'u').note).not.toContain('undefined')
  })

  it('keeps an escape sequence intact across a structured split', () => {
    // ADR is split on ';' before being unescaped, so the split has to carry the
    // backslash through or the newline inside a street is lost on the way.
    const contact = parseVCard(card('ADR;TYPE=HOME:;;Street 1\\nFloor 2;City;;;ES'), 'u')
    expect(contact.addresses?.[0]?.street).toBe('Street 1\nFloor 2')
  })

  it('reads property names written in lower case', () => {
    // A name that does not match is an unknown property: the field never
    // reaches the contact, and saving then erases it from the server.
    const contact = parseVCard(
      ['begin:vcard', 'version:3.0', 'fn:Jane Lower', 'email;type=work:j@x.com', 'end:vcard'].join(
        '\r\n'
      ),
      'u'
    )
    expect(contact.displayName).toBe('Jane Lower')
    expect(contact.emails?.[0]?.value).toBe('j@x.com')
  })

  it('reads PREF as the flag it is even with a space after the comma', () => {
    const contact = parseVCard(card('TEL;TYPE=CELL, PREF:+34600'), 'u')
    expect(contact.phones?.[0]?.pref).toBe(true)
  })

  it('strips whitespace out of base64 photo data', () => {
    const contact = parseVCard(card('PHOTO;ENCODING=BASE64;TYPE=JPEG:AAEC AwQF'), 'u')
    expect(contact.photoUrl).toBe('data:image/jpeg;base64,AAECAwQF')
  })

  /**
   * The one real defect the sweep found: `resolveType` compared tokens without
   * trimming while `isPreferred` trimmed, so the two disagreed about the same
   * parameter and PREF reached the label the comment says it must stay out of.
   */
  it.each([
    ['TYPE=CELL,PREF', 'CELL'],
    ['TYPE=CELL, PREF', 'CELL'],
    ['TYPE=PREF, CELL', 'CELL'],
    ['TYPE=WORK, VOICE', 'WORK,VOICE'],
    ['TYPE=CELL, pref', 'CELL']
  ])('keeps PREF and stray spaces out of the type label (%s)', (param, expected) => {
    expect(parseVCard(card(`TEL;${param}:+34600`), 'u').phones?.[0]?.type).toBe(expected)
  })

  it.each([
    ['TEL;type=cell:+34600', 'CELL'],
    ['TEL;TYPE=Work:+34600', 'WORK'],
    ['TEL;cell:+34600', 'CELL'],
    ['TEL;TYPE=cell,pref:+34600', 'CELL']
  ])('upper-cases the type so it matches the options the dialogs offer (%s)', (line, expected) => {
    expect(parseVCard(card(line), 'u').phones?.[0]?.type).toBe(expected)
  })

  it('does not upper-case parameters it does not model', () => {
    // Those are re-emitted verbatim by the builder, so normalising them would
    // rewrite the user's own value on the way back out.
    const contact = parseVCard(card('TEL;X-ABLABEL=Casa de Ana:+34600'), 'u')
    expect(contact.phones?.[0]?.extraParams).toContain('X-ABLABEL=Casa de Ana')
  })
})

describe('quoted-printable', () => {
  const note = (...lines: string[]) =>
    parseVCard(['BEGIN:VCARD', 'VERSION:2.1', 'FN:A', ...lines, 'END:VCARD'].join('\n'), 'u').note

  it('joins a long value in a file with LF line ends', () => {
    expect(
      note(
        'NOTE;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:Primera parte=',
        '=20en la l=C3=ADnea: fin'
      )
    ).toBe('Primera parte en la línea: fin')
  })

  it('joins a next line that looks like a property', () => {
    expect(note('NOTE;ENCODING=QUOTED-PRINTABLE:Hora=', 'fin: 10')).toBe('Horafin: 10')
  })

  it('reads the 2.1 form with no ENCODING= in front', () => {
    expect(note('NOTE;QUOTED-PRINTABLE;CHARSET=UTF-8:l=C3=ADnea')).toBe('línea')
  })

  it.each([
    ['ISO-8859-1', 'l=EDnea', 'línea'],
    ['windows-1251', '=CF=F0=E8', 'При'],
    ['Shift_JIS', '=93=FA', '日']
  ])('reads the charset the card names, %s', (charset, value, text) => {
    expect(note(`NOTE;ENCODING=QUOTED-PRINTABLE;CHARSET=${charset}:${value}`)).toBe(text)
  })

  it('does not fail on a charset nobody knows', () => {
    expect(note('NOTE;ENCODING=QUOTED-PRINTABLE;CHARSET=x-none:a=20b')).toBe('a b')
  })
})
