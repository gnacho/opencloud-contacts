// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import ContactAvatar from './ContactAvatar.vue'
import type { Contact } from '../types/contact'

/**
 * The circle next to a name, in four places that each had their own copy of it:
 * a table row, a card in the grid, and twice in the header of a contact's own
 * page.
 */

const contact = (over: Partial<Contact> = {}): Contact =>
  ({
    uid: 'u',
    displayName: 'Ada Lovelace',
    firstName: 'Ada',
    lastName: 'Lovelace',
    emails: [],
    phones: [],
    addresses: [],
    raw: '',
    ...over
  }) as Contact

const mount = (over: Partial<Contact> = {}, size?: 'sm' | 'lg' | 'xl') =>
  mountWithGettext(ContactAvatar, { contact: contact(over), ...(size ? { size } : {}) })

describe('ContactAvatar', () => {
  it('shows the photo when there is one, and no initials behind it', () => {
    const wrapper = mount({ photoUrl: 'blob:abc' })

    expect(wrapper.find('img').attributes('src')).toBe('blob:abc')
    expect(wrapper.find('.contact-avatar-initials').exists()).toBe(false)
    // A background colour behind an opaque image is only a flash while it
    // loads, so there is no inline style at all.
    expect(wrapper.find('.contact-avatar').attributes('style')).toBeUndefined()
  })

  it('falls back to initials on a colour derived from the name', () => {
    const wrapper = mount()

    expect(wrapper.find('.contact-avatar-initials').text()).toBe('AL')
    expect(wrapper.find('.contact-avatar').attributes('style')).toContain('background-color')
  })

  // -------------------------------------------------------------------
  // The a11y half, which is why this is one component and not four
  // -------------------------------------------------------------------

  it('is hidden from a screen reader whether or not there is a photo', () => {
    // The display name is always rendered right next to this, in all four
    // places. Announcing the circle as well says the name twice, or reads out
    // "AL" as a word in front of the name it was made from.
    expect(mount().attributes('aria-hidden')).toBe('true')
    expect(mount({ photoUrl: 'blob:abc' }).attributes('aria-hidden')).toBe('true')
  })

  it('gives the photo an empty alt rather than the name again', () => {
    // The list used `:alt="contact.displayName"` and then hid the element that
    // carried it, so the alt was unreachable and would have been a duplicate
    // if it had not been.
    expect(mount({ photoUrl: 'blob:abc' }).find('img').attributes('alt')).toBe('')
  })

  it('never leaves the initials audible while hiding the photo', () => {
    // The exact inversion that was there: `:aria-hidden="!!contact.photoUrl"`.
    const withPhoto = mount({ photoUrl: 'blob:abc' })
    const without = mount()

    expect(withPhoto.attributes('aria-hidden')).toBe(without.attributes('aria-hidden'))
  })

  // -------------------------------------------------------------------
  // Sizes
  // -------------------------------------------------------------------

  it('is row-sized unless told otherwise', () => {
    expect(mount().classes()).toContain('contact-avatar--sm')
  })

  it('takes the size the caller asks for', () => {
    expect(mount({}, 'lg').classes()).toContain('contact-avatar--lg')
    expect(mount({}, 'xl').classes()).toContain('contact-avatar--xl')
  })

  it('reads a card with no structured name the way a person would', () => {
    // The bug the extraction uncovered: three copies of the initials and the
    // odd one out was the correct one.
    expect(
      mount({ firstName: undefined, lastName: undefined }).find('.contact-avatar-initials').text()
    ).toBe('AL')
  })
})
