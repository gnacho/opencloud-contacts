import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The clickable contact rows (card grid and table) must work without a mouse:
// focusable, announced as buttons, and opened with Enter or Space. Mounting the
// view drags in the whole OpenCloud host (router, user/auth stores, CardDAV), so
// the template is checked as text, the same way component-resolution.spec.ts
// checks tag names and l10n-parity.spec.ts scans the sources.

const template = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'ContactsView.vue'),
  'utf8'
)

describe('ContactsView clickable rows', () => {
  it('announces the card and the table row as buttons', () => {
    expect(template).toMatch(/<article[^>]*role="button"/)
    expect(template).toMatch(/<tr[^>]*role="button"/)
  })

  it('opens on Enter and on Space', () => {
    expect(template).toMatch(/@keyup\.enter/)
    expect(template).toMatch(/@keyup\.space/)
  })
})
