// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import PRMActivities from './PRMActivities.vue'
import { flushPromises } from '@vue/test-utils'
import { mountWithGettext, textsOf, confirmation } from '../test-utils/mount'
import type { ActivityInput, PRMActivity } from '../types/prm'

const activity = (over: Partial<PRMActivity> = {}): PRMActivity => ({
  id: 1,
  book: 'personal',
  contact: 'uid-1',
  kind: 'meeting',
  summary: 'comida',
  description: '',
  happened_at: 1700000000,
  created_at: 1700000000,
  updated_at: 1700000000,
  participants: ['uid-1'],
  ...over
})

const people = [
  { uid: 'uid-1', displayName: 'Ana' },
  { uid: 'uid-2', displayName: 'Bruno' },
  { uid: 'uid-3', displayName: 'Carla' }
]

let saved: ActivityInput[] = []
let updated: Array<[number, ActivityInput]> = []
/** What the writes answer. False is "it never reached the server". */
let landed = true

const base = {
  uid: 'uid-1',
  contacts: people,
  // `save` and `update` are props rather than events because the form may only
  // clear itself once the write got through, and an event cannot answer
  // (#215), so the calls are collected here instead of read off `emitted()`.
  save: (input: ActivityInput) => {
    saved.push(input)
    return Promise.resolve(landed)
  },
  update: (id: number, input: ActivityInput) => {
    updated.push([id, input])
    return Promise.resolve(landed)
  }
}

/** The payload of the only write the component asked for. */
function added(): ActivityInput {
  expect(saved).toHaveLength(1)
  return saved[0]
}

/** The payload of the only update the component asked for. */
function edited(): ActivityInput {
  expect(updated).toHaveLength(1)
  return updated[0][1]
}

beforeEach(() => {
  vi.restoreAllMocks()
  saved = []
  updated = []
  landed = true
})

describe('PRMActivities guest list', () => {
  it('logs a lunch naming everybody who was there', async () => {
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [] })

    await wrapper.find('.prm-grow').setValue('comida de los tres')
    await wrapper.find('.prm-participant-add select').setValue('uid-2')
    await wrapper.find('.prm-participant-add button').trigger('click')
    await wrapper.find('.prm-participant-add select').setValue('uid-3')
    await wrapper.find('.prm-participant-add button').trigger('click')
    await wrapper.find('form').trigger('submit')

    expect(added().participants).toEqual(['uid-1', 'uid-2', 'uid-3'])
  })

  it('records the contact in view even when nobody else is named', async () => {
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [] })

    await wrapper.find('.prm-grow').setValue('una llamada')
    await wrapper.find('form').trigger('submit')

    expect(added().participants).toEqual(['uid-1'])
  })

  // The case that cost the most thought. An edit replaces the list on the
  // server and the only name it puts back by itself is the owner's, so sending
  // just the removable part from a guest's page would take that guest off their
  // own interaction - the one screen where the bug would be invisible, because
  // the list reloads from the server and simply loses a row.
  it('does not drop the contact in view when editing from their page as a guest', async () => {
    const lunch = activity({ contact: 'uid-2', participants: ['uid-2', 'uid-1'] })
    const wrapper = mountWithGettext(PRMActivities, {
      ...base,
      uid: 'uid-1',
      activities: [lunch]
    })

    await wrapper.find('.prm-activity button').trigger('click') // edit
    await wrapper.find('form').trigger('submit')

    const sent = edited().participants ?? []
    expect(sent).toContain('uid-1')
    expect(sent).toContain('uid-2')
  })

  it('keeps the owner and the contact in view off the removable part of the list', async () => {
    const lunch = activity({ contact: 'uid-2', participants: ['uid-2', 'uid-1', 'uid-3'] })
    const wrapper = mountWithGettext(PRMActivities, {
      ...base,
      uid: 'uid-1',
      activities: [lunch]
    })

    await wrapper.find('.prm-activity button').trigger('click')

    // Two locked rows, with the tag saying which is which, and only the third
    // person can be taken off.
    expect(textsOf(wrapper, '.prm-participant')).toEqual([
      'Bruno logged on their page',
      'Ana this contact',
      'Carla'
    ])
  })

  it('loads the people already on an interaction when editing it', async () => {
    const lunch = activity({ participants: ['uid-1', 'uid-2'] })
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [lunch] })

    await wrapper.find('.prm-activity button').trigger('click')
    await wrapper.find('form').trigger('submit')

    expect(edited().participants).toEqual(['uid-1', 'uid-2'])
  })

  it('does not offer somebody who is already on the list', async () => {
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [] })

    await wrapper.find('.prm-grow').setValue('comida')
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

  // Why an interaction nobody logged here is on this page. The server answers
  // by who was there, so without this line it reads as a duplicate.
  it('says who else was at an interaction that shows up on this page', () => {
    const lunch = activity({ contact: 'uid-2', participants: ['uid-2', 'uid-1'] })
    const wrapper = mountWithGettext(PRMActivities, {
      ...base,
      uid: 'uid-1',
      activities: [lunch]
    })

    expect(wrapper.find('.prm-activity-with').text()).toBe('With Bruno')
  })

  it('says nothing about participants when the interaction was only with this contact', () => {
    const wrapper = mountWithGettext(PRMActivities, {
      ...base,
      activities: [activity({ participants: ['uid-1'] })]
    })

    expect(wrapper.find('.prm-activity-with').exists()).toBe(false)
  })

  // A server older than ocapps v0.1.30 answers with no `participants` at all.
  // Absent is not empty: the UI must not claim the interaction was with nobody,
  // and above all must not crash reading a field that is not there.
  it('survives a server that does not keep guest lists', () => {
    const old = activity()
    delete old.participants
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [old] })

    expect(wrapper.find('.prm-activity-summary').text()).toBe('comida')
    expect(wrapper.find('.prm-activity-with').exists()).toBe(false)
  })

  it('names the other people before deleting an interaction they were at', async () => {
    const lunch = activity({ participants: ['uid-1', 'uid-2', 'uid-3'] })
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [lunch] })

    const buttons = wrapper.findAll('.prm-activity button')
    await buttons[buttons.length - 1].trigger('click') // delete

    expect(confirmation(wrapper).question).toBe(
      'Delete the interaction "comida"? It also removes it for Bruno, Carla.'
    )
  })

  it('asks the plain question when nobody else was there', async () => {
    const wrapper = mountWithGettext(PRMActivities, {
      ...base,
      activities: [activity({ participants: ['uid-1'] })]
    })

    const buttons = wrapper.findAll('.prm-activity button')
    await buttons[buttons.length - 1].trigger('click')

    expect(confirmation(wrapper).question).toBe('Delete the interaction "comida"?')
  })

  it('warns that saving an edit changes it for the others too', async () => {
    const lunch = activity({ participants: ['uid-1', 'uid-2'] })
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [lunch] })

    await wrapper.find('.prm-activity button').trigger('click')

    expect(wrapper.find('.prm-activity-shared').text()).toBe(
      'This interaction is shared: saving it also changes it for Bruno.'
    )
  })

  it('shows a UID it cannot name rather than losing the participant', () => {
    const lunch = activity({ participants: ['uid-1', 'uid-gone'] })
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [lunch] })

    expect(wrapper.find('.prm-activity-with').text()).toBe('With uid-gone')
  })

  it('clears the guest list after logging one, so the next one starts empty', async () => {
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [] })

    await wrapper.find('.prm-grow').setValue('comida')
    await wrapper.find('.prm-participant-add select').setValue('uid-2')
    await wrapper.find('.prm-participant-add button').trigger('click')
    await wrapper.find('form').trigger('submit')

    await wrapper.find('.prm-grow').setValue('llamada')
    expect(textsOf(wrapper, '.prm-participant')).toEqual(['Ana this contact'])
  })
})

