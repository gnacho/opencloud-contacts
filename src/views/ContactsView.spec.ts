import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { mountWithGettext } from '../test-utils/mount'
import type { Contact } from '../types/contact'
import { version as appVersion } from '../../package.json'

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
  useRouter: () => ({ push, replace }),
  // The address book filter lives in the route, so the view reads a ref and
  // writes through `replace`.
  useRoute: () => route,
  // `user.id` and `accessToken` are not decoration: the view watches both, and
  // a missing id is how it recognises a logged-out session, at which point it
  // empties the contact store and renders its empty state instead of any rows.
  useUserStore: () => ({ user: { id: 'u-alice' } }),
  useAuthStore: () => ({ accessToken: 'token-alice' })
}))

const loadContacts = vi.fn(() => Promise.resolve([]))

const route = ref({ query: {} as Record<string, string> })
const replace = vi.fn((to: { query: Record<string, string> }) => {
  route.value = { query: to.query }
})

/**
 * The bulk-group test needs to choose what the server answered, so the stub is
 * swappable per test instead of always resolving to an empty list.
 */
const updateContactsBatch = vi.fn((items: { href: string }[]) =>
  Promise.resolve(items.map((i) => ({ href: i.href })))
) as unknown as ReturnType<typeof vi.fn>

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
      updateContactsBatch,
      deleteAllContacts: vi.fn(() => Promise.resolve({ deleted: 0, failed: [] })),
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

// This mounts the whole view, which is the third most expensive test in the suite
// (554 ms inside a full run) and the third that timed out under contention (#263).
describe('ContactsView footer', { timeout: 30_000 }, () => {
  it('reports the version and credits nobody', async () => {
    // Issue #137: this used to read "© 2026 linux-nerds.org · Contacts vX",
    // crediting the site this fork started from on every screen of an
    // installation whose users have nothing to do with it. Attribution lives in
    // the repository; the footer is for the version, which is the first thing
    // anyone needs when reporting a problem and - with no help panel in this
    // app - the only place it is shown.
    const wrapper = await mountWithContacts('cards')
    const footer = wrapper.find('.contacts-footer')

    expect(footer.text()).toBe(`Contacts v${appVersion}`)
    expect(footer.findAll('a')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('linux-nerds')
    expect(wrapper.text()).not.toContain('©')
  })
})

describe('ContactsView cards', () => {
  // An `article role="button"` is allowed by ARIA in HTML, so the card keeps
  // the role and has to carry the keyboard contract that comes with it.
  it('is announced as a button and is in the tab order', async () => {
    const wrapper = await mountWithContacts('cards')
    const rows = wrapper.findAll('.contact-card')
    expect(rows.length).toBe(CONTACTS.length)
    for (const row of rows) {
      expect(row.attributes('role')).toBe('button')
      // Without tabindex the role is a lie: a screen reader announces a button
      // the keyboard can never reach.
      expect(row.attributes('tabindex')).toBe('0')
    }
  })

  it('opens the contact on click', async () => {
    const wrapper = await mountWithContacts('cards')
    await wrapper.findAll('.contact-card')[0].trigger('click')
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0][0]).toContain(encodeURIComponent('u-1'))
  })

  it('opens the contact on Enter', async () => {
    const wrapper = await mountWithContacts('cards')
    await wrapper.findAll('.contact-card')[1].trigger('keyup', { key: 'Enter' })
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0][0]).toContain(encodeURIComponent('u-2'))
  })

  it('opens the contact on Space', async () => {
    // Space is what a screen reader user presses on anything role="button";
    // left unhandled it scrolls the page instead.
    const wrapper = await mountWithContacts('cards')
    await wrapper.findAll('.contact-card')[0].trigger('keyup', { key: ' ' })
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('ignores a key that is not an activation key', async () => {
    const wrapper = await mountWithContacts('cards')
    await wrapper.findAll('.contact-card')[0].trigger('keyup', { key: 'a' })
    await wrapper.findAll('.contact-card')[0].trigger('keyup', { key: 'Tab' })
    expect(push).not.toHaveBeenCalled()
  })
})

