// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'

import PRMNotes from './PRMNotes.vue'
import { mountWithGettext } from '../test-utils/mount'
import type { NoteInput, PRMNote } from '../types/prm'

const note = (over: Partial<PRMNote> = {}): PRMNote => ({
  id: 1,
  book: 'personal',
  contact: 'uid-1',
  title: '',
  body: 'something',
  pinned: false,
  created_at: 1700000000,
  updated_at: 1700000000,
  ...over
})

/**
 * What the composer was asked to write. `save` and `update` are props rather
 * than events because the form may only clear itself once the write got
 * through, and an event cannot answer (#215).
 */
let saved: NoteInput[] = []
let updated: Array<[number, NoteInput]> = []
/** What the writes answer. False is "it never reached the server". */
let landed = true

function mountNotes(props: Record<string, unknown> = {}) {
  return mountWithGettext(PRMNotes, {
    notes: [],
    save: (input: NoteInput) => {
      saved.push(input)
      return Promise.resolve(landed)
    },
    update: (id: number, input: NoteInput) => {
      updated.push([id, input])
      return Promise.resolve(landed)
    },
    ...props
  })
}

beforeEach(() => {
  vi.restoreAllMocks()
  saved = []
  updated = []
  landed = true
})

describe('PRMNotes', () => {
  it('refuses a note with nothing written in it', async () => {
    const wrapper = mountNotes()

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    // A title with no body is not a note: the body is what a note is.
    expect(saved).toHaveLength(0)
  })

  it('sends the title, the body, the feeling and the pin', async () => {
    const wrapper = mountNotes()

    await wrapper.find('.prm-composer-body').setValue('He is moving to Lisbon in March.')
    await wrapper.find('.prm-composer-body').trigger('focus')
    await wrapper.find('.prm-composer input[type="text"]').setValue('  Lisbon  ')
    await wrapper.find('.prm-emotion').setValue(' glad ')
    await wrapper.find('.prm-check input').setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(saved).toEqual([
      {
        title: 'Lisbon',
        body: 'He is moving to Lisbon in March.',
        emotion: 'glad',
        pinned: true
      }
    ])
  })

  it('keeps every word of a note the server never took', async () => {
    landed = false
    const wrapper = mountNotes()

    await wrapper
      .find('.prm-composer-body')
      .setValue('Told me the whole story about his father, which I do not want to lose.')
    await wrapper.find('.prm-composer-body').trigger('focus')
    await wrapper.find('.prm-composer input[type="text"]').setValue('The whole story')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(saved).toHaveLength(1)
    // This text has no other copy. Clearing the composer before knowing threw
    // away what was written and left nothing to retry with.
    expect((wrapper.find('.prm-composer-body').element as HTMLTextAreaElement).value).toBe(
      'Told me the whole story about his father, which I do not want to lose.'
    )
    expect(
      (wrapper.find('.prm-composer input[type="text"]').element as HTMLInputElement).value
    ).toBe('The whole story')
  })

  it('empties the composer once the note is on the server', async () => {
    const wrapper = mountNotes()

    await wrapper.find('.prm-composer-body').setValue('A short one')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    // The other half of the rule: a saved note left in the composer invites
    // writing it twice.
    expect((wrapper.find('.prm-composer-body').element as HTMLTextAreaElement).value).toBe('')
  })

  it('keeps an edit in the composer when the update did not land', async () => {
    landed = false
    const wrapper = mountNotes({ notes: [note({ id: 4, body: 'first draft' })] })

    await wrapper.find('.prm-item [aria-label="Edit"]').trigger('click')
    await wrapper.find('.prm-composer-body').setValue('second draft, much longer')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(updated).toEqual([
      [4, { title: '', body: 'second draft, much longer', emotion: '', pinned: false }]
    ])
    expect((wrapper.find('.prm-composer-body').element as HTMLTextAreaElement).value).toBe(
      'second draft, much longer'
    )
  })
})
