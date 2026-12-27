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

// The timeout is stated here, where the work is, not globally (#263). These cases
// render a whole book on purpose, and they are the two slowest tests in the suite by
// a factor of three: measured inside a full run, 1595 ms against a 5000 ms default.
// Under contention that figure was measured at 11311 ms, which is the failure this
// avoids. The other 1390 tests keep the short default so a genuine hang still fails
// fast.
describe('ContactsCards - a book too long to render', { timeout: 30_000 }, () => {
  /**
   * jsdom gives every element an `offsetTop` of zero, so the grid cannot tell
   * where one row of cards ends and the next begins and falls back to one card
   * per row of an assumed height. That is what makes these numbers writable:
   * one assumed screenful of 20 rows, plus 8 rows of overscan at each end.
   */
  const PITCH = 160
  const WINDOW = 20 + 8 * 2

  const book = (n: number): Contact[] =>
    Array.from({ length: n }, (_, i) =>
      contact({ uid: `card-${i}`, displayName: `Contact ${String(i).padStart(5, '0')}` })
    )

  const cardNames = (w: VueWrapper) =>
    w.findAll('.contact-card .contact-name').map((span) => span.text())

  async function scrollTo(w: VueWrapper, top: number, clientHeight = 0) {
    Object.defineProperty(w.element, 'scrollTop', { value: top, configurable: true })
    if (clientHeight) {
      Object.defineProperty(w.element, 'clientHeight', { value: clientHeight, configurable: true })
    }
    w.element.dispatchEvent(new Event('scroll'))
    await w.vm.$nextTick()
  }

  it('renders every card of an ordinary book', () => {
    const wrapper = mountCards({ contacts: book(1000) })

    expect(wrapper.findAll('.contact-card')).toHaveLength(1000)
    expect(wrapper.findAll('.grid-spacer')).toHaveLength(0)
  })

  it('renders a window of a long one', () => {
    const wrapper = mountCards({ contacts: book(5000) })

    expect(wrapper.findAll('.contact-card')).toHaveLength(WINDOW)
    expect(cardNames(wrapper)[0]).toBe('Contact 00000')
  })

  it('stands in for the cards it leaves out, so the scrollbar does not lie', () => {
    const wrapper = mountCards({ contacts: book(5000) })
    const spacers = wrapper.findAll('.grid-spacer')

    expect(spacers).toHaveLength(1)
    expect(spacers[0].attributes('style')).toContain(`${(5000 - WINDOW) * PITCH}px`)
    expect(spacers[0].attributes('aria-hidden')).toBe('true')
  })

  it('moves the window with the scroll', async () => {
    const wrapper = mountCards({ contacts: book(5000) })

    await scrollTo(wrapper, 100 * PITCH)

    expect(cardNames(wrapper)[0]).toBe('Contact 00092')
    const spacers = wrapper.findAll('.grid-spacer')
    expect(spacers).toHaveLength(2)
    expect(spacers[0].attributes('style')).toContain(`${92 * PITCH}px`)
    for (const spacer of spacers) expect(spacer.attributes('aria-hidden')).toBe('true')
  })

  it('counts the cards on a row and takes whole rows at a time', async () => {
    // What a browser does and jsdom will not: four cards sharing a row, the next
    // row 200px below. The window is then four times as many cards, because a
    // spacer can only stand in for whole rows - part of a row would push the
    // cards after it out of their columns.
    // 5002 rather than a multiple of four, so that the last row holds two cards
    // and dropping it would be visible.
    const wrapper = mountCards({ contacts: book(5002) })
    // Let the measurement that happens on mount have its turn first, where
    // every card is still at the top of the grid and nothing can be counted.
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.contact-card')).toHaveLength(WINDOW)

    const cards = (wrapper.element as HTMLElement).querySelectorAll<HTMLElement>('.contact-card')
    cards.forEach((card, i) => {
      Object.defineProperty(card, 'offsetTop', {
        value: Math.floor(i / 4) * 200,
        configurable: true
      })
    })

    await scrollTo(wrapper, 0, 900)

    // A 900px viewport of 200px rows is 5 rows, plus the overscan, of 4 cards.
    const rows = 5 + 16
    expect(wrapper.findAll('.contact-card')).toHaveLength(rows * 4)
    expect(wrapper.find('.grid-spacer').attributes('style')).toContain(
      `${(Math.ceil(5002 / 4) - rows) * 200}px`
    )
  })

  it('keeps the last, incomplete row of cards', async () => {
    // `ceil`, not `floor`: 5002 cards in rows of four is 1251 rows, the last of
    // which holds two, and a grid one row short would cut them off with no way
    // to scroll to them.
    const wrapper = mountCards({ contacts: book(5002) })
    const cards = (wrapper.element as HTMLElement).querySelectorAll<HTMLElement>('.contact-card')
    cards.forEach((card, i) => {
      Object.defineProperty(card, 'offsetTop', {
        value: Math.floor(i / 4) * 200,
        configurable: true
      })
    })

    // Scrolled to the very end of 1251 rows of 200px.
    await scrollTo(wrapper, 1251 * 200, 900)

    const names = cardNames(wrapper)
    expect(names[names.length - 1]).toBe('Contact 05001')
  })

  it('still answers for the whole book when every card is selected', () => {
    const all = book(5000)
    const wrapper = mountCards({ contacts: all, selected: new Set(all.map((c) => c.uid)) })

    expect(wrapper.findAll('.contact-card')).toHaveLength(WINDOW)
    expect(
      wrapper.findAll('.card-select').every((box) => (box.element as HTMLInputElement).checked)
    ).toBe(true)
  })
})
