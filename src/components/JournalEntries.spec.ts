// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import JournalEntries from './JournalEntries.vue'
import { flushPromises } from '@vue/test-utils'
import { mountWithGettext, textsOf, confirmation } from '../test-utils/mount'
import type { JournalInput, PRMJournalEntry } from '../types/prm'

const entry = (over: Partial<PRMJournalEntry> = {}): PRMJournalEntry => ({
  id: 1,
  book: 'personal',
  date: { year: 2026, month: 3, day: 14 },
  title: '',
  body: '',
  mentions: [],
  created_at: 1700000000,
  updated_at: 1700000000,
  ...over
})

const people = [
  { uid: 'uid-1', displayName: 'Ana' },
  { uid: 'uid-2', displayName: 'Bruno' }
]

/**
 * What the form was asked to write. `save` and `update` are props rather than
 * events because the form may only clear itself once the write got through,
 * and an event cannot answer (#212), so the calls are collected here instead
 * of read off `emitted()`.
 */
let saved: JournalInput[] = []
let updated: Array<[number, JournalInput]> = []
/** What the writes answer. False is "it never reached the server". */
let landed = true

function mountJ(props: Record<string, unknown>) {
  return mountWithGettext(JournalEntries, {
    save: (input: JournalInput) => {
      saved.push(input)
      return Promise.resolve(landed)
    },
    update: (id: number, input: JournalInput) => {
      updated.push([id, input])
      return Promise.resolve(landed)
    },
    ...props
  })
}

function added(): JournalInput {
  expect(saved).toHaveLength(1)
  return saved[0]
}

beforeEach(() => {
  vi.restoreAllMocks()
  saved = []
  updated = []
  landed = true
})

describe('JournalEntries', () => {
  it('starts with no mood chosen', () => {
    const wrapper = mountJ({ entries: [], contacts: people })

    // An entry written without a mood is not an "ok" day: it is a day nobody
    // rated, and preselecting the middle of the scale would invent a rating.
    expect(wrapper.findAll('.jr-mood--on')).toHaveLength(0)
    expect(wrapper.findAll('.jr-mood')).toHaveLength(5)
  })

  it('offers the five moods best to worst, so the row reads as a scale', () => {
    const wrapper = mountJ({ entries: [] })

    expect(wrapper.findAll('.jr-mood').map((b) => b.attributes('aria-label'))).toEqual([
      'Great',
      'Good',
      'OK',
      'Down',
      'Awful'
    ])
  })

  it('sends the chosen mood and takes it back when it is clicked again', async () => {
    const wrapper = mountJ({ entries: [] })

    await wrapper.find('.oc-textarea').setValue('A day')
    await wrapper.findAll('.jr-mood')[3].trigger('click')
    expect(wrapper.findAll('.jr-mood')[3].attributes('aria-pressed')).toBe('true')

    await wrapper.findAll('.jr-mood')[3].trigger('click')
    await wrapper.find('form').trigger('submit')

    // Unrating a day has to be possible, and it is not "ok" either.
    expect(added().mood).toBe('')
  })

  it('sends the day as the three parts, read from the local calendar', async () => {
    const wrapper = mountJ({ entries: [] })

    await wrapper.find('input[type="date"]').setValue('2026-03-14')
    await wrapper.find('.oc-textarea').setValue('A day')
    await wrapper.findAll('.jr-mood')[0].trigger('click')
    await wrapper.find('form').trigger('submit')

    const input = added()
    expect(input.date).toEqual({ year: 2026, month: 3, day: 14 })
    expect(input.mood).toBe('great')
  })

  it('refuses an entry that says nothing', async () => {
    const wrapper = mountJ({ entries: [] })

    await wrapper.find('form').trigger('submit')

    expect(saved).toHaveLength(0)
    expect(wrapper.find('.jr-error').text()).toBe('Write a title or something in the entry.')
  })

  it('takes an entry with a title and no body', async () => {
    const wrapper = mountJ({ entries: [] })

    await wrapper.find('.jr-grow').setValue('Moved the piano')
    await wrapper.find('form').trigger('submit')

    expect(added().title).toBe('Moved the piano')
  })

  it('sends mentions as UIDs and shows them by name', async () => {
    const wrapper = mountJ({ entries: [], contacts: people })

    await wrapper.find('.jr-mentions select').setValue('uid-2')
    expect(textsOf(wrapper, '.jr-form .jr-mention')).toEqual(['Bruno'])

    await wrapper.find('.oc-textarea').setValue('Lunch')
    await wrapper.find('form').trigger('submit')

    expect(added().mentions).toEqual(['uid-2'])
  })

  it('does not offer a contact who is already mentioned', async () => {
    const wrapper = mountJ({ entries: [], contacts: people })

    expect(textsOf(wrapper, '.jr-mentions option')).toEqual(['Mention a contact', 'Ana', 'Bruno'])

    await wrapper.find('.jr-mentions select').setValue('uid-1')

    expect(textsOf(wrapper, '.jr-mentions option')).toEqual(['Mention a contact', 'Bruno'])
  })

  it('shows a mention whose contact is not on hand rather than dropping it', () => {
    const wrapper = mountJ({
      entries: [entry({ body: 'Lunch', mentions: ['uid-gone'] })],
      contacts: people
    })

    // Hiding it would quietly rewrite what was written.
    expect(textsOf(wrapper, '.jr-entry .jr-mention')).toEqual(['uid-gone'])
  })

  it('shows no mood glyph for an entry written without one', () => {
    const wrapper = mountJ({
      entries: [entry({ body: 'A day' }), entry({ id: 2, body: 'Another', mood: 'down' })]
    })

    expect(wrapper.findAll('.jr-entry-mood')).toHaveLength(1)
  })

  it('prefills the editor from the entry and saves it by id', async () => {
    const wrapper = mountJ({
      entries: [
        entry({
          id: 9,
          date: { year: 2025, month: 12, day: 31 },
          title: 'New year',
          body: 'Quiet one',
          mood: 'good',
          mentions: ['uid-1']
        })
      ],
      contacts: people
    })

    await wrapper.find('.jr-entry [aria-label="Edit"]').trigger('click')

    expect((wrapper.find('input[type="date"]').element as HTMLInputElement).value).toBe(
      '2025-12-31'
    )
    expect(wrapper.findAll('.jr-mood--on')).toHaveLength(1)
    expect(textsOf(wrapper, '.jr-form .jr-mention')).toEqual(['Ana'])

    await wrapper.find('form').trigger('submit')

    expect(updated).toHaveLength(1)
    expect(updated[0][0]).toBe(9)
    expect(updated[0][1]).toMatchObject({
      date: { year: 2025, month: 12, day: 31 },
      title: 'New year',
      body: 'Quiet one',
      mood: 'good',
      mentions: ['uid-1']
    })
  })

  it('leaves the editor empty again after a cancel', async () => {
    const wrapper = mountJ({
      entries: [entry({ id: 9, title: 'New year' })]
    })

    await wrapper.find('.jr-entry [aria-label="Edit"]').trigger('click')
    const cancel = wrapper.findAll('.jr-actions button').at(-1)!
    expect(cancel.text()).toBe('Cancel')
    await cancel.trigger('click')

    expect((wrapper.find('.jr-grow').element as HTMLInputElement).value).toBe('')
    expect(updated).toHaveLength(0)
    expect(saved).toHaveLength(0)
  })

  it('asks before deleting and names the entry', async () => {
    const wrapper = mountJ({
      entries: [entry({ id: 4, title: 'New year' })]
    })

    await wrapper.find('.jr-entry [aria-label="Delete"]').trigger('click')

    expect(confirmation(wrapper).question).toBe('Delete the entry "New year"?')
    expect(wrapper.emitted('remove')).toBeUndefined()

    await confirmation(wrapper).accept()
    expect(wrapper.emitted('remove')).toEqual([[4]])
  })

  it('keeps the entry when the confirmation is declined', async () => {
    const wrapper = mountJ({ entries: [entry({ body: 'A day' })] })

    await wrapper.find('.jr-entry [aria-label="Delete"]').trigger('click')
    await confirmation(wrapper).decline()

    expect(wrapper.emitted('remove')).toBeUndefined()
  })

  it('links a mention to its contact', async () => {
    const wrapper = mountJ({
      entries: [entry({ body: 'Lunch', mentions: ['uid-2'] })],
      contacts: people
    })

    await wrapper.find('.jr-entry .jr-mention button').trigger('click')

    expect(wrapper.emitted('navigate')).toEqual([['uid-2']])
  })
})

