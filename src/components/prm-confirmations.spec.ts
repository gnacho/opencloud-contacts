// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mountWithGettext, confirmation } from '../test-utils/mount'
import PRMActivities from './PRMActivities.vue'
import PRMDates from './PRMDates.vue'
import PRMReminders from './PRMReminders.vue'
import PRMTasks from './PRMTasks.vue'
import PRMNotes from './PRMNotes.vue'
import type { PRMActivity, PRMDate, PRMReminder, PRMTask, PRMNote } from '../types/prm'

/**
 * Issue #74 replaced twelve `window.confirm` calls with the app's own dialog.
 * Six of the twelve components had a test that pinned the question down; these
 * five had no spec at all, which is the half of the change nothing was holding.
 *
 * One file rather than five, because the question asked here is the same
 * question five times - it names the row, it blocks the deletion until it is
 * answered, and no is honoured - and five files of that would be five copies of
 * the same mounting boilerplate.
 */

const base = { id: 1, book: 'b1', contact: 'uid-1', created_at: 0, updated_at: 0 }

/** Every panel under test: the row it lists, and the words its question must
 *  contain so a mix-up between panels cannot pass. */
const PANELS = [
  {
    name: 'PRMActivities',
    component: PRMActivities,
    props: {
      activities: [{ ...base, kind: 'call', summary: 'Caught up', happened_at: 0 }] as PRMActivity[]
    },
    names: 'Caught up'
  },
  {
    name: 'PRMDates',
    component: PRMDates,
    props: {
      dates: [
        { ...base, label: 'Anniversary', kind: 'anniversary', year: 2015, month: 6, day: 20 }
      ] as PRMDate[]
    },
    names: 'Anniversary'
  },
  {
    name: 'PRMReminders',
    component: PRMReminders,
    props: {
      reminders: [
        {
          ...base,
          label: 'Send flowers',
          frequency: 'yearly',
          recur_every: 1,
          year: null,
          month: 6,
          day: 20,
          next_at: 0,
          last_fired_at: null,
          date_id: null
        }
      ] as PRMReminder[]
    },
    names: 'Send flowers'
  },
  {
    name: 'PRMTasks',
    component: PRMTasks,
    props: {
      tasks: [{ ...base, title: 'Call the vet', due_at: null, completed_at: null }] as PRMTask[]
    },
    names: 'Call the vet'
  },
  {
    name: 'PRMNotes',
    component: PRMNotes,
    props: {
      notes: [{ ...base, title: 'Allergies', body: 'No peanuts', pinned: false }] as PRMNote[]
    },
    names: 'Allergies'
  }
]

describe.each(PANELS)('$name - deleting a row', ({ component, props, names }) => {
  const mount = () => mountWithGettext(component, props)
  const clickDelete = (wrapper: ReturnType<typeof mount>) =>
    wrapper.find('[aria-label="Delete"]').trigger('click')

  it('asks first, and emits nothing yet', async () => {
    const wrapper = mount()

    await clickDelete(wrapper)

    expect(confirmation(wrapper).asked).toBe(true)
    expect(wrapper.emitted('remove')).toBeUndefined()
  })

  it('names the row in the question', async () => {
    const wrapper = mount()

    await clickDelete(wrapper)

    expect(confirmation(wrapper).question).toContain(names)
  })

  it('deletes once the question is accepted', async () => {
    const wrapper = mount()

    await clickDelete(wrapper)
    await confirmation(wrapper).accept()

    expect(wrapper.emitted('remove')).toEqual([[1]])
    expect(confirmation(wrapper).asked).toBe(false)
  })

  it('deletes nothing when it is declined', async () => {
    const wrapper = mount()

    await clickDelete(wrapper)
    await confirmation(wrapper).decline()

    expect(wrapper.emitted('remove')).toBeUndefined()
    expect(confirmation(wrapper).asked).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// The twelve call sites are now zero, and a thirteenth would be written the
// same way the first twelve were: it is the obvious thing to reach for. Checked
// as text because there is nothing to mount - a component that still called
// `window.confirm` would pass every test in this repo, jsdom returning false by
// default, and simply never delete anything.
// ---------------------------------------------------------------------------

/** This file lives in src/components, so src/ is one level up. */
const SRC = dirname(dirname(fileURLToPath(import.meta.url)))

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(vue|ts)$/.test(path) && !path.endsWith('.spec.ts') ? [path] : []
  })
}

/** Source with its comments removed, so a line explaining what this rules out
 *  does not read as a breach of it. Block comments go first, then whole-line
 *  `//` and the `*` continuation lines inside a jsdoc block. */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*)/.test(line))
    .join('\n')
}

describe('the browser dialogs', () => {
  it.each(['confirm', 'alert', 'prompt'])('nothing calls window.%s', (name) => {
    const pattern = new RegExp(`(^|[^.\\w])window\\.${name}\\s*\\(`)
    const offenders = sourceFiles(SRC)
      .filter((file) => pattern.test(code(readFileSync(file, 'utf8'))))
      .map((file) => file.slice(SRC.length + 1))

    expect(offenders).toEqual([])
  })
})
