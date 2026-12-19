// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import PRMBelongings from './PRMBelongings.vue'
import { mountWithGettext, textsOf } from '../test-utils/mount'
import type { DebtBalance, PRMDebt, PRMGift, PRMPet } from '../types/prm'

const gift = (over: Partial<PRMGift> = {}): PRMGift => ({
  id: 1,
  book: 'personal',
  contact: 'uid-1',
  name: 'A kite',
  status: 'idea',
  amount: null,
  created_at: 1,
  updated_at: 1,
  ...over
})

const debt = (over: Partial<PRMDebt> = {}): PRMDebt => ({
  id: 1,
  book: 'personal',
  contact: 'uid-1',
  direction: 'they_owe',
  amount: 1000,
  currency: 'EUR',
  status: 'outstanding',
  settled_at: null,
  created_at: 1,
  updated_at: 1,
  ...over
})

const pet = (over: Partial<PRMPet> = {}): PRMPet => ({
  id: 1,
  book: 'personal',
  contact: 'uid-1',
  name: 'Laika',
  species: 'dog',
  born: null,
  died: null,
  created_at: 1,
  updated_at: 1,
  ...over
})

const base = {
  gifts: [] as PRMGift[],
  debts: [] as PRMDebt[],
  balances: [] as DebtBalance[],
  pets: [] as PRMPet[],
  species: [{ slug: 'dog' }],
  loaded: true
}

describe('PRMBelongings', () => {
  it('shows three sections with only the first open', () => {
    const wrapper = mountWithGettext(PRMBelongings, { ...base })

    expect(textsOf(wrapper, '.prm-section-title')).toEqual(['Gifts', 'Debts', 'Pets'])
    expect(
      wrapper.findAll('.prm-section-toggle').map((b) => b.attributes('aria-expanded'))
    ).toEqual(['true', 'false', 'false'])

    // All three bodies are rendered and two are hidden, rather than being
    // created on expand: opening a section must not cost a mount, and a
    // contact with nothing recorded has to show headings, not empty forms.
    expect(wrapper.find('.prm-gifts').isVisible()).toBe(true)
    expect(wrapper.find('.prm-debts').isVisible()).toBe(false)
    expect(wrapper.find('.prm-pets').isVisible()).toBe(false)
  })

  it('opens and closes a section on its heading', async () => {
    const wrapper = mountWithGettext(PRMBelongings, { ...base })

    await wrapper.findAll('.prm-section-toggle')[2].trigger('click')
    expect(wrapper.find('.prm-pets').isVisible()).toBe(true)
    expect(wrapper.findAll('.prm-section')[2].classes()).toContain('prm-section--open')

    await wrapper.findAll('.prm-section-toggle')[2].trigger('click')
    expect(wrapper.find('.prm-pets').isVisible()).toBe(false)
  })

  it('counts what is pending, not every row', () => {
    const wrapper = mountWithGettext(PRMBelongings, {
      ...base,
      gifts: [gift({ id: 1 }), gift({ id: 2, status: 'given' })],
      debts: [debt({ id: 1 }), debt({ id: 2, status: 'settled', settled_at: 2 })],
      pets: [pet()]
    })

    // A gift already given and a debt already settled are history: a badge
    // that counted them would never go down.
    expect(textsOf(wrapper, '.prm-section-count')).toEqual(['1', '1', '1'])
  })

  it('shows no count at all for an empty section', () => {
    const wrapper = mountWithGettext(PRMBelongings, { ...base, pets: [pet()] })

    // A grey zero next to every heading is noise on the contacts that have
    // nothing recorded, which is most of them.
    expect(wrapper.findAll('.prm-section-count')).toHaveLength(1)
  })

  it('waits with a spinner only while it has never loaded', () => {
    const loading = mountWithGettext(PRMBelongings, { ...base, loading: true, loaded: false })
    expect(loading.find('.oc-spinner').exists()).toBe(true)
    expect(loading.find('.prm-section').exists()).toBe(false)

    // Reloading after a change keeps the sections on screen: replacing them
    // with a spinner on every save makes the panel flash.
    const reloading = mountWithGettext(PRMBelongings, { ...base, loading: true, loaded: true })
    expect(reloading.find('.oc-spinner').exists()).toBe(false)
    expect(reloading.findAll('.prm-section')).toHaveLength(3)
  })

  it('forwards what each section emits, naming which collection it came from', async () => {
    const wrapper = mountWithGettext(PRMBelongings, {
      ...base,
      gifts: [gift()],
      debts: [debt()],
      pets: [pet()]
    })

    // The three sections emit the same event names, so the panel can only tell
    // them apart by the suffix this component adds. Getting that wrong would
    // file a pet as a gift, and every unit test of the children would pass.
    await wrapper.findAllComponents({ name: 'PRMGifts' })[0].vm.$emit('remove', 7)
    await wrapper.findAllComponents({ name: 'PRMDebts' })[0].vm.$emit('remove', 8)
    await wrapper.findAllComponents({ name: 'PRMPets' })[0].vm.$emit('remove', 9)

    expect(wrapper.emitted('remove-gift')?.[0]).toEqual([7])
    expect(wrapper.emitted('remove-debt')?.[0]).toEqual([8])
    expect(wrapper.emitted('remove-pet')?.[0]).toEqual([9])

    await wrapper.findAllComponents({ name: 'PRMDebts' })[0].vm.$emit('toggle', debt())
    expect(wrapper.emitted('toggle-debt')?.[0]?.[0]).toMatchObject({ id: 1 })
  })

  it('hands the balances to the debts section and the catalogue to the pets one', () => {
    const wrapper = mountWithGettext(PRMBelongings, {
      ...base,
      balances: [{ currency: 'EUR', they_owe: 1000, i_owe: 0, net: 1000 }],
      species: [{ slug: 'cat' }, { slug: 'other' }]
    })

    expect(wrapper.find('.prm-balance').text()).toContain('10.00')
    expect(textsOf(wrapper, '.prm-species option')).toEqual(['Cat', 'Other'])
  })

  it('names the sections in Spanish when the app is in Spanish', () => {
    const wrapper = mountWithGettext(PRMBelongings, { ...base }, { language: 'es' })

    expect(textsOf(wrapper, '.prm-section-title')).toEqual(['Regalos', 'Deudas', 'Mascotas'])
  })
})