describe('JournalEntries, a write that did not get through', () => {
  it('keeps every word of an entry the server never took', async () => {
    landed = false
    const wrapper = mountJ({ entries: [], contacts: people })

    await wrapper.find('input[type="date"]').setValue('2026-03-14')
    await wrapper.find('.jr-grow').setValue('Moved the piano')
    await wrapper.find('.oc-textarea').setValue('Took four of us and most of the afternoon.')
    await wrapper.findAll('.jr-mood')[0].trigger('click')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(saved).toHaveLength(1)
    // This is the one place in the app where somebody writes at length and
    // there is no other copy of it. Clearing the form here threw the text away
    // and said nothing about it.
    expect((wrapper.find('.jr-grow').element as HTMLInputElement).value).toBe('Moved the piano')
    expect((wrapper.find('.oc-textarea').element as HTMLTextAreaElement).value).toBe(
      'Took four of us and most of the afternoon.'
    )
    expect((wrapper.find('input[type="date"]').element as HTMLInputElement).value).toBe(
      '2026-03-14'
    )
    expect(wrapper.findAll('.jr-mood--on')).toHaveLength(1)
  })

  it('empties the form once the entry is on the server', async () => {
    const wrapper = mountJ({ entries: [], contacts: people })

    await wrapper.find('.jr-grow').setValue('Moved the piano')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    // The other half of the rule: a saved entry that stays in the form invites
    // writing it twice.
    expect((wrapper.find('.jr-grow').element as HTMLInputElement).value).toBe('')
  })

  it('keeps an edit in the editor when the update did not land', async () => {
    landed = false
    const wrapper = mountJ({ entries: [entry({ id: 9, title: 'New year' })], contacts: people })

    await wrapper.find('.jr-entry [aria-label="Edit"]').trigger('click')
    await wrapper.find('.jr-grow').setValue('New year, edited')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(updated).toHaveLength(1)
    expect((wrapper.find('.jr-grow').element as HTMLInputElement).value).toBe('New year, edited')
  })
})
