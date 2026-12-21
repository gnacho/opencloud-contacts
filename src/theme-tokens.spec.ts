import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Reads the sources off disk rather than importing them. The default jsdom
// environment is kept on purpose: the extension-sdk's setup file appends to
// document.head, and asking for `node` here made this file load with no
// document and register no tests at all - a green run that tested nothing.

// Measured against the stylesheet OpenCloud 9.1.0 serves: it defines 45
// `--oc-role-*` custom properties and zero `--oc-color-*`. A `var()` that
// resolves to nothing makes the whole declaration invalid, so a colour written
// against the second set is not slightly off - it is absent. `color` falls back
// to the parent's, which is how muted labels came out as black as the text
// beside them, and `border: 1px solid var(…)` drew no border at all (#143).
//
// `prefers-color-scheme` is the same mistake from the other end: it follows the
// desktop, while the theme is chosen inside OpenCloud. A dark desktop and a
// light OpenCloud gave dark inputs on a light page.
const FORBIDDEN = [
  {
    pattern: /--oc-color-(?!swatch-(?:success|warning)-default)[a-z0-9-]+/g,
    what: 'an --oc-color-* variable, which OpenCloud does not define'
  },
  {
    pattern: /prefers-color-scheme/g,
    what: 'prefers-color-scheme, which follows the desktop rather than the theme'
  }
]

// The two exceptions above are the colours the theme has no role for at all:
// there is no success or warning among the 45, in either theme, checked in
// /themes/opencloud/theme.json. Nine uses are left as they were pending a
// decision on what they should become; when that is settled, the negative
// lookahead comes out and this comment with it.

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(vue|ts|css)$/.test(entry) && !/theme-tokens\.spec\.ts$/.test(entry) ? [path] : []
  })
}

describe('the colours the app is built on', () => {
  it('names only variables the theme actually publishes', () => {
    const offenders: string[] = []
    for (const file of sourceFiles('src')) {
      const text = readFileSync(file, 'utf8')
      for (const { pattern, what } of FORBIDDEN) {
        for (const match of text.matchAll(pattern)) {
          const line = text.slice(0, match.index).split('\n').length
          offenders.push(`${file}:${line} uses ${match[0]} - ${what}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
