import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// A tag that does not match the name it was imported under is silently dropped:
// Vue fails to resolve it at runtime and the bundler, seeing an unused binding,
// removes the component from the output entirely. Neither vue-tsc nor a unit
// test notices, because the import is valid TypeScript and there is no DOM here.
// So the templates are checked as text instead.

const SRC = dirname(fileURLToPath(import.meta.url))

/** Components the host application registers globally, plus the router's own. */
const GLOBAL_COMPONENTS = new Set([
  'oc-icon',
  'oc-button',
  'oc-modal',
  'oc-spinner',
  'oc-search-bar',
  'oc-info-drop',
  'oc-text-input',
  'router-link',
  'router-view',
  'transition',
  'transition-group',
  'component',
  'template',
  'slot',
  'keep-alive',
  'teleport',
  'suspense'
])

const camelize = (s: string) => s.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return vueFiles(path)
    return path.endsWith('.vue') ? [path] : []
  })
}

/** The tag names a template uses, minus plain HTML and the globals above. */
function customTags(template: string): string[] {
  const tags = new Set<string>()
  for (const [, tag] of template.matchAll(/<([A-Za-z][\w.-]*)/g)) {
    const lower = tag.toLowerCase()
    if (GLOBAL_COMPONENTS.has(lower)) continue
    // A dash or a capital letter is what tells a component from an HTML element.
    if (!tag.includes('-') && tag === lower) continue
    tags.add(tag)
  }
  return [...tags]
}

function importedComponents(script: string): string[] {
  return [...script.matchAll(/import\s+(\w+)\s+from\s+['"][^'"]+\.vue['"]/g)].map((m) => m[1])
}

function templateOf(source: string): string {
  const open = source.indexOf('<template>')
  const close = source.lastIndexOf('</template>')
  return open === -1 || close === -1 ? '' : source.slice(open + 10, close)
}

describe('every component tag resolves to the name it was imported under', () => {
  const files = vueFiles(SRC)

  it('finds the single-file components', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  for (const file of files) {
    const name = file.slice(SRC.length + 1)

    it(name, () => {
      const source = readFileSync(file, 'utf8')
      const imports = importedComponents(source)
      const tags = customTags(templateOf(source))

      // Vue resolves <some-tag> by camelising and capitalising it, so <prm-panel>
      // looks for "PrmPanel" and never finds an import called "PRMPanel".
      const unresolved = tags.filter(
        (tag) => !imports.includes(tag) && !imports.includes(capitalize(camelize(tag)))
      )
      expect(unresolved, `tags with no matching import in ${name}`).toEqual([])

      // The mirror image: an import no tag uses is dead weight that the bundler
      // strips, which is how a whole feature can vanish from a build.
      const unused = imports.filter(
        (imported) =>
          !tags.some((tag) => tag === imported || capitalize(camelize(tag)) === imported)
      )
      expect(unused, `components imported but never used in ${name}`).toEqual([])
    })
  }
})

// ---------------------------------------------------------------------------
// Issue #76: `variation` was a prop of the old ownCloud design system. It is
// not a prop of OcButton, OcModal or OcInfoDrop in v8 - checked against the
// sources at tag v8.3.0, the version in package.json - and Vue passes an
// unknown prop through as a plain HTML attribute, so nothing warns. Three
// delete buttons asked to look destructive and rendered like any other button.
//
// Checked as text for the same reason as the rest of this file: the mistake is
// invisible to vue-tsc and to a mounted test, because an unknown attribute is
// valid in both.
// ---------------------------------------------------------------------------

/**
 * Props no component in the design system declares. Vue passes an unknown prop
 * through as a plain HTML attribute, so nothing warns at build time, at type
 * time or in a mounted test: whatever the prop was asking for simply does not
 * happen.
 *
 * Each one is checked against the v8.3.0 sources, the version in package.json.
 */
const ABSENT_PROPS: { prop: string; why: string }[] = [
  {
    prop: 'variation',
    // Issue #76. A prop of the old ownCloud design system. Three delete
    // buttons asked to look destructive and rendered like any other button.
    why: 'not a prop of OcButton, OcModal or OcInfoDrop in v8'
  },
  {
    prop: 'button-cancel-text',
    // Issue #74. OcModal's cancel button is labelled by its own
    // `cancelLabel = computed(() => $gettext('Cancel'))`, from the design
    // system's translations, and there is no prop to override it. Four dialogs
    // passed one, which is how two of them ended up with no cancel button at
    // all: the flag that renders it is `show-cancel-action`, and the prop that
    // looked like it was doing the job was being ignored.
    why: 'OcModal labels its cancel button itself; use show-cancel-action to render it'
  }
]

describe('props the design system does not have', () => {
  const templates = vueFiles(SRC).map(
    (file) => [file.slice(SRC.length + 1), templateOf(readFileSync(file, 'utf8'))] as const
  )

  for (const { prop, why } of ABSENT_PROPS) {
    it(`passes ${prop} to nothing (${why})`, () => {
      const pattern = new RegExp(`(^|\\s):?${prop}\\s*=`)
      const offenders = templates.filter(([, template]) => pattern.test(template)).map(([n]) => n)

      expect(offenders).toEqual([])
    })
  }
})
