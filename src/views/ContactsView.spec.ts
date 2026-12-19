import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mountWithGettext } from '../test-utils/mount'
import type { Contact } from '../types/contact'

/**
 * The clickable contact rows have to work without a mouse.
 *
 * Mounted for real rather than checked as template text: an assertion that
 * `role="button"` appears in the source proves the attribute was typed, not
 * that pressing Enter opens anything. What this needs to prove is that the row
 * is focusable, is announced as a button, and that Enter and Space reach
 * `openContact` - which is the part a refactor can break while leaving every
 * attribute in place.
 *
 * Mounting needs the host application, which is not there in a test run, so the
 * three things the view takes from it are mocked: the router (the thing
 * `openContact` calls), the CardDAV client (which would try to reach a server
 * on mount) and the user/auth stores.
 */

const push = vi.fn()

vi.mock('@opencloud-eu/web-pkg', () => ({
  useRouter: () => ({ push }),
  // `user.id` and `accessToken` are not decoration: the view watches both, and
  // a missing id is how it recognises a logged-out session, at which point it
  // empties the contact store and renders its empty state instead of any rows.
  useUserStore: () => ({ user: { id: 'u-alice' } }),
  useAuthStore: () => ({ accessToken: 'token-alice' })
}))

const loadContacts = vi.fn(() => Promise.resolve([]))

vi.mock('../composables/useCardDAV', async () => {
  // Real refs, not `{ value: false }`: the template unwraps a ref and reads a
  // plain object as truthy, so a hand-rolled stand-in leaves the view stuck on
  // its loading branch with no rows to assert about.
  const { ref } = await import('vue')
  return {
    useCardDAV: () => ({
      loading: ref(false),
      error: ref(null),
      loadContacts,
      updateContactsBatch: vi.fn(() => Promise.resolve([])),
      deleteAllContacts: vi.fn(),
      discardAppTokens: vi.fn(),
      // The view renders an address-book picker from these, so they have to be
      // real refs here too: reading `.length` off an undefined is what the
      // template does otherwise, and every test in this file dies at mount.
      addressBooks: ref<{ href: string; displayName: string }[]>([]),
      defaultBook: ref<{ href: string; displayName: string } | null>(null),
      setDefaultBook: vi.fn()
    })
  }
})

function contact(uid: string, displayName: string): Contact {
  return { uid, displayName, emails: [], phones: [] } as unknown as Contact
}

const CONTACTS = [contact('u-1', 'Ada Lovelace'), contact('u-2', 'Grace Hopper')]

/**
 * The store is a real composable backed by module-level refs, so it is seeded
 * rather than mocked: the view reads the same refs the app does.
 *
 * The layout is switched by pressing the switch the user presses, not by
 * writing to the ref: that way the test also covers the control being wired to
 * the thing it claims to toggle.
 */
async function mountWithContacts(viewMode: 'cards' | 'list') {
  const { useContactStore } = await import('../composables/useContactStore')
  useContactStore().setContacts(CONTACTS)

  const ContactsView = (await import('./ContactsView.vue')).default
  const wrapper = mountWithGettext(ContactsView)

  const buttons = wrapper.findAll('.view-switch-button')
  expect(buttons.length).toBe(2)
  await buttons[viewMode === 'list' ? 0 : 1].trigger('click')
  return wrapper
}

beforeEach(() => {
  push.mockReset()
  loadContacts.mockClear()
})

describe.each([['cards', '.contact-card'] as const, ['list', '.contact-row'] as const])(
  'ContactsView %s rows',
  (viewMode, selector) => {
    it('is announced as a button and is in the tab order', async () => {
      const wrapper = await mountWithContacts(viewMode)
      const rows = wrapper.findAll(selector)
      expect(rows.length).toBe(CONTACTS.length)
      for (const row of rows) {
        expect(row.attributes('role')).toBe('button')
        // Without tabindex the role is a lie: a screen reader announces a button
        // the keyboard can never reach.
        expect(row.attributes('tabindex')).toBe('0')
      }
    })

    it('opens the contact on click', async () => {
      const wrapper = await mountWithContacts(viewMode)
      await wrapper.findAll(selector)[0].trigger('click')
      expect(push).toHaveBeenCalledTimes(1)
      expect(push.mock.calls[0][0]).toContain(encodeURIComponent('u-1'))
    })

    it('opens the contact on Enter', async () => {
      const wrapper = await mountWithContacts(viewMode)
      await wrapper.findAll(selector)[1].trigger('keyup', { key: 'Enter' })
      expect(push).toHaveBeenCalledTimes(1)
      expect(push.mock.calls[0][0]).toContain(encodeURIComponent('u-2'))
    })

    it('opens the contact on Space', async () => {
      // Space is what a screen reader user presses on anything role="button";
      // left unhandled it scrolls the page instead.
      const wrapper = await mountWithContacts(viewMode)
      await wrapper.findAll(selector)[0].trigger('keyup', { key: ' ' })
      expect(push).toHaveBeenCalledTimes(1)
    })

    it('ignores a key that is not an activation key', async () => {
      const wrapper = await mountWithContacts(viewMode)
      await wrapper.findAll(selector)[0].trigger('keyup', { key: 'a' })
      await wrapper.findAll(selector)[0].trigger('keyup', { key: 'Tab' })
      expect(push).not.toHaveBeenCalled()
    })
  }
)

describe('ContactsView accessible names', () => {
  it('names the card grid in the current language rather than hard-coding German', async () => {
    const wrapper = await mountWithContacts('cards')
    const group = wrapper.find('.contacts-cards')
    expect(group.attributes('role')).toBe('group')
    expect(group.attributes('aria-label')).toBe('Contacts')
  })

  it('gives the table a caption, since a table has no aria-label of its own worth reading', async () => {
    const wrapper = await mountWithContacts('list')
    const caption = wrapper.find('caption')
    expect(caption.exists()).toBe(true)
    expect(caption.text()).toBeTruthy()
    // Present for the screen reader, absent from the layout.
    expect(caption.classes()).toContain('sr-only')
  })
})
