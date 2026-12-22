// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import PRMGifts from './PRMGifts.vue'
import { mountWithGettext, textsOf, confirmation } from '../test-utils/mount'
import type { PRMGift } from '../types/prm'

const gift = (over: Partial<PRMGift> = {}): PRMGift => ({
  id: 1,
  book: 'personal',
  contact: 'uid-1',
  name: 'A kite',
  status: 'idea',
  amount: null,
  created_at: 1700000000,
  updated_at: 1700000000,
  ...over
})

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('PRMGifts', () => {
  it('reads as a shopping list: ideas first, then the newest', () => {
    const wrapper = mountWithGettext(PRMGifts, {
      gifts: [
        gift({ id: 1, name: 'Given last year', status: 'given', created_at: 1600000000 }),
        gift({ id: 2, name: 'Old idea', created_at: 1500000000 }),
        gift({ id: 3, name: 'New idea', created_at: 1700000000 })
      ]
    })

    expect(textsOf(wrapper, '.prm-gift-name')).toEqual(['New idea', 'Old idea', 'Given last year'])
    expect(wrapper.findAll('.prm-gift')[2].classes()).toContain('prm-gift--done')
  })

  it('marks each state with its own icon', () => {
    const wrapper = mountWithGettext(PRMGifts, {
      gifts: [
        gift({ id: 1, status: 'idea', created_at: 3 }),
        gift({ id: 2, status: 'given', created_at: 2 }),
        gift({ id: 3, status: 'received', created_at: 1 })
      ]
    })

    const icons = wrapper.findAll('.prm-gift').map((li) => li.find('.oc-icon').attributes('name'))
    expect(icons).toEqual(['lightbulb', 'gift', 'inbox-archive'])
  })

  it('shows a price only when there is one', () => {
    const wrapper = mountWithGettext(PRMGifts, {
      gifts: [
        gift({ id: 1, name: 'Priced', amount: 2500, currency: 'EUR', created_at: 2 }),
        gift({ id: 2, name: 'Unpriced', amount: null, created_at: 1 })
      ]
    })

    const rows = wrapper.findAll('.prm-gift')
    expect(rows[0].find('.prm-gift-price').text()).toBe('€25.00')
    // An empty price element would be a stray gap in the row, and a gift
    // received usually has no price at all.
    expect(rows[1].find('.prm-gift-price').exists()).toBe(false)
  })

  it('sends no currency when there is no price', async () => {
    const wrapper = mountWithGettext(PRMGifts, { gifts: [] })

    await wrapper.find('[aria-label="Gift"]').setValue('A plant')
    await wrapper.find('[aria-label="Currency"]').setValue('EUR')
    await wrapper.find('form').trigger('submit')

    // The backend clears the currency of a priceless gift, so sending one is a
    // field that vanishes between the form and the next reload.
    expect(wrapper.emitted('add')?.[0]).toEqual([
      { name: 'A plant', occasion: '', status: 'idea', amount: null, currency: '' }
    ])
  })

  it('refuses a price without a currency, and says so', async () => {
    const wrapper = mountWithGettext(PRMGifts, { gifts: [] })

    await wrapper.find('[aria-label="Gift"]').setValue('A book')
    await wrapper.find('[aria-label="Price"]').setValue('12,50')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.find('.prm-error').text()).toContain('three letter currency code')
    expect(wrapper.emitted('add')).toBeUndefined()

    await wrapper.find('[aria-label="Currency"]').setValue('EUR')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('add')?.[0]).toEqual([
      { name: 'A book', occasion: '', status: 'idea', amount: 1250, currency: 'EUR' }
    ])
  })

  it('takes the scale from the currency instead of assuming a hundred', async () => {
    const wrapper = mountWithGettext(PRMGifts, { gifts: [] })

    await wrapper.find('[aria-label="Gift"]').setValue('A fan')
    await wrapper.find('[aria-label="Price"]').setValue('1200')
    await wrapper.find('[aria-label="Currency"]').setValue('JPY')
    await wrapper.find('form').trigger('submit')

    // Yen has no decimal places, so 1200 yen is 1200 minor units. Any route
    // through "multiply by a hundred" records it as 120000, and the mistake
    // only ever surfaces for the one person who buys something in yen.
    expect(wrapper.emitted('add')?.[0]?.[0]).toMatchObject({ amount: 1200, currency: 'JPY' })
  })

  it('shows a price in a currency with no decimals without inventing any', () => {
    const wrapper = mountWithGettext(PRMGifts, {
      gifts: [gift({ amount: 1200, currency: 'JPY' })]
    })

    expect(wrapper.find('.prm-gift-price').text()).toBe('¥1,200')
  })

  it('will not submit a gift with no name', async () => {
    const wrapper = mountWithGettext(PRMGifts, { gifts: [] })

    const submit = wrapper.find('button[type="submit"]').element as HTMLButtonElement
    expect(submit.disabled).toBe(true)

    // Disabled is a hint, not a guarantee: a form submits on Enter too.
    await wrapper.find('[aria-label="Gift"]').setValue('   ')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('add')).toBeUndefined()
  })

  it('loads a priced gift back into the form and saves it unchanged', async () => {
    const wrapper = mountWithGettext(PRMGifts, {
      gifts: [
        gift({
          name: 'A record',
          occasion: 'Birthday',
          status: 'given',
          amount: 1999,
          currency: 'EUR',
          // This form has no field for the note, and the endpoint replaces the
          // row, so "unchanged" has to include what the form cannot see (#234).
          note: 'Lo vio en la libreria de la esquina'
        })
      ]
    })

    await wrapper.find('[aria-label="Edit"]').trigger('click')
    expect((wrapper.find('[aria-label="Price"]').element as HTMLInputElement).value).toBe('19.99')
    expect((wrapper.find('[aria-label="Kind"]').element as HTMLSelectElement).value).toBe('given')

    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('edit')?.[0]).toEqual([
      1,
      {
        name: 'A record',
        occasion: 'Birthday',
        status: 'given',
        amount: 1999,
        currency: 'EUR',
        note: 'Lo vio en la libreria de la esquina'
      }
    ])
  })

  it('names the gift in the delete confirmation, and obeys a no', async () => {
    const wrapper = mountWithGettext(PRMGifts, { gifts: [gift({ name: 'A kite' })] })

    await wrapper.find('[aria-label="Delete"]').trigger('click')
    expect(confirmation(wrapper).question).toContain('A kite')

    await confirmation(wrapper).decline()
    expect(wrapper.emitted('remove')).toBeUndefined()
  })

  it('deletes the gift once the confirmation is accepted', async () => {
    const wrapper = mountWithGettext(PRMGifts, { gifts: [gift({ id: 7, name: 'A kite' })] })

    await wrapper.find('[aria-label="Delete"]').trigger('click')
    await confirmation(wrapper).accept()

    expect(wrapper.emitted('remove')?.[0]).toEqual([7])
    // The dialog is gone, rather than left open behind the deletion.
    expect(confirmation(wrapper).asked).toBe(false)
  })

  it('shows a status a newer backend invented as itself', () => {
    const wrapper = mountWithGettext(PRMGifts, {
      // A build that has never heard of this status still has to render a row
      // the user can read and delete.
      gifts: [gift({ status: 'wrapped' as PRMGift['status'] })]
    })

    expect(wrapper.find('.prm-gift-meta').text()).toContain('wrapped')
  })
})
