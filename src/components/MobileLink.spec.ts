// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://cloud.example/index.php/apps/contacts" }
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mountWithGettext, confirmation, textsOf } from '../test-utils/mount'
import type { VueWrapper } from '@vue/test-utils'

/**
 * The screen that hands a phone an account-wide password.
 *
 * Mounted against the real composable and the real QR encoder, with only the
 * host stores and the address book discovery replaced: what is worth asserting
 * is that the credential reaches the screen in a form a phone can read, and
 * that every way of getting rid of it does what its label says.
 *
 * The document URL is https on purpose. The app refuses to build a code for an
 * insecure origin, and jsdom's default is http://localhost, so every other test
 * in the file would assert the warning instead of the screen.
 */

vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'bearer-token' }),
  useUserStore: () => ({ user: { id: 'uuid-of-ada', onPremisesSamAccountName: 'ada@example.org' } })
}))

const books = vi.fn(() =>
  Promise.resolve([
    { href: 'https://cloud.example/carddav/uuid-of-ada/contacts/', displayName: 'Contacts' }
  ])
)

vi.mock('../composables/useCardDAV', () => ({
  useCardDAV: () => ({ listAddressBooks: books })
}))

const MobileLink = (await import('./MobileLink.vue')).default

const MINTED = {
  token: 'six word app token goes here',
  label: 'ocrm-mobile',
  created_date: '2026-12-20T00:05:01+01:00',
  expiration_date: '2027-12-20T00:05:01+01:00'
}

const LISTED = [
  {
    token: 'id-of-the-new-one',
    label: 'ocrm-mobile',
    created_date: MINTED.created_date,
    expiration_date: MINTED.expiration_date
  }
]

interface Reply {
  status: number
  body?: unknown
}

function route(replies: Reply[]) {
  const calls: string[] = []
  const impl = ((url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? 'GET'} ${url}`)
    const reply = replies.shift() ?? { status: 200, body: [] }
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      statusText: '',
      json: () => Promise.resolve(reply.body)
    } as Response)
  }) as unknown as typeof fetch
  vi.stubGlobal('fetch', impl)
  return calls
}

async function flush(wrapper: VueWrapper) {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
  await wrapper.vm.$nextTick()
}

/** Mount and let the listing on mount settle. */
async function open(replies: Reply[], language?: 'en' | 'es') {
  const calls = route(replies)
  const wrapper = mountWithGettext(MobileLink, undefined, { language })
  await flush(wrapper)
  return { wrapper, calls }
}

const buttonNamed = (wrapper: VueWrapper, label: string) =>
  wrapper.findAll('button').find((b) => b.text().includes(label))

async function click(wrapper: VueWrapper, label: string) {
  const button = buttonNamed(wrapper, label)
  if (!button) throw new Error(`no button named ${label} in: ${textsOf(wrapper, 'button')}`)
  await button.trigger('click')
  await flush(wrapper)
}

beforeEach(() => {
  books.mockClear()
})

describe('handing a phone a connection', () => {
  it('shows nothing to scan until the code is asked for', async () => {
    const { wrapper } = await open([{ status: 200, body: [] }])

    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(buttonNamed(wrapper, 'Create a connection code')).toBeTruthy()
  })

  it('renders the code as a QR and as text the phone can read', async () => {
    const { wrapper } = await open([
      { status: 200, body: [] },
      { status: 200, body: MINTED },
      { status: 200, body: LISTED }
    ])

    await click(wrapper, 'Create a connection code')

    const code = wrapper.find('textarea').element.value
    expect(code.startsWith('ocrm1:')).toBe(true)
    // A real symbol, not a placeholder: the fallback paragraph is what shows
    // when the content does not fit, and it must not be what the user gets.
    expect(wrapper.find('img.ml-qr').attributes('src')).toMatch(/^data:image\/gif;base64,/)
    expect(wrapper.text()).not.toContain('too long for a QR')
  })

  // The sentence beside the QR is the only place the user is told what they are
  // about to hand over and for how long.
  it('says what the code covers and when it expires', async () => {
    const { wrapper } = await open([
      { status: 200, body: [] },
      { status: 200, body: MINTED },
      { status: 200, body: LISTED }
    ])

    await click(wrapper, 'Create a connection code')

    expect(wrapper.text()).toContain('It carries 1 address book.')
    expect(wrapper.text()).toContain('The connection expires on')
  })

  // Several books make a longer payload, and a QR that does not fit is a
  // screen with a paragraph where the user expects something to scan.
  it('still fits in a QR with several address books', async () => {
    books.mockResolvedValueOnce(
      Array.from({ length: 6 }, (_, i) => ({
        href: `https://cloud.example/carddav/uuid-of-ada/book-number-${i}/`,
        displayName: `Book ${i}`
      }))
    )
    const { wrapper } = await open([
      { status: 200, body: [] },
      { status: 200, body: MINTED },
      { status: 200, body: LISTED }
    ])

    await click(wrapper, 'Create a connection code')

    expect(wrapper.find('img.ml-qr').exists()).toBe(true)
    expect(wrapper.text()).toContain('It carries 6 address books.')
  })

  it('copies the code to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const { wrapper } = await open([
      { status: 200, body: [] },
      { status: 200, body: MINTED },
      { status: 200, body: LISTED }
    ])
    await click(wrapper, 'Create a connection code')

    await click(wrapper, 'Copy the code')

    expect(writeText).toHaveBeenCalledWith(wrapper.find('textarea').element.value)
    expect(wrapper.text()).toContain('Copied')
  })

  // The clipboard is refused on some origins and by permission, and this is the
  // one value nobody can retype from memory.
  it('selects the text when the clipboard is refused', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn(() => Promise.reject(new Error('denied'))) }
    })
    const { wrapper } = await open([
      { status: 200, body: [] },
      { status: 200, body: MINTED },
      { status: 200, body: LISTED }
    ])
    await click(wrapper, 'Create a connection code')
    const select = vi.spyOn(wrapper.find('textarea').element, 'select')

    await click(wrapper, 'Copy the code')

    expect(select).toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('Copied')
  })

  it('tells the user when the server refused to mint a token', async () => {
    const { wrapper } = await open([
      { status: 200, body: [] },
      { status: 403, body: {} }
    ])

    await click(wrapper, 'Create a connection code')

    expect(wrapper.find('.ml-error').text()).toContain('you do not have permission')
    expect(wrapper.find('textarea').exists()).toBe(false)
  })
})