describe('PRMActivities, a write that did not get through', () => {
  it('keeps the summary and the details of an interaction the server never took', async () => {
    landed = false
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [] })

    await wrapper.find('.prm-grow').setValue('Long call about the house')
    await wrapper
      .find('.prm-activity-detail')
      .setValue('He walked me through the whole situation with the roof and the neighbours.')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(saved).toHaveLength(1)
    // The details field is free text with no other copy. Clearing the form
    // before knowing threw it away and left nothing to retry with.
    expect((wrapper.find('.prm-grow').element as HTMLInputElement).value).toBe(
      'Long call about the house'
    )
    expect((wrapper.find('.prm-activity-detail').element as HTMLTextAreaElement).value).toBe(
      'He walked me through the whole situation with the roof and the neighbours.'
    )
  })

  it('empties the form once the interaction is on the server', async () => {
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [] })

    await wrapper.find('.prm-grow').setValue('Long call about the house')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    // The other half of the rule: a saved interaction left in the form invites
    // logging it twice.
    expect((wrapper.find('.prm-grow').element as HTMLInputElement).value).toBe('')
  })
})

describe('PRMActivities time of day', () => {
  const edit = async (date?: string) => {
    const wrapper = mountWithGettext(PRMActivities, { ...base, activities: [activity()] })
    await wrapper.find('[aria-label="Edit"]').trigger('click')
    await wrapper.find('.prm-grow').setValue('cena')
    if (date) await wrapper.find('input[type="date"]').setValue(date)
    await wrapper.find('form').trigger('submit')
    return edited()
  }

  it('keeps the time when only the text is edited', async () => {
    expect((await edit()).happened_at).toBe(1700000000)
  })

  it('takes the new day when the date is edited', async () => {
    expect((await edit('2023-12-01')).happened_at).toBe(new Date(2023, 11, 1).getTime() / 1000)
  })
})