describe('ContactsView table rows', () => {
  it('leaves the row as a row, because a tr may not take another role', async () => {
    // ARIA in HTML, tr: "role=row. If the ancestor table element has
    // role=table, grid, or treegrid, no role other than row". The table keeps
    // its implicit role here, so nothing else is permitted. A row announced as
    // a button also takes its name from its own contents - the organisation,
    // the email, the phone read out digit by digit - and makes <tbody> own no
    // rows at all, which costs the table its structure in the accessibility
    // tree.
    const wrapper = await mountWithContacts('list')
    expect(wrapper.find('table.contacts-table').attributes('role')).toBeUndefined()
    const rows = wrapper.findAll('.contact-row')
    expect(rows.length).toBe(CONTACTS.length)
    for (const row of rows) {
      expect(row.attributes('role')).toBeUndefined()
      // Nor is it a tab stop: a focusable row announced as nothing is the
      // other half of the same mistake.
      expect(row.attributes('tabindex')).toBeUndefined()
    }
  })

  it('puts a real button in the name cell, named after the contact alone', async () => {
    const wrapper = await mountWithContacts('list')
    const names = wrapper.findAll('.col-name button.contact-name')
    expect(names.length).toBe(CONTACTS.length)
    // A native button needs no role, no tabindex and no key handlers: the
    // platform activates it on Enter and on Space. Its accessible name comes
    // from its contents, which is why the contents are the name and nothing
    // else.
    expect(names[0].element.tagName).toBe('BUTTON')
    expect(names[0].attributes('role')).toBeUndefined()
    expect(names[0].attributes('tabindex')).toBeUndefined()
    expect(names[0].text()).toBe('Ada Lovelace')
  })

  it('opens the contact from the name button', async () => {
    const wrapper = await mountWithContacts('list')
    await wrapper.findAll('.col-name button.contact-name')[1].trigger('click')
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0][0]).toContain(encodeURIComponent('u-2'))
  })

  it('still opens the contact when the row itself is clicked', async () => {
    // The whole-row click stays as a mouse affordance. It carries no role, so
    // it promises nothing to a screen reader and costs the table nothing.
    const wrapper = await mountWithContacts('list')
    await wrapper.findAll('.contact-row')[0].trigger('click')
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0][0]).toContain(encodeURIComponent('u-1'))
  })

  it('opens the contact once when the name button is clicked, not twice', async () => {
    // The button sits inside the row that also handles click, so without
    // stopping propagation one press would route twice.
    const wrapper = await mountWithContacts('list')
    await wrapper.findAll('.col-name button.contact-name')[0].trigger('click')
    expect(push).toHaveBeenCalledTimes(1)
  })
})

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

describe('ContactsView from another page', () => {
  it('starts filtered when it is opened with a search, as the groups page does', async () => {
    route.value.query = { q: 'Familia' }
    try {
      const wrapper = await mountWithContacts('list')
      expect((wrapper.find('.oc-search-bar').element as HTMLInputElement).value).toBe('Familia')
    } finally {
      route.value.query = {}
    }
  })

  it('keeps the occasional actions in one menu instead of the toolbar', async () => {
    const wrapper = await mountWithContacts('list')
    const menu = wrapper.find('.toolbar-more-menu')
    for (const label of ['Export contacts', 'Import contacts', 'Manage address books']) {
      expect(menu.find(`[aria-label="${label}"]`).exists(), label).toBe(true)
    }
  })
})

