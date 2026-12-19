// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import AddressBookTabs from './AddressBookTabs.vue'

/**
 * Where the list says it is looking. The interesting part is not the markup but
 * what it claims to be: these are a filter on one page, not a tablist widget,
 * and the difference is a promise about the keyboard.
 */

const books = [
  { path: '/carddav/u-1/work/', label: 'Work', count: 3 },
  { path: '/carddav/u-1/home/', label: 'Home', count: 0 }
]

const mountTabs = (over: Record<string, unknown> = {}) =>
  mountWithGettext(AddressBookTabs, { books, total: 3, current: '', ...over })

describe('AddressBookTabs', () => {
  it('offers every book plus one for all of them', () => {
    expect(
      mountTabs()
        .findAll('.book-tab')
        .map((b) => b.text())
    ).toEqual(['All contacts 3', 'Work 3', 'Home 0'])
  })

  it('shows a book with nothing in it, instead of hiding it', () => {
    // An empty book is worth seeing: it is where a move can send a contact,
    // and the alternative is opening each book in turn to find out.
    expect(mountTabs().text()).toContain('Home')
  })

  it('marks the book being shown, and only that one', () => {
    const wrapper = mountTabs({ current: '/carddav/u-1/work/' })
    const active = wrapper.findAll('.book-tab.is-active')

    expect(active).toHaveLength(1)
    expect(active[0].text()).toBe('Work 3')
  })

  it('marks the all-contacts tab when no book is named', () => {
    const active = mountTabs().findAll('.book-tab.is-active')

    expect(active).toHaveLength(1)
    expect(active[0].text()).toBe('All contacts 3')
  })

  it('says which one is current to a screen reader, not just in colour', () => {
    const wrapper = mountTabs({ current: '/carddav/u-1/home/' })

    expect(wrapper.findAll('.book-tab').map((b) => b.attributes('aria-current'))).toEqual([
      undefined,
      undefined,
      'true'
    ])
  })

  it('does not claim to be a tablist, which would promise arrow keys', () => {
    // `aria-current` on a link-like button is the honest description. Saying
    // role="tab" tells a screen reader user that Left and Right move between
    // them, which nothing here implements.
    const wrapper = mountTabs()

    expect(wrapper.find('[role="tablist"]').exists()).toBe(false)
    expect(wrapper.find('[role="tab"]').exists()).toBe(false)
    expect(wrapper.find('nav').attributes('aria-label')).toBe('Address books')
  })

  it('asks for a book by its path when one is clicked', () => {
    const wrapper = mountTabs()
    wrapper.findAll('.book-tab')[1].trigger('click')

    expect(wrapper.emitted('select')).toEqual([['/carddav/u-1/work/']])
  })

  it('asks for the empty path from the all-contacts tab', () => {
    const wrapper = mountTabs({ current: '/carddav/u-1/work/' })
    wrapper.findAll('.book-tab')[0].trigger('click')

    expect(wrapper.emitted('select')).toEqual([['']])
  })

  it('re-emits the book that is already current', () => {
    // Clicking the active tab is not special-cased: the parent writes the same
    // route it is already on, which is a no-op, and swallowing it here would
    // be a rule to remember for no gain.
    const wrapper = mountTabs({ current: '/carddav/u-1/work/' })
    wrapper.findAll('.book-tab')[1].trigger('click')

    expect(wrapper.emitted('select')).toEqual([['/carddav/u-1/work/']])
  })

  it('is buttons, so a click is not a navigation', () => {
    // An <a href> would make the browser load the page again; the parent
    // replaces the query on the router it already has.
    expect(mountTabs().findAll('a')).toHaveLength(0)
    expect(mountTabs().findAll('button[type="button"]')).toHaveLength(3)
  })
})
