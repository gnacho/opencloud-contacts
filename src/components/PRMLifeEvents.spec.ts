// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import PRMLifeEvents from './PRMLifeEvents.vue'
import { flushPromises } from '@vue/test-utils'
import { mountWithGettext, textsOf, confirmation } from '../test-utils/mount'
import type { LifeEventInput, PRMLifeEvent } from '../types/prm'

const event = (over: Partial<PRMLifeEvent> = {}): PRMLifeEvent => ({
  id: 1,
  book: 'personal',
  type: 'moved',
  title: '',
  description: '',
  place: '',
  date: { year: 2011, month: null, day: null },
  participants: [{ contact: 'uid-1' }],
  created_at: 1700000000,
  updated_at: 1700000000,
  ...over
})

const types = [
  { slug: 'new_job', group: 'work' },
  { slug: 'promotion', group: 'work' },
  { slug: 'moved', group: 'home' },
  { slug: 'other', group: 'other' }
]

const people = [
  { uid: 'uid-1', displayName: 'Ana' },
  { uid: 'uid-2', displayName: 'Bruno' },
  { uid: 'uid-3', displayName: 'Carla' }
]

let saved: LifeEventInput[] = []
let updated: Array<[number, LifeEventInput]> = []
/** What the writes answer. False is "it never reached the server". */
let landed = true

const base = {
  types,
  uid: 'uid-1',
  contacts: people,
  loaded: true,
  // `save` and `update` are props rather than events because the form may only
  // clear itself once the write got through, and an event cannot answer
  // (#215), so the calls are collected here instead of read off `emitted()`.
  save: (input: LifeEventInput) => {
    saved.push(input)
    return Promise.resolve(landed)
  },
  update: (id: number, input: LifeEventInput) => {
    updated.push([id, input])
    return Promise.resolve(landed)
  }
}

/** The payload of the only write the component asked for. */
function added(): LifeEventInput {
  expect(saved).toHaveLength(1)
  return saved[0]
}

beforeEach(() => {
  vi.restoreAllMocks()
  saved = []
  updated = []
  landed = true
})

