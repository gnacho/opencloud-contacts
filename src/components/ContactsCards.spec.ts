// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import type { VueWrapper } from '@vue/test-utils'
import { mountWithGettext } from '../test-utils/mount'
import ContactsCards from './ContactsCards.vue'
import type { Contact } from '../types/contact'

/**
 * The card half of the list. A card is reached by keyboard as a single control,
 * which is the part worth mounting: `role="button"` with a tabindex is a
 * promise that Enter and Space activate it, and nothing but a real keyup proves
 * the promise is kept.
 */

const contact = (over: Partial<Contact> = {}): Contact =>
  ({
    uid: over.displayName ?? 'u',
    displayName: 'Ada Lovelace',
    emails: [],
    phones: [],
    addresses: [],
    raw: '',
    ...over
  }) as Contact

const ada = contact({
  displayName: 'Ada Lovelace',
  title: 'Mathematician',
  organization: 'Analytical Engines',
  categories: ['Pioneers'],
  emails: [{ value: 'ada@engines.test', type: 'work' }],
  phones: [{ value: '+34600123456', type: 'cell' }]
} as Partial<Contact>)

function mountCards(over: Record<string, unknown> = {}): VueWrapper {
  return mountWithGettext(ContactsCards, {
    contacts: [ada],
    selected: new Set<string>(),
    ...over
  })
}

describe('ContactsCards - what it shows', () => {
  it('shows the name, the title and the organisation of a contact', () => {
    const text = mountCards().text()

    expect(text).toContain('Ada Lovelace')
    expect(text).toContain('Mathematician')
    expect(text).toContain('Analytical Engines')
  })

  it('shows the first email and the first phone as links', () => {
    const wrapper = mountCards()
    const hrefs = wrapper.findAll('.card-lines a').map((a) => a.attributes('href'))

    expect(hrefs).toEqual(['mailto:ada@engines.test', 'tel:+34600123456'])
  })

  it('leaves out the line block entirely for a contact with neither', () => {
    // An empty flex column still takes its gap, so a card with no contact
    // details would be taller than it has anything to show.
    const wrapper = mountCards({ contacts: [contact({ displayName: 'Nobody' })] })

    expect(wrapper.find('.card-lines').exists()).toBe(false)
  })

  it('shows the group chips, and nothing at all without them', () => {
    expect(mountCards().find('.contact-category-chip').text()).toBe('Pioneers')
    expect(
      mountCards({ contacts: [contact({ displayName: 'Nobody' })] })
        .find('.contact-categories')
        .exists()
    ).toBe(false)
  })

  it('labels the grid, since the cards are not a list element', () => {
    // `role="group"` with a name is what tells a screen reader where the
    // contacts begin; the table gets the same from its caption.
    const grid = mountCards().find('.contacts-cards')

    expect(grid.attributes('role')).toBe('group')
    expect(grid.attributes('aria-label')).toBe('Contacts')
  })
})

describe('ContactsCards - opening a contact', () => {
  it('opens on a click', async () => {
    const wrapper = mountCards()
    await wrapper.find('.contact-card').trigger('click')

    expect(wrapper.emitted('open')).toEqual([[ada]])
  })

  it('opens on Enter, because a card claims to be a button', async () => {
    const wrapper = mountCards()
    const card = wrapper.find('.contact-card')

    expect(card.attributes('role')).toBe('button')
    expect(card.attributes('tabindex')).toBe('0')

    await card.trigger('keyup.enter')
    expect(wrapper.emitted('open')).toEqual([[ada]])
  })

  it('opens on Space as well', async () => {
    const wrapper = mountCards()
    await wrapper.find('.contact-card').trigger('keyup.space')

    expect(wrapper.emitted('open')).toEqual([[ada]])
  })

  it('does not open when the checkbox is clicked', async () => {
    // Selecting a card would otherwise navigate away from the list.
    const wrapper = mountCards()
    await wrapper.find('.card-select').trigger('click')

    expect(wrapper.emitted('open')).toBeUndefined()
    expect(wrapper.emitted('toggle-select')).toHaveLength(1)
  })

  it('does not open when a mail or phone link is clicked', async () => {
    const wrapper = mountCards()
    await wrapper.find('.card-lines a').trigger('click')

    expect(wrapper.emitted('open')).toBeUndefined()
  })
})

describe('ContactsCards - selection', () => {
  it('ticks the cards the parent says are selected', () => {
    const wrapper = mountCards({
      contacts: [ada, contact({ displayName: 'Nobody' })],
      selected: new Set(['Ada Lovelace'])
    })

    expect(
      wrapper.findAll('.card-select').map((b) => (b.element as HTMLInputElement).checked)
    ).toEqual([true, false])
  })

  it('names the contact in the label of its checkbox', () => {
    expect(mountCards().find('.card-select').attributes('aria-label')).toBe('Select Ada Lovelace')
  })

  it('passes the click event up, for a shift-click range', async () => {
    const wrapper = mountCards()
    await wrapper.find('.card-select').trigger('click', { shiftKey: true })

    const [[uid, event]] = wrapper.emitted('toggle-select') as [string, MouseEvent][]
    expect(uid).toBe('Ada Lovelace')
    expect(event.shiftKey).toBe(true)
  })
})
