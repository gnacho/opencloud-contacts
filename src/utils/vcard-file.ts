import { parseVCard } from './vcard-parser'
import { contactToVCard } from './vcard-builder'
import { newUid } from './uid'
import type { Contact } from '../types/contact'

/**
 * Import and export of vCard files. A `.vcf` holding several cards is the
 * norm, not the exception (every mainstream client exports the whole book as
 * one file), so the importer splits on BEGIN:VCARD/END:VCARD and reports each
 * card it could not use instead of dropping it silently.
 *
 * The import path is parse -> build, never the raw text: the app writes
 * VERSION:3.0 (RFC 2426) and the parser normalises 4.0 inputs (RFC 6350) into
 * the same model, so a 4.0 card is stored as 3.0 while keeping its fields.
 */

export interface VCardFileImportResult {
  /** Parsed contacts, ready to be rebuilt as 3.0 and uploaded. */
  imported: Contact[]
  /** Cards that were not usable, with a reason each. `index` is the 0-based
   *  position among the cards in the file (complete ones first). */
  skipped: { index: number; reason: string }[]
}

/**
 * Split a file into individual vCard blocks (BEGIN:VCARD .. END:VCARD).
 * Text outside those blocks - a BOM, a preamble, trailing whitespace - is not
 * a card and is ignored. An unterminated card (BEGIN without END) produces no
 * block here; parseVCardFile counts and reports it.
 */
export function splitVCardBlocks(raw: string): string[] {
  const text = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
  const blocks: string[] = []
  const endRe = /END:VCARD/gi
  let searchFrom = 0
  let endMatch: RegExpExecArray | null
  while ((endMatch = endRe.exec(text)) !== null) {
    const end = endMatch.index + endMatch[0].length
    const chunk = text.slice(searchFrom, end)
    const begin = chunk.search(/BEGIN:VCARD/i)
    if (begin !== -1) blocks.push(chunk.slice(begin))
    searchFrom = end
  }
  return blocks
}

/**
 * A card with nothing but envelope lines (BEGIN/END/VERSION/UID) and blanks is
 * not a contact; a bare FN is enough to be one. "Content" is any other
 * property line, matched with the same group-prefix stripping the parser uses.
 */
function hasContent(block: string): boolean {
  const envelope = new Set(['BEGIN', 'END', 'VERSION', 'UID'])
  return block.split(/\r?\n/).some((line) => {
    const colon = line.indexOf(':')
    if (colon === -1) return false
    const raw = line.slice(0, colon)
    const name = (
      raw.lastIndexOf('.') === -1 ? raw : raw.slice(raw.lastIndexOf('.') + 1)
    ).toUpperCase()
    return !envelope.has(name)
  })
}

/**
 * Parse a whole vCard file. Each usable card gets a fresh UID when it carries
 * none (newUid, not the caller's own id), so a card without UID: does not make
 * contactToVCard throw later inside esc(undefined).
 */
export function parseVCardFile(raw: string): VCardFileImportResult {
  const blocks = splitVCardBlocks(raw)
  const imported: Contact[] = []
  const skipped: { index: number; reason: string }[] = []

  blocks.forEach((block, i) => {
    if (!hasContent(block)) {
      skipped.push({ index: i, reason: 'empty vCard' })
      return
    }
    try {
      imported.push(parseVCard(block, newUid()))
    } catch (err) {
      skipped.push({ index: i, reason: err instanceof Error ? err.message : 'malformed vCard' })
    }
  })

  // A BEGIN:VCARD with no END:VCARD is a card the splitter cannot recover; it
  // must be reported, not dropped.
  const begins = (raw.match(/BEGIN:VCARD/gi) ?? []).length
  const unterminated = begins - blocks.length
  for (let i = 0; i < unterminated; i++) {
    skipped.push({ index: blocks.length, reason: 'unterminated vCard (missing END:VCARD)' })
  }

  return { imported, skipped }
}

/** Serialize a list of contacts as one multi-card vCard file. */
export function contactsToVCardFile(contacts: Contact[]): string {
  return contacts.map((c) => contactToVCard(c)).join('\r\n')
}
