// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import PRMDebts from './PRMDebts.vue'
import { mountWithGettext, textsOf, confirmation } from '../test-utils/mount'
import type { DebtBalance, PRMDebt } from '../types/prm'

/**
 * These tests mount the component. The suite had none that did, and the one
 * release-breaking bug this app has shipped (#34) was a template that no
 * amount of testing the logic around it could have caught.
 *
 * What is checked here is the wiring: that the numbers the money helpers
 * return reach the screen, that the form refuses what the backend would
 * refuse, and that editing a row loads it back unchanged.
 */

const debt = (over: Partial<PRMDebt> = {}): PRMDebt => ({
  id: 1,
  book: 'personal',
  contact: 'uid-1',
  direction: 'they_owe',
  amount: 1250,
  currency: 'EUR',
  status: 'outstanding',
  settled_at: null,
  created_at: 1700000000,
  updated_at: 1700000000,
  ...over
})

const balance = (over: Partial<DebtBalance> = {}): DebtBalance => ({
  currency: 'EUR',
  they_owe: 1250,
  i_owe: 0,
  net: 1250,
  ...over
})

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('PRMDebts', () => {
  it('shows one balance line per currency and no total across them', () => {
    const wrapper = mountWithGettext(PRMDebts, {
      debts: [debt(), debt({ id: 2, currency: 'GBP', amount: 500, direction: 'i_owe' })],
      balances: [balance(), balance({ currency: 'GBP', they_owe: 0, i_owe: 500, net: -500 })]
    })

    const lines = textsOf(wrapper, '.prm-balance')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain('12.50')
    expect(lines[1]).toContain('5.00')

    // The absence is the feature: there are no exchange rates in this app, so
    // any figure summing the two would be invented. 1250 + 500 = 1750 is the
    // number a naive total would print.
    expect(wrapper.text()).not.toContain('17.50')
  })

  it('does not call a zero balance settled when debts are open both ways', () => {
    const wrapper = mountWithGettext(PRMDebts, {
      debts: [debt(), debt({ id: 2, direction: 'i_owe' })],
      balances: [balance({ they_owe: 1250, i_owe: 1250, net: 0 })]
    })

    const line = textsOf(wrapper, '.prm-balance')[0]
    expect(line).toContain('with debts open both ways')
    // Both sides are shown, since the net alone hides the whole story.
    expect(line).toContain('12.50')
    expect(wrapper.text()).not.toContain('Nothing outstanding')
  })

  it('calls a zero balance settled when nothing is open', () => {
    const wrapper = mountWithGettext(PRMDebts, {
      debts: [debt({ status: 'settled', settled_at: 1700003000 })],
      balances: [balance({ they_owe: 0, i_owe: 0, net: 0 })]
    })

    expect(textsOf(wrapper, '.prm-balance')[0]).toContain('Nothing outstanding in EUR')
  })

  it('renders no balance box at all when there is nothing outstanding', () => {
    const wrapper = mountWithGettext(PRMDebts, { debts: [], balances: [] })

    expect(wrapper.find('.prm-balances').exists()).toBe(false)
    expect(wrapper.find('.prm-empty').text()).toBe('Nothing owed either way.')
  })

  it('puts outstanding debts before settled ones', () => {
    const wrapper = mountWithGettext(PRMDebts, {
      debts: [
        debt({ id: 1, amount: 100, status: 'settled', settled_at: 1700003000 }),
        debt({ id: 2, amount: 200, status: 'outstanding' })
      ],
      balances: []
    })

    const amounts = textsOf(wrapper, '.prm-debt-amount')
    expect(amounts).toEqual(['€2.00', '€1.00'])
    expect(wrapper.findAll('.prm-debt')[1].classes()).toContain('prm-debt--settled')
  })

  it('emits the typed amount as integer minor units', async () => {
    const wrapper = mountWithGettext(PRMDebts, { debts: [], balances: [] })

    await wrapper.find('.prm-amount').setValue('12,50')
    await wrapper.find('.prm-currency').setValue('eur')
    await wrapper.find('.prm-grow').setValue('  dinner  ')
    await wrapper.find('form').trigger('submit')

    // 1250, not 1249.9999999999998, which is what the float route gives.
    expect(wrapper.emitted('add')?.[0]).toEqual([
      { direction: 'they_owe', amount: 1250, currency: 'EUR', reason: 'dinner' }
    ])
  })

  it('reads the amount with the scale of its currency, not with a hundred', async () => {
    const wrapper = mountWithGettext(PRMDebts, { debts: [], balances: [] })

    await wrapper.find('.prm-amount').setValue('1200')
    await wrapper.find('.prm-currency').setValue('JPY')
    await wrapper.find('form').trigger('submit')

    // 1200 yen is 1200 minor units: the currency has no decimal places. Any
    // route through "multiply by a hundred" files it as 120000, a debt a
    // hundred times too large, and only the one user owing in yen finds out.
    expect(wrapper.emitted('add')?.[0]?.[0]).toMatchObject({ amount: 1200, currency: 'JPY' })
  })

  it('refuses an amount of zero and a currency that is not three letters', async () => {
    const wrapper = mountWithGettext(PRMDebts, { debts: [], balances: [] })

    await wrapper.find('.prm-currency').setValue('euros')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('.prm-error').text()).toContain('three letter currency code')
    expect(wrapper.emitted('add')).toBeUndefined()

    await wrapper.find('.prm-currency').setValue('EUR')
    await wrapper.find('.prm-amount').setValue('0')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('.prm-error').text()).toContain('greater than zero')
    expect(wrapper.emitted('add')).toBeUndefined()
  })

  it('keeps a settled debt settled when the amount is corrected', async () => {
    // Measured against the backend: the endpoint replaces the row, an absent
    // status normalises to 'outstanding', and the settlement date goes with it.
    // Correcting 45.00 to 50.00 reopened a debt that had been paid and put the
    // money back into the balance (#234).
    const wrapper = mountWithGettext(PRMDebts, {
      debts: [debt({ status: 'settled', settled_at: 1700000000, amount: 4500 })],
      balances: []
    })

    await wrapper.find('[aria-label="Edit"]').trigger('click')
    await wrapper.find('.prm-amount').setValue('50.00')
    await wrapper.find('form').trigger('submit')

    const sent = wrapper.emitted('edit')?.[0]?.[1] as { amount: number; status?: string }
    expect(sent.amount).toBe(5000)
    expect(sent.status).toBe('settled')
  })

  it('loads a debt back into the form unchanged and emits it as an edit', async () => {
    const wrapper = mountWithGettext(PRMDebts, {
      debts: [debt({ amount: 1999, currency: 'EUR', direction: 'i_owe', reason: 'taxi' })],
      balances: []
    })

    await wrapper.find('[aria-label="Edit"]').trigger('click')

    const amount = wrapper.find('.prm-amount').element as HTMLInputElement
    expect(amount.value).toBe('19.99')
    expect((wrapper.find('.prm-grow').element as HTMLInputElement).value).toBe('taxi')
    expect((wrapper.find('.prm-direction').element as HTMLSelectElement).value).toBe('i_owe')

    // Saving without touching anything has to produce what was loaded: a round
    // trip that loses the cents is the bug this prefill exists to avoid.
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('edit')?.[0]).toEqual([
      1,
      { direction: 'i_owe', amount: 1999, currency: 'EUR', reason: 'taxi', status: 'outstanding' }
    ])

    // And the form goes back to being an add form.
    expect(wrapper.find('.prm-amount').exists()).toBe(true)
    expect((wrapper.find('.prm-amount').element as HTMLInputElement).value).toBe('')
  })

  it('emits toggle from the checkbox and asks before deleting', async () => {
    const wrapper = mountWithGettext(PRMDebts, { debts: [debt()], balances: [] })

    await wrapper.find('input[type="checkbox"]').trigger('change')
    expect(wrapper.emitted('toggle')?.[0]?.[0]).toMatchObject({ id: 1 })

    await wrapper.find('[aria-label="Delete"]').trigger('click')
    expect(confirmation(wrapper).asked).toBe(true)
    await confirmation(wrapper).decline()
    expect(wrapper.emitted('remove')).toBeUndefined()

    await wrapper.find('[aria-label="Delete"]').trigger('click')
    await confirmation(wrapper).accept()
    expect(wrapper.emitted('remove')?.[0]).toEqual([1])
  })

  it('disables the submit button while the panel is busy', () => {
    const wrapper = mountWithGettext(PRMDebts, { debts: [], balances: [], busy: true })

    expect((wrapper.find('button[type="submit"]').element as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows the amounts in Spanish when the app is in Spanish', () => {
    const wrapper = mountWithGettext(
      PRMDebts,
      { debts: [debt({ amount: 123456 })], balances: [balance({ they_owe: 123456, net: 123456 })] },
      { language: 'es' }
    )

    // The whole point of holding minor units: 1234,56 with a comma, grouped
    // the way the locale groups, and not a float rounded on the way out.
    expect(textsOf(wrapper, '.prm-debt-amount')[0]).toContain('1234,56')
    expect(textsOf(wrapper, '.prm-balance')[0]).toContain('Me deben')
  })
})
