// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { mountWithGettext } from '../test-utils/mount'
import ContactChannelLink from './ContactChannelLink.vue'
import ContactCategoryChips from './ContactCategoryChips.vue'

/**
 * The two small pieces both presentations share. They are components rather
 * than a block of CSS in each because splitting the table and the cards is what
 * would otherwise have duplicated them.
 */

const mountLink = (props: Record<string, unknown>) => mountWithGettext(ContactChannelLink, props)

/**
 * The link inside a container that counts clicks, which is the only way to tell
 * a stopped click from one that was never fired. Both the table row and the
 * card listen for a click to open the contact, so this is the shape it is used
 * in everywhere.
 */
function mountInRow(props: { kind: 'email' | 'phone'; value: string; withIcon?: boolean }) {
  const hits = ref(0)
  const Host = defineComponent({
    setup: () => () => h('div', { onClick: () => hits.value++ }, [h(ContactChannelLink, props)])
  })

  return { wrapper: mountWithGettext(Host), hits }
}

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

  it('drops the spaces a phone number is written with', () => {
    // RFC 3966 section 5.1.1 forbids them outright. This used to assert the
    // encoded form with a pointer to #104, so that fixing the issue would
    // break the test rather than leave it asserting stale behaviour.
    expect(mountLink({ kind: 'phone', value: '+34 600 123 456' }).attributes('href')).toBe(
      'tel:+34600123456'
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

  it('is a span, not a link, for a number that cannot be dialled', () => {
    // `telHref` returns null for one, see #104. An anchor with no href is
    // still an anchor to a browser, so the element itself has to change.
    const wrapper = mountLink({ kind: 'phone', value: '1-800-FLOWERS' })

    expect(wrapper.element.tagName).toBe('SPAN')
    expect(wrapper.attributes('href')).toBeUndefined()
    // The number is still worth reading: it is what the card holds.
    expect(wrapper.text()).toBe('1-800-FLOWERS')
  })

  it('keeps the click to itself when it is a link', async () => {
    // Both the row and the card open the contact when clicked. Without this
    // every attempt to send a mail navigates instead, and the handler lives
    // here rather than at each of the four call sites so that a new one cannot
    // forget it.
    const { wrapper, hits } = mountInRow({ kind: 'email', value: 'a@b.test' })
    await wrapper.find('a').trigger('click')

    expect(hits.value).toBe(0)
  })

  it('lets the click through when it is not', async () => {
    // The other half of the same rule. A click on plain text inside a row
    // belongs to the row, and swallowing it would leave a dead patch in the
    // middle of a card that is otherwise one big button.
    const { wrapper, hits } = mountInRow({ kind: 'phone', value: '1-800-FLOWERS' })
    await wrapper.find('span.contact-link').trigger('click')

    expect(hits.value).toBe(1)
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