describe('ContactsView bulk group', () => {
  it('drops the old ETag when the server gave no new one, rather than keeping it', async () => {
    // The stale validator no longer identifies the card the server now holds,
    // so keeping it - as `?? u.etag` did - makes the user's next edit of that
    // contact fail with 412 and be reported as a conflict with their own
    // previous action (#171). The composable answers with a usable ETag or with
    // nothing, and nothing has to stay nothing.
    const { useContactStore } = await import('../composables/useContactStore')
    const store = useContactStore()
    store.setContacts([
      {
        uid: 'u-1',
        displayName: 'Ada Lovelace',
        href: '/carddav/u-1/b1/a.vcf',
        etag: '"stale"',
        emails: [],
        phones: [],
        addresses: [],
        websites: []
      } as unknown as Contact
    ])
    updateContactsBatch.mockResolvedValueOnce([{ href: '/carddav/u-1/b1/a.vcf' }])

    const ContactsView = (await import('./ContactsView.vue')).default
    const wrapper = mountWithGettext(ContactsView)
    const input = wrapper.find('.bulk-group-input')
    expect(input.exists()).toBe(true)
    await input.setValue('Friends')
    const button = wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-label') === 'Set group for contacts without group')
    expect(button).toBeDefined()
    await button!.trigger('click')
    await flushPromises()

    const saved = store.contacts.value.find((c) => c.uid === 'u-1')!
    expect(saved.categories).toEqual(['Friends'])
    expect(saved.etag).toBeUndefined()
  })

  // -------------------------------------------------------------------------
  // Issue #197. This batch reported at most one outcome - `if (conflicts) …
  // else if (failed)` - and nothing at all when the batch itself was refused,
  // because the try had a finally and no catch. The move path accumulates one
  // notice per outcome; this one is the same kind of batch.
  // -------------------------------------------------------------------------

  /** A contact with no group, which is what this action looks for. */
  const groupless = (uid: string) =>
    ({
      uid,
      displayName: uid,
      href: `/carddav/u-1/b1/${uid}.vcf`,
      etag: '"stale"',
      emails: [],
      phones: [],
      addresses: [],
      websites: []
    }) as unknown as Contact

  async function pressSetGroup(wrapper: ReturnType<typeof mountWithGettext>) {
    await wrapper.find('.bulk-group-input').setValue('Friends')
    await wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-label') === 'Set group for contacts without group')!
      .trigger('click')
    await flushPromises()
  }

  it('reports the conflicts and the failures of one batch, not just the conflicts', async () => {
    const { useContactStore } = await import('../composables/useContactStore')
    const store = useContactStore()
    store.setContacts([groupless('ok'), groupless('conf'), groupless('bad')])
    updateContactsBatch.mockResolvedValueOnce([
      { href: '/carddav/u-1/b1/ok.vcf', etag: '"fresh"' },
      { href: '/carddav/u-1/b1/conf.vcf', conflict: true },
      { href: '/carddav/u-1/b1/bad.vcf', error: 'boom' }
    ])

    const ContactsView = (await import('./ContactsView.vue')).default
    const wrapper = mountWithGettext(ContactsView)
    await pressSetGroup(wrapper)

    // Two contacts came back without the group. Hearing about one of them is
    // worse than hearing about neither: it reads as the whole story.
    expect(wrapper.text()).toContain('changed on the server')
    expect(wrapper.text()).toContain('could not be updated')
  })

  it('says so when the whole batch is refused', async () => {
    // A revoked token or no network rejects before any result exists. This
    // used to stop the spinner, re-enable the button and say nothing, leaving
    // an unhandled rejection in the console as the only trace.
    const { useContactStore } = await import('../composables/useContactStore')
    const store = useContactStore()
    store.setContacts([groupless('u-1')])
    updateContactsBatch.mockRejectedValueOnce(new Error('no token'))

    const ContactsView = (await import('./ContactsView.vue')).default
    const wrapper = mountWithGettext(ContactsView)
    await pressSetGroup(wrapper)

    expect(wrapper.findAll('.group-error').length).toBeGreaterThan(0)
    expect(store.contacts.value[0].categories).toBeUndefined()
  })

  it('says nothing when every contact took the group', async () => {
    // The control: a clean run must stay quiet, or the notices mean nothing.
    const { useContactStore } = await import('../composables/useContactStore')
    const store = useContactStore()
    store.setContacts([groupless('a'), groupless('b')])
    updateContactsBatch.mockResolvedValueOnce([
      { href: '/carddav/u-1/b1/a.vcf', etag: '"1"' },
      { href: '/carddav/u-1/b1/b.vcf', etag: '"2"' }
    ])

    const ContactsView = (await import('./ContactsView.vue')).default
    const wrapper = mountWithGettext(ContactsView)
    await pressSetGroup(wrapper)

    expect(wrapper.findAll('.group-error')).toHaveLength(0)
  })

  it('does not show a group the server refused to write', async () => {
    // The card the server rejected must not come back wearing the group: the
    // list would then disagree with the server about a card the user is about
    // to edit again, and the next save would be built on it.
    const { useContactStore } = await import('../composables/useContactStore')
    const store = useContactStore()
    store.setContacts([groupless('ok'), groupless('conf')])
    updateContactsBatch.mockResolvedValueOnce([
      { href: '/carddav/u-1/b1/ok.vcf', etag: '"fresh"' },
      { href: '/carddav/u-1/b1/conf.vcf', conflict: true }
    ])

    const ContactsView = (await import('./ContactsView.vue')).default
    const wrapper = mountWithGettext(ContactsView)
    await pressSetGroup(wrapper)

    expect(store.contacts.value.find((c) => c.uid === 'ok')!.categories).toEqual(['Friends'])
    expect(store.contacts.value.find((c) => c.uid === 'conf')!.categories).toBeUndefined()
  })

  it('clears the notices of the previous run before the next one', async () => {
    // Otherwise a run that worked still shows the last one's complaint, which
    // is the same lie as reporting a failure that did not happen.
    const { useContactStore } = await import('../composables/useContactStore')
    const store = useContactStore()
    store.setContacts([groupless('a')])
    updateContactsBatch
      .mockResolvedValueOnce([{ href: '/carddav/u-1/b1/a.vcf', error: 'boom' }])
      .mockResolvedValueOnce([{ href: '/carddav/u-1/b1/a.vcf', etag: '"fresh"' }])

    const ContactsView = (await import('./ContactsView.vue')).default
    const wrapper = mountWithGettext(ContactsView)
    await pressSetGroup(wrapper)
    expect(wrapper.text()).toContain('could not be updated')

    await pressSetGroup(wrapper)
    expect(wrapper.findAll('.group-error')).toHaveLength(0)
  })

  it('keeps the fresh ETag the server did give', async () => {
    const { useContactStore } = await import('../composables/useContactStore')
    const store = useContactStore()
    store.setContacts([
      {
        uid: 'u-1',
        displayName: 'Ada Lovelace',
        href: '/carddav/u-1/b1/a.vcf',
        etag: '"stale"',
        emails: [],
        phones: [],
        addresses: [],
        websites: []
      } as unknown as Contact
    ])
    updateContactsBatch.mockResolvedValueOnce([{ href: '/carddav/u-1/b1/a.vcf', etag: '"fresh"' }])

    const ContactsView = (await import('./ContactsView.vue')).default
    const wrapper = mountWithGettext(ContactsView)
    await wrapper.find('.bulk-group-input').setValue('Friends')
    await wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-label') === 'Set group for contacts without group')!
      .trigger('click')
    await flushPromises()

    expect(store.contacts.value.find((c) => c.uid === 'u-1')!.etag).toBe('"fresh"')
  })
})
