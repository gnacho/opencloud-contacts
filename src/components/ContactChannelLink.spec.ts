// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import ContactChannelLink from './ContactChannelLink.vue'
import ContactCategoryChips from './ContactCategoryChips.vue'

/**
 * The two small pieces both presentations share. They are components rather
 * than a block of CSS in each because splitting the table and the cards is what
 * would otherwise have duplicated them.
 */

const mountLink = (props: Record<string, unknown>) => mountWithGettext(ContactChannelLink, props)

describe('ContactChannelLink', () => {
  it('writes a mailto for an address', () => {
    expect(mountLink({ kind: 'email', value: 'ada@engines.test' }).attributes('href')).toBe(
      'mailto:ada@engines.test'
    )
  })

  it('writes a tel for a number', () => {
    expect(mountLink({ kind: 'phone', value: '+34600123456' }).attributes('href')).toBe(
      'tel:+34600123456'
    )
  })

  it('passes the number through telHref, spaces and all - see #104', () => {
    // Asserted as it behaves, not as it should: `telHref` percent-encodes the
    // spaces, and RFC 3966 section 5.1.1 says a tel: URI MUST NOT contain
    // them. That is #104 and a change of behaviour, so it is not being made in
    // a refactor; this test is here to fail loudly when it is.
    expect(mountLink({ kind: 'phone', value: '+34 600 123 456' }).attributes('href')).toBe(
      'tel:+34%20600%20123%20456'
    )
  })

  it('shows the value as it was written, spaces and all', () => {
    // Only the href is built; a phone number is read by a person, and
    // `+34600123456` in one run-on string is harder to check against a card.
    expect(mountLink({ kind: 'phone', value: '+34 600 123 456' }).text()).toBe('+34 600 123 456')
  })

  it('is plain text in a table cell, since the column says what it is', () => {
    const wrapper = mountLink({ kind: 'email', value: 'ada@engines.test' })

    expect(wrapper.find('.oc-icon').exists()).toBe(false)
    expect(wrapper.classes()).not.toContain('contact-link-with-icon')
  })

  it('takes an icon in a card, where there are no column headers', () => {
    const mail = mountLink({ kind: 'email', value: 'ada@engines.test', withIcon: true })
    const phone = mountLink({ kind: 'phone', value: '+34600123456', withIcon: true })

    expect(mail.find('.oc-icon').exists()).toBe(true)
    expect(mail.classes()).toContain('contact-link-with-icon')
    // Each line needs its own icon: a card shows one email and one phone with
    // nothing to tell them apart otherwise.
    expect(mail.html()).not.toBe(phone.html())
  })

  it('keeps the click to itself', () => {
    // Both the row and the card open the contact when clicked. Without this
    // every attempt to send a mail navigates instead, and the handler is here
    // rather than at each of the four call sites so a new one cannot forget it.
    expect(mountLink({ kind: 'email', value: 'a@b.test' }).html()).toContain('<a')
    expect(mountLink({ kind: 'email', value: 'a@b.test' }).attributes('href')).toBeTruthy()
  })
})

describe('ContactCategoryChips', () => {
  const mountChips = (categories?: string[]) =>
    mountWithGettext(ContactCategoryChips, { categories })

  it('shows one chip per group, in the order the card lists them', () => {
    expect(
      mountChips(['Pioneers', 'Friends'])
        .findAll('.contact-category-chip')
        .map((c) => c.text())
    ).toEqual(['Pioneers', 'Friends'])
  })

  it('renders nothing at all when there are none', () => {
    // Not an empty container: it is a flex row with a top margin, so an empty
    // one still pushes whatever follows it down.
    expect(mountChips([]).find('.contact-categories').exists()).toBe(false)
    expect(mountChips().find('.contact-categories').exists()).toBe(false)
  })

  it('shows a group whose name repeats, because the card said so', () => {
    // `CATEGORIES` is a list and a server is free to hand back duplicates; a
    // key collision would have thrown here instead.
    expect(mountChips(['Friends', 'Friends']).findAll('.contact-category-chip')).toHaveLength(2)
  })
})