describe('PRMLifeEvents', () => {
  it('builds the picker as the served groups, in the served order', () => {
    const wrapper = mountWithGettext(PRMLifeEvents, { ...base, events: [] })

    expect(wrapper.findAll('.prm-event-type optgroup').map((g) => g.attributes('label'))).toEqual([
      'Work',
      'Home',
      'Other'
    ])
    expect(textsOf(wrapper, '.prm-event-type option')).toEqual([
      'New job',
      'Promotion',
      'Moved house',
      'Something else'
    ])
  })

  it('offers an event type this build has no wording for', () => {
    // A backend newer than this app serves a slug it cannot translate. Showing
    // it raw keeps the user's own data reachable; hiding it would make rows
    // they recorded impossible to pick again.
    const wrapper = mountWithGettext(PRMLifeEvents, {
      ...base,
      types: [{ slug: 'sabbatical', group: 'work' }],
      events: []
    })

    expect(textsOf(wrapper, '.prm-event-type option')).toEqual(['sabbatical'])
  })

  it('orders the history by when it happened, not by when it was typed', () => {
    const wrapper = mountWithGettext(PRMLifeEvents, {
      ...base,
      events: [
        event({ id: 1, title: 'Older', date: { year: 2011, month: 3, day: null }, created_at: 9 }),
        event({ id: 2, title: 'Newest', date: { year: 2020, month: 1, day: 2 }, created_at: 1 }),
        event({ id: 3, title: 'Middle', date: { year: 2011, month: 8, day: null }, created_at: 5 })
      ]
    })

    expect(textsOf(wrapper, '.prm-event-title')).toEqual(['Newest', 'Middle', 'Older'])
  })

  it('renders a year-only date as the year alone', () => {
    const wrapper = mountWithGettext(PRMLifeEvents, {
      ...base,
      events: [event({ date: { year: 2011, month: null, day: null } })]
    })

    // Not "1 January 2011": nobody recorded a day, and inventing one would be
    // read as a fact.
    expect(textsOf(wrapper, '.prm-event-meta')).toEqual(['2011'])
  })

  it('names an untitled event by its type', () => {
    const wrapper = mountWithGettext(PRMLifeEvents, {
      ...base,
      events: [event({ type: 'moved', title: '' })]
    })

    expect(textsOf(wrapper, '.prm-event-title')).toEqual(['Moved house'])
  })

  it('always records the contact in view as a participant', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, { ...base, events: [] })

    await wrapper.find('.prm-event-year').setValue(2019)
    await wrapper.find('form').trigger('submit')

    expect(added().participants).toEqual([{ contact: 'uid-1' }])
  })

  it('accepts a year with no month and sends the gaps as gaps', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, { ...base, events: [] })

    await wrapper.find('.prm-event-year').setValue(2011)
    await wrapper.find('form').trigger('submit')

    expect(added().date).toEqual({ year: 2011, month: null, day: null })
  })

  it('drops a day that its month no longer has', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, { ...base, events: [] })

    const [month, day] = wrapper.findAll('.prm-event-date select')
    await wrapper.find('.prm-event-year').setValue(2021)
    await month.setValue('1')
    await day.setValue('31')

    // January had a 31st and February does not. Keeping it would send a date
    // the backend refuses, with the day control showing a day that is gone.
    await month.setValue('2')
    await wrapper.find('form').trigger('submit')

    expect(added().date).toEqual({ year: 2021, month: 2, day: null })
  })

  it('takes the day away with the month', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, { ...base, events: [] })

    const [month, day] = wrapper.findAll('.prm-event-date select')
    await wrapper.find('.prm-event-year').setValue(2011)
    await month.setValue('6')
    await day.setValue('14')
    await month.setValue('')
    await wrapper.find('form').trigger('submit')

    // A day with no month is not a date, so the form cannot be left holding
    // one: the guard in submit() is the net, not the mechanism.
    expect(added().date).toEqual({ year: 2011, month: null, day: null })
  })

  it('keeps 29 February out of a year that has no 29 February', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, { ...base, events: [] })

    const month = wrapper.findAll('.prm-event-date select')[0]
    await wrapper.find('.prm-event-year').setValue(2021)
    await month.setValue('2')
    expect(textsOf(wrapper, '.prm-event-date select:nth-of-type(1) option')).toBeTruthy()
    const days = () => wrapper.findAll('.prm-event-date select')[1].findAll('option').length - 1
    expect(days()).toBe(28)

    await wrapper.find('.prm-event-year').setValue(2020)
    expect(days()).toBe(29)
  })

  it('adds a guest who has no contact sheet', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, { ...base, events: [] })

    await wrapper.find('.prm-participant-add input').setValue('Someone else')
    await wrapper.find('.prm-participant-add button').trigger('click')
    await wrapper.find('.prm-event-year').setValue(2019)
    await wrapper.find('form').trigger('submit')

    expect(added().participants).toEqual([
      { contact: 'uid-1' },
      { contact: undefined, name: 'Someone else', role: undefined }
    ])
  })

  it('does not offer somebody who is already on the list', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, { ...base, events: [] })

    // The contact in view is never offered: they are on it by definition.
    expect(textsOf(wrapper, '.prm-participant-add option')).toEqual([
      'Add a contact',
      'Bruno',
      'Carla'
    ])

    await wrapper.find('.prm-participant-add select').setValue('uid-2')
    await wrapper.find('.prm-participant-add button').trigger('click')

    expect(textsOf(wrapper, '.prm-participant-add option')).toEqual(['Add a contact', 'Carla'])
  })

  it('warns that saving an edit changes the event for the other participants', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, {
      ...base,
      events: [
        event({
          title: 'The wedding',
          participants: [{ contact: 'uid-1' }, { contact: 'uid-2' }, { name: 'Dora' }]
        })
      ]
    })

    await wrapper.find('.prm-event [aria-label="Edit"]').trigger('click')

    // The point of the sentence is the names: "this is shared" with no list
    // does not tell the user whose page they are about to change.
    expect(wrapper.find('.prm-event-shared').text()).toBe(
      'This event is shared: saving it also changes it for Bruno, Dora.'
    )
  })

  it('edits the row that was opened, with the other participants kept', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, {
      ...base,
      events: [
        event({
          id: 7,
          title: 'The wedding',
          date: { year: 2015, month: 6, day: 20 },
          participants: [{ contact: 'uid-1' }, { contact: 'uid-2', role: 'best man' }]
        })
      ]
    })

    await wrapper.find('.prm-event [aria-label="Edit"]').trigger('click')
    await wrapper.find('form').trigger('submit')

    expect(updated).toHaveLength(1)
    expect(updated[0][0]).toBe(7)
    expect(updated[0][1].participants).toEqual([
      { contact: 'uid-1' },
      { contact: 'uid-2', name: undefined, role: 'best man' }
    ])
    expect(updated[0][1].date).toEqual({ year: 2015, month: 6, day: 20 })
  })

  it('names the other participants before deleting a shared event', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, {
      ...base,
      events: [
        event({
          id: 3,
          title: 'The wedding',
          participants: [{ contact: 'uid-1' }, { contact: 'uid-2' }, { contact: 'uid-3' }]
        })
      ]
    })

    await wrapper.find('.prm-event [aria-label="Delete"]').trigger('click')

    expect(confirmation(wrapper).question).toBe(
      'Delete "The wedding"? It will also be removed from Bruno, Carla.'
    )

    await confirmation(wrapper).accept()
    expect(wrapper.emitted('remove')).toEqual([[3]])
  })

  it('asks a plain question when nobody else was there', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, {
      ...base,
      events: [event({ title: 'New flat', participants: [{ contact: 'uid-1' }] })]
    })

    await wrapper.find('.prm-event [aria-label="Delete"]').trigger('click')

    expect(confirmation(wrapper).question).toBe('Delete "New flat"?')
  })

  it('keeps the event when the confirmation is declined', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, {
      ...base,
      events: [event({ participants: [{ contact: 'uid-1' }, { contact: 'uid-2' }] })]
    })

    await wrapper.find('.prm-event [aria-label="Delete"]').trigger('click')
    await confirmation(wrapper).decline()

    expect(wrapper.emitted('remove')).toBeUndefined()
  })

  it('shows a participant whose contact is not on hand rather than dropping them', () => {
    const wrapper = mountWithGettext(PRMLifeEvents, {
      ...base,
      events: [event({ participants: [{ contact: 'uid-1' }, { contact: 'uid-missing' }] })]
    })

    // Losing the row would quietly rewrite who was there.
    expect(textsOf(wrapper, '.prm-event-with')).toEqual(['With uid-missing'])
  })
})

describe('PRMLifeEvents, a write that did not get through', () => {
  it('keeps what was written about an event the server never took', async () => {
    landed = false
    const wrapper = mountWithGettext(PRMLifeEvents, { ...base, events: [] })

    await wrapper.find('input.prm-grow').setValue('Their wedding')
    await wrapper.find('.prm-event-date input').setValue('2015')
    await wrapper
      .find('textarea.prm-grow')
      .setValue('It rained all morning and stopped exactly when they walked out.')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(saved).toHaveLength(1)
    // The description is free text with no other copy.
    expect((wrapper.find('input.prm-grow').element as HTMLInputElement).value).toBe('Their wedding')
    expect((wrapper.find('textarea.prm-grow').element as HTMLTextAreaElement).value).toBe(
      'It rained all morning and stopped exactly when they walked out.'
    )
  })

  it('empties the form once the event is on the server', async () => {
    const wrapper = mountWithGettext(PRMLifeEvents, { ...base, events: [] })

    await wrapper.find('input.prm-grow').setValue('Their wedding')
    await wrapper.find('.prm-event-date input').setValue('2015')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect((wrapper.find('input.prm-grow').element as HTMLInputElement).value).toBe('')
  })
})