describe('the phones already connected', () => {
  it('lists them with the day they were connected', async () => {
    const { wrapper } = await open([{ status: 200, body: LISTED }])

    expect(wrapper.findAll('.ml-item')).toHaveLength(1)
    expect(wrapper.find('.ml-item-text').text()).toContain('Connected on')
  })

  it('says so when no phone is connected', async () => {
    const { wrapper } = await open([{ status: 200, body: [] }])

    expect(wrapper.text()).toContain('No phone is connected to this account.')
  })

  // Revoking cuts a device off; it is asked before it happens, like every other
  // destructive action of this app.
  it('asks before revoking, and does nothing when the question is declined', async () => {
    const { wrapper, calls } = await open([{ status: 200, body: LISTED }])

    await click(wrapper, 'Revoke')
    const asked = confirmation(wrapper)
    expect(asked.question).toBe('Disconnect this phone?')
    await asked.decline()
    await flush(wrapper)

    expect(calls.some((c) => c.startsWith('DELETE'))).toBe(false)
    expect(wrapper.findAll('.ml-item')).toHaveLength(1)
  })

  it('revokes the pairing once the question is accepted', async () => {
    const { wrapper, calls } = await open([
      { status: 200, body: LISTED },
      { status: 200, body: {} }
    ])

    await click(wrapper, 'Revoke')
    await confirmation(wrapper).accept()
    await flush(wrapper)

    expect(calls.some((c) => c.includes('DELETE') && c.includes('token=id-of-the-new-one'))).toBe(
      true
    )
    expect(wrapper.findAll('.ml-item')).toHaveLength(0)
  })
})

describe('an app served over plain http', () => {
  // The phone refuses such a code outright, so a button that builds one is a
  // button whose only outcome is an error on another device.
  it('warns instead of offering a code', async () => {
    const origin = window.location.origin
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { origin: 'http://localhost:9200' }
    })
    try {
      const { wrapper } = await open([{ status: 200, body: [] }])

      expect(wrapper.find('.ml-warn').exists()).toBe(true)
      expect(buttonNamed(wrapper, 'Create a connection code')).toBeUndefined()
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: { origin } })
    }
  })
})

describe('in Spanish', () => {
  it('words the whole section', async () => {
    const { wrapper } = await open([{ status: 200, body: [] }], 'es')

    expect(wrapper.text()).toContain('Aplicación del móvil')
    expect(buttonNamed(wrapper, 'Crear un código de conexión')).toBeTruthy()
    expect(wrapper.text()).toContain('Ningún móvil está conectado a esta cuenta.')
  })
})
