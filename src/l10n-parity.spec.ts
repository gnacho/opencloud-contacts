import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import translations from '../l10n/translations.json'

// An English string with no Spanish entry is not an error anywhere: vue3-gettext
// falls back to the msgid, so it renders perfectly - in English, in the middle
// of a Spanish panel. Nothing in the type system or in a unit test notices,
// because the call is valid and the fallback is by design. So the sources are
// scanned as text, the same way the component tags are.
//
// This is a parity check, not a translation check: it says every string the app
// can show has a Spanish wording, not that the wording is good.

const SRC = dirname(fileURLToPath(import.meta.url))

/** Every $gettext('...') in a file, single quoted as the codebase writes them. */
const CALL = /\$gettext\(\s*'((?:[^'\\]|\\.)*)'/g

function sources(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      out.push(...sources(full))
      continue
    }
    // Test files are allowed their own English literals: they assert against
    // the source strings and are never shown to anyone.
    if (entry.endsWith('.spec.ts')) continue
    if (entry.endsWith('.vue') || entry.endsWith('.ts')) out.push(full)
  }
  return out
}

describe('Spanish translations', () => {
  it('cover every string the app can show', () => {
    const es = (translations as Record<string, Record<string, string>>).es
    const missing: string[] = []

    for (const file of sources(SRC)) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(CALL)) {
        const msgid = match[1].replace(/\\'/g, "'")
        if (!es[msgid]) missing.push(`${relative(SRC, file)}: ${msgid}`)
      }
    }

    expect(missing, 'strings with no Spanish translation').toEqual([])
  })

  it('does not carry entries for strings nobody shows any more', () => {
    // A translation left behind after its string was reworded is dead weight
    // that reads as coverage: the next person adding the same idea sees an
    // entry already there and assumes it is wired up.
    const es = (translations as Record<string, Record<string, string>>).es
    const used = new Set<string>()
    for (const file of sources(SRC)) {
      for (const match of readFileSync(file, 'utf8').matchAll(CALL)) {
        used.add(match[1].replace(/\\'/g, "'"))
      }
    }

    const orphans = Object.keys(es).filter((msgid) => !used.has(msgid))
    expect(orphans, 'translations with no string in the sources').toEqual([])
  })
})
