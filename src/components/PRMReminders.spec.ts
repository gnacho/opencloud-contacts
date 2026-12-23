// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'

import { mountWithGettext } from '../test-utils/mount'
import PRMReminders from './PRMReminders.vue'
import type { PRMReminder, ReminderInput } from '../types/prm'

/**
 * This component had no spec. It writes user data, and it was the only date
 * form in the app that could not keep a year nobody knows: the date input has
 * to show some year, and saving recorded whatever it was showing (#237).
 */

const reminder = (over: Partial<PRMReminder> = {}): PRMReminder => ({
  id: 1,
  book: 'personal',
  contact: 'uid-1',
  label: 'Cumple de Ana',
  frequency: 'yearly',
  recur_every: 1,
  year: null,
  month: 5,
  day: 4,
  next_at: 1777000000,
  last_fired_at: null,
  date_id: 7,
  created_at: 0,
  updated_at: 0,
  ...over
})

const sent = (w: ReturnType<typeof mountWithGettext>, event: 'add' | 'edit') =>
  (event === 'add' ? w.emitted('add')?.[0]?.[0] : w.emitted('edit')?.[0]?.[1]) as ReminderInput

const unknownYearBox = (w: ReturnType<typeof mountWithGettext>) => w.find('.prm-check input')

describe('PRMReminders', () => {
  it('shows the year of a reminder that has one and nothing where there is none', () => {
    const without = mountWithGettext(PRMReminders, { reminders: [reminder()] })
    const with_ = mountWithGettext(PRMReminders, { reminders: [reminder({ year: 1985 })] })

    // The premise of #237: this list already tells the two apart, so a year
    // invented on save is shown back to the user as if it were known.
    expect(without.text()).toContain('May 4 ')
    expect(without.text()).not.toContain('1985')
    expect(with_.text()).toContain('May 4, 1985')
  })

  it('keeps the year unknown when such a reminder is saved again', async () => {
    const wrapper = mountWithGettext(PRMReminders, { reminders: [reminder({ recur_every: 2 })] })

    await wrapper.find('[aria-label="Edit"]').trigger('click')
    expect((unknownYearBox(wrapper).element as HTMLInputElement).checked).toBe(true)

    await wrapper.find('form').trigger('submit')

    expect(sent(wrapper, 'edit').year).toBeNull()
    // The rest of the reminder travels untouched, including the link to the
    // date it was created from.
    expect(sent(wrapper, 'edit')).toMatchObject({ month: 5, day: 4, recur_every: 2, date_id: 7 })
  })

  it('keeps a year that is known', async () => {
    const wrapper = mountWithGettext(PRMReminders, { reminders: [reminder({ year: 1985 })] })

    await wrapper.find('[aria-label="Edit"]').trigger('click')
    expect((unknownYearBox(wrapper).element as HTMLInputElement).checked).toBe(false)
    await wrapper.find('form').trigger('submit')

    expect(sent(wrapper, 'edit').year).toBe(1985)
  })

  it('records no year when asked to remind of a date that has none', async () => {
    // The way in matters as much as the way back: this is a birthday whose
    // year nobody knows, and the reminder used to be stored in the current one.
    const wrapper = mountWithGettext(PRMReminders, {
      reminders: [],
      prefill: { label: 'Cumple de Ana', year: null, month: 5, day: 4, dateId: 7 }
    })

    await wrapper.find('form').trigger('submit')

    expect(sent(wrapper, 'add').year).toBeNull()
    expect(sent(wrapper, 'add')).toMatchObject({
      month: 5,
      day: 4,
      date_id: 7,
      frequency: 'yearly'
    })
  })

  it('takes the year of a date that has one', async () => {
    const wrapper = mountWithGettext(PRMReminders, {
      reminders: [],
      prefill: { label: 'Aniversario', year: 2010, month: 6, day: 12, dateId: 3 }
    })

    await wrapper.find('form').trigger('submit')

    expect(sent(wrapper, 'add').year).toBe(2010)
  })

  it('forgets the unknown year once the edit is over', async () => {
    // The form is the same element for editing and for adding, so a box left
    // ticked would record the next reminder without a year too.
    const wrapper = mountWithGettext(PRMReminders, { reminders: [reminder()] })

    await wrapper.find('[aria-label="Edit"]').trigger('click')
    await wrapper.find('form').trigger('submit')
    expect((unknownYearBox(wrapper).element as HTMLInputElement).checked).toBe(false)

    await wrapper.find('.prm-grow').setValue('Revision del coche')
    await wrapper.find('[aria-label="First occurrence"]').setValue('2027-03-09')
    await wrapper.find('form').trigger('submit')

    expect(sent(wrapper, 'add').year).toBe(2027)
  })

  it('never asks the question for a one-off, which needs a year', async () => {
    // The backend refuses a one-off without a year, so the checkbox is not
    // offered - and a frequency changed after ticking it must not send a null
    // either, which is why submit neutralises it as well.
    const wrapper = mountWithGettext(PRMReminders, { reminders: [reminder()] })

    await wrapper.find('[aria-label="Edit"]').trigger('click')
    expect((unknownYearBox(wrapper).element as HTMLInputElement).checked).toBe(true)

    await wrapper.find('[aria-label="Repeat"]').setValue('once')
    expect(wrapper.find('.prm-check').exists()).toBe(false)

    await wrapper.find('form').trigger('submit')
    expect(sent(wrapper, 'edit').year).toBe(new Date().getFullYear())
    expect(sent(wrapper, 'edit').frequency).toBe('once')
  })
})
