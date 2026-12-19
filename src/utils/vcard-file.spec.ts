import { describe, it, expect } from 'vitest'
import { parseVCardFile, splitVCardBlocks, contactsToVCardFile } from './vcard-file'
import { contactToVCard } from './vcard-builder'

// A realistic multi-card export, the shape every mainstream client writes when
// it exports a whole address book to one .vcf.
const MULTI_CARD = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'N:Doe;Jane;;;',
  'FN:Jane Doe',
  'EMAIL;TYPE=INTERNET,WORK:jane@example.com',
  'TEL;TYPE=CELL:+34 600 111 222',
  'UID:jane-001',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:3.0',
  'N:Schmidt;Anna;;;',
  'FN:Anna Schmidt',
  'ORG:Beispiel GmbH;Vertrieb',
  'TEL;TYPE=WORK:+49 30 555',
  'CATEGORIES:Kunden,Intern',
  'UID:anna-001',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:3.0',
  'N:Rossi;Marco;;;',
  'FN:Marco Rossi',
  'EMAIL;TYPE=HOME:marco@example.org',
  'UID:marco-001',
  'END:VCARD'
].join('\r\n')

describe('parseVCardFile', () => {
  it('imports every card of a multi-card .vcf', () => {
    const result = parseVCardFile(MULTI_CARD)
    expect(result.skipped).toEqual([])
    expect(result.imported.map((c) => c.uid)).toEqual(['jane-001', 'anna-001', 'marco-001'])
    expect(result.imported[0].displayName).toBe('Jane Doe')
    expect(result.imported[1].organization).toBe('Beispiel GmbH')
    expect(result.imported[1].categories).toEqual(['Kunden', 'Intern'])
  })

  it('normalises a vCard 4.0 input to 3.0 while keeping its fields', () => {
    const raw = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Max Mustermann',
      'N:Mustermann;Max;;;',
      'ORG:Beispiel GmbH;Vertrieb',
      'TITLE:Leiter',
      'TEL;PREF=1;VALUE=uri:tel:+49 30 901 820',
      'EMAIL;TYPE=WORK:max@example.org',
      'ADR;TYPE=HOME:;;Musterstraße 1;Berlin;;10115;DE',
      'BDAY:19900403',
      'PHOTO:data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'UID:davx5-001',
      'END:VCARD'
    ].join('\r\n')

    const { imported, skipped } = parseVCardFile(raw)
    expect(skipped).toEqual([])
    const contact = imported[0]

    // The 4.0 phone is a URI; the app model keeps the plain number.
    expect(contact.phones[0].value).toBe('+49 30 901 820')
    // The 4.0 data-URI photo is carried, and rebuilt as a 3.0 inline base64.
    expect(contact.photoUrl).toContain('data:image/png;base64,')

    const vcard3 = contactToVCard(contact)
    expect(vcard3.startsWith('BEGIN:VCARD\r\nVERSION:3.0')).toBe(true)
    expect(vcard3).toContain('TEL;TYPE=PREF:+49 30 901 820')
    expect(vcard3).toContain('EMAIL;TYPE=WORK:max@example.org')
    expect(vcard3).toContain('ORG:Beispiel GmbH;Vertrieb')
    expect(vcard3).toContain('PHOTO;ENCODING=b;TYPE=PNG:')

    // The 3.0 output parses back to the same model.
    const reparsed = parseVCardFile(vcard3)
    expect(reparsed.imported[0].displayName).toBe('Max Mustermann')
    expect(reparsed.imported[0].phones[0].value).toBe('+49 30 901 820')
  })

  it('reports a card that is empty instead of silently dropping it', () => {
    const raw = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Jane Doe',
      'UID:jane-001',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Marco Rossi',
      'UID:marco-001',
      'END:VCARD'
    ].join('\r\n')

    const { imported, skipped } = parseVCardFile(raw)
    expect(imported.map((c) => c.uid)).toEqual(['jane-001', 'marco-001'])
    expect(skipped).toEqual([{ index: 1, reason: 'empty vCard' }])
  })

  it('reports an unterminated card', () => {
    const raw = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Jane Doe',
      'UID:jane-001',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Never Closed'
    ].join('\r\n')

    const { imported, skipped } = parseVCardFile(raw)
    expect(imported.map((c) => c.uid)).toEqual(['jane-001'])
    expect(skipped).toEqual([{ index: 1, reason: 'unterminated vCard (missing END:VCARD)' }])
  })

  it('assigns a fresh UID to a card that has none, so the builder never throws', () => {
    const raw = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:No UID Person', 'END:VCARD'].join('\r\n')
    const { imported, skipped } = parseVCardFile(raw)
    expect(skipped).toEqual([])
    expect(imported[0].uid).toBeTruthy()
    // contactToVCard(esc(undefined)) would throw without a UID; this must not.
    expect(() => contactToVCard(imported[0])).not.toThrow()
    expect(contactToVCard(imported[0])).toContain(`UID:${imported[0].uid}`)
  })

  it('ignores text outside the cards (BOM, preamble)', () => {
    const raw = '\uFEFFsome preamble\r\n' + MULTI_CARD
    const { imported, skipped } = parseVCardFile(raw)
    expect(skipped).toEqual([])
    expect(imported).toHaveLength(3)
  })
})

describe('splitVCardBlocks', () => {
  it('returns one block per card', () => {
    const blocks = splitVCardBlocks(MULTI_CARD)
    expect(blocks).toHaveLength(3)
    expect(blocks[0]).toContain('BEGIN:VCARD')
    expect(blocks[0]).toContain('END:VCARD')
    expect(blocks[2]).toContain('UID:marco-001')
  })
})

describe('contactsToVCardFile', () => {
  it('serialises a whole book as one multi-card file that re-imports', () => {
    const { imported } = parseVCardFile(MULTI_CARD)
    const file = contactsToVCardFile(imported)
    const reimported = parseVCardFile(file)
    expect(reimported.skipped).toEqual([])
    expect(reimported.imported.map((c) => c.uid)).toEqual([
      'jane-001',
      'anna-001',
      'marco-001'
    ])
  })
})
