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
