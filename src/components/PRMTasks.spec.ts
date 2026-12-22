// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'

import { mountWithGettext } from '../test-utils/mount'
import PRMTasks from './PRMTasks.vue'
import type { PRMTask } from '../types/prm'

/**
 * This component had no spec, and it writes to the one endpoint in the API
 * whose input is not named like its output. Two defects lived here at once
 * (#233, #234): completing a task was answered 200 and discarded, and an edit
 * rewrote the row with a subset of its fields, emptying the description.
 */

const task = (over: Partial<PRMTask> = {}): PRMTask => ({
  id: 1,
  book: 'personal',
  contact: 'uid-1',
  title: 'Comprar el regalo',
  description: 'Le hace ilusion el libro de cocina que vimos en la libreria',
  due_at: null,
  completed_at: null,
  created_at: 1700000000,
  updated_at: 1700000000,
  ...over
})

const titleInput = (w: ReturnType<typeof mountWithGettext>) => w.find('form.prm-task-form input')

const sentOnEdit = (w: ReturnType<typeof mountWithGettext>) =>
  w.emitted('edit')?.[0]?.[1] as { description?: string; completed?: boolean; title: string }

describe('PRMTasks', () => {
  it('loads a task into the form to be edited', async () => {
    const wrapper = mountWithGettext(PRMTasks, { tasks: [task()] })

    await wrapper.find('[aria-label="Edit"]').trigger('click')

    expect((titleInput(wrapper).element as HTMLInputElement).value).toBe('Comprar el regalo')
  })

  it('keeps the description the form has no field for', async () => {
    // The endpoint replaces the row, so whatever is left out is deleted. There
    // is no way to type a description here, but the phone writes them.
    const wrapper = mountWithGettext(PRMTasks, { tasks: [task()] })

    await wrapper.find('[aria-label="Edit"]').trigger('click')
    await titleInput(wrapper).setValue('Comprar el regalo de Ana')
    await wrapper.find('form.prm-task-form').trigger('submit')

    expect(sentOnEdit(wrapper).title).toBe('Comprar el regalo de Ana')
    expect(sentOnEdit(wrapper).description).toBe(
      'Le hace ilusion el libro de cocina que vimos en la libreria'
    )
  })

  it('says a task is still open rather than leaving it to a default', async () => {
    // An absent `completed` is read as "not done", which is right here and
    // would not be for a task that was already finished.
    const wrapper = mountWithGettext(PRMTasks, { tasks: [task()] })

    await wrapper.find('[aria-label="Edit"]').trigger('click')
    await wrapper.find('form.prm-task-form').trigger('submit')

    expect(sentOnEdit(wrapper).completed).toBe(false)
  })

  it('does not mention those fields when the task is a new one', async () => {
    // A create has no record to preserve, and naming fields the form does not
    // manage would be a second contract to keep in step for nothing.
    const wrapper = mountWithGettext(PRMTasks, { tasks: [task()] })

    await titleInput(wrapper).setValue('Llamar al veterinario')
    await wrapper.find('form.prm-task-form').trigger('submit')

    expect(wrapper.emitted('add')?.[0]?.[1]).toBeUndefined()
    expect(wrapper.emitted('add')?.[0]?.[0]).toEqual({
      title: 'Llamar al veterinario',
      due_at: null
    })
  })
})
