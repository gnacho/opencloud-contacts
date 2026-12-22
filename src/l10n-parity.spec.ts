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

// $ngettext('one', 'many', n). Only the singular is a lookup key: vue3-gettext
// 4.0.1 resolves `translations[languageKey][msgid]` and nothing else, and uses
// the plural argument purely as the English fallback when no entry is found
// (`getTranslation` in vue3-gettext/dist/index.js). An entry keyed by the
// plural would never be read, so requiring one would be a gate against a fact
// that does not hold.
const NGETTEXT = new RegExp(
  String.raw`\$ngettext\(\s*(?:${STRING_LITERAL})\s*,\s*(?:${STRING_LITERAL})`,
  'g'
)

// $ngettext('one', 'many', count, { n: shown }) - the number that picks the
// form and the number that gets interpolated, which are two different arguments
// carrying what is almost always the same expression. Nothing makes them agree:
// a call with the wrong one in either place type-checks and renders, and says
// "3 contacts" over a singular form or "1 contact" when five failed.
const NGETTEXT_COUNTS = new RegExp(
  String.raw`\$ngettext\(\s*(?:${STRING_LITERAL})\s*,\s*(?:${STRING_LITERAL})\s*,\s*([^,]+?)\s*,\s*\{\s*n:\s*([^,}]+?)\s*\}`,
  'g'
)

/** The msgid captured at `groupOffset`: exactly one of the three quote groups
 *  (single, double, backtick) is set, and its backslash escapes are undone. */
function literal(match: RegExpMatchArray, groupOffset: number): string {
  const raw = match[groupOffset] ?? match[groupOffset + 1] ?? match[groupOffset + 2]
  return (raw ?? '').replace(/\\(.)/g, '$1')
}

/** Every msgid a source file looks up: the $gettext argument and the singular
 *  $ngettext argument. Exported so the extraction itself can be unit tested. */
export function extractCalls(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(GETTEXT)) out.push(literal(m, 1))
  for (const m of text.matchAll(NGETTEXT)) out.push(literal(m, 1))
  return out
}

/** The msgids a file asks for in the plural, which need two forms rather than
 *  one string. */
export function extractPluralCalls(text: string): string[] {
  return [...text.matchAll(NGETTEXT)].map((m) => literal(m, 1))
}

/**
 * The two counts of every `$ngettext` that interpolates one, normalised.
 *
 * `String(x)` and `x` are the same number: several callers wrap it because the
 * interpolation map is typed as strings, and that difference is not what this
 * is looking for.
 */
export function extractPluralCounts(text: string): { chosen: string; shown: string }[] {
  const norm = (e: string) => e.replace(/\s+/g, '').replace(/^String\((.*)\)$/, '$1')
  return [...text.matchAll(NGETTEXT_COUNTS)].map((m) => ({
    chosen: norm(m[7]),
    shown: norm(m[8])
  }))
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
    const es = (translations as Record<string, Record<string, unknown>>).es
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
    const es = (translations as Record<string, Record<string, unknown>>).es
    const used = new Set<string>()
    for (const file of sources(SRC)) {
      for (const msgid of extractCalls(readFileSync(file, 'utf8'))) used.add(msgid)
    }

    const orphans = Object.keys(es).filter((msgid) => !used.has(msgid))
    expect(orphans, 'translations with no string in the sources').toEqual([])
  })

  it('give every plural string both of its forms', () => {
    // A $ngettext msgid translated with a plain string renders the singular for
    // every count, which in Spanish is a grammatical error rather than a
    // cosmetic one: "2 contacto seleccionado".
    const es = (translations as Record<string, Record<string, unknown>>).es
    const wrong: string[] = []

    for (const file of sources(SRC)) {
      for (const msgid of extractPluralCalls(readFileSync(file, 'utf8'))) {
        const entry = es[msgid]
        if (!Array.isArray(entry) || entry.length !== 2 || entry.some((f) => !f)) {
          wrong.push(`${relative(SRC, file)}: ${msgid}`)
        }
      }
    }

    expect(wrong, 'plural strings without two Spanish forms').toEqual([])
  })
})

describe('Plural counts', () => {
  it('pick the form with the same number they show', () => {
    // Checked as text rather than by rendering each message: there are 32 of
    // these across 15 files, and measuring with a sweep showed that 7 of the 9
    // in ContactsView alone had no test touching their count at all. One static
    // check covers every call and every call added later, which a test per
    // message does not.
    //
    // Nothing is cross-wired today - that was measured before writing this, so
    // the gate starts from a clean repo rather than being introduced to paper
    // over a defect. What it prevents is the copy-paste that reuses the
    // neighbouring counter, which is exactly how these messages get written:
    // moveSelected alone builds four of them from four different arrays.
    const mismatched: string[] = []

    for (const file of sources(SRC)) {
      for (const { chosen, shown } of extractPluralCounts(readFileSync(file, 'utf8'))) {
        if (chosen !== shown) mismatched.push(`${relative(SRC, file)}: ${chosen} vs ${shown}`)
      }
    }

    expect(mismatched, 'plural calls whose two counts disagree').toEqual([])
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

  it('reads the singular of an $ngettext call, which is the lookup key', () => {
    expect(extractCalls("$ngettext('one dog', 'many dogs', n)")).toEqual(['one dog'])
  })

  it('reports the plural calls separately, so their two forms can be checked', () => {
    expect(extractPluralCalls("$gettext('x') $ngettext('one dog', 'many dogs', n)")).toEqual([
      'one dog'
    ])
  })

  it('unescapes a quote inside a msgid', () => {
    expect(extractCalls(String.raw`$gettext('Don\'t stop')`)).toEqual(["Don't stop"])
  })
})
