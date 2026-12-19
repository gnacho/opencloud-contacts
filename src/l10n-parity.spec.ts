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

// A single-, double- or backtick-quoted string literal. Backtick literals with
// `${...}` interpolation are deliberately not matched: a msgid must be a static
// string the translation file can key on.
const STRING_LITERAL = String.raw`'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|\`((?:[^\`\\]|\\.)*)\``

// $gettext('one'), with any of the three quote styles.
const GETTEXT = new RegExp(String.raw`\$gettext\(\s*(?:${STRING_LITERAL})`, 'g')

// $ngettext('one', 'many', n): the singular and the plural are both shown, so
// both have to exist in the Spanish file.
const NGETTEXT = new RegExp(
  String.raw`\$ngettext\(\s*(?:${STRING_LITERAL})\s*,\s*(?:${STRING_LITERAL})`,
  'g'
)

/** The msgid captured at `groupOffset`: exactly one of the three quote groups
 *  (single, double, backtick) is set, and its backslash escapes are undone. */
function literal(match: RegExpMatchArray, groupOffset: number): string {
  const raw = match[groupOffset] ?? match[groupOffset + 1] ?? match[groupOffset + 2]
  return (raw ?? '').replace(/\\(.)/g, '$1')
}

/** Every translatable string in a source file: the $gettext argument and both
 *  $ngettext arguments. Exported so the extraction itself can be unit tested. */
export function extractCalls(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(GETTEXT)) out.push(literal(m, 1))
  for (const m of text.matchAll(NGETTEXT)) {
    out.push(literal(m, 1), literal(m, 4))
  }
  return out
}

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
      for (const msgid of extractCalls(text)) {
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
      for (const msgid of extractCalls(readFileSync(file, 'utf8'))) used.add(msgid)
    }

    const orphans = Object.keys(es).filter((msgid) => !used.has(msgid))
    expect(orphans, 'translations with no string in the sources').toEqual([])
  })
})

describe('extractCalls', () => {
  it('reads single-, double- and backtick-quoted $gettext arguments', () => {
    expect(extractCalls('$gettext(\'one\') $gettext("two") $gettext(`three`)')).toEqual([
      'one',
      'two',
      'three'
    ])
  })

  it('reads both $ngettext arguments', () => {
    expect(extractCalls("$ngettext('one dog', 'many dogs', n)")).toEqual([
      'one dog',
      'many dogs'
    ])
  })

  it('unescapes a quote inside a msgid', () => {
    expect(extractCalls(String.raw`$gettext('Don\'t stop')`)).toEqual(["Don't stop"])
  })
})
