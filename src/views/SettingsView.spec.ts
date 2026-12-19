import { describe, it, expect, vi } from 'vitest'
import { mountWithGettext, textsOf } from '../test-utils/mount'

/**
 * The screen that decides whether reminders are delivered at all.
 *
 * Mounted against the real composable and a fake `fetch` rather than against a
 * stubbed composable: what matters here is the wiring between the field, the
 * button and the request, which is exactly what a stub replaces. The only thing
 * mocked is the host's auth store, since the real package pulls in the whole
 * web runtime.
 */
vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'tok' }),
  useUserStore: () => ({ user: { id: 'uuid', onPremisesSamAccountName: 'ada@example.org' } })
}))

// The phone pairing section is replaced by a marker component, and not left
// running: it lists the account's app tokens on mount, and a child's requests
// are made *before* the parent's, so the fake fetch would answer that listing
// with the settings reply this file queued and then hand the settings request
// whatever came next. It has its own spec; what matters here is that the
// screen mounts it.
vi.mock('../components/MobileLink.vue', () => ({
  default: { name: 'MobileLink', render: (): null => null }
}))

const SettingsView = (await import('./SettingsView.vue')).default

interface Reply {
  status: number
  body?: unknown
  text?: string
}

function route(replies: Reply[]) {
  const calls: string[] = []
  const bodies: string[] = []
  const impl = ((url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? 'GET'} ${new URL(url).pathname.split('/').pop()}`)
    if (init.body) bodies.push(init.body as string)
    const reply = replies.shift() ?? { status: 200, body: {} }
    const payload = reply.text ?? (reply.body === undefined ? '' : JSON.stringify(reply.body))
    return Promise.resolve({
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      json: () => Promise.resolve(JSON.parse(payload)),
      text: () => Promise.resolve(payload)
    } as Response)
  }) as unknown as typeof fetch
  return { impl, calls, bodies }
}

/** Mount and let the load on mount settle. */
async function open(replies: Reply[], language?: 'en' | 'es') {
  const { impl, calls, bodies } = route(replies)
  vi.stubGlobal('fetch', impl)
  const wrapper = mountWithGettext(SettingsView, undefined, { language })
  await flush(wrapper)
  return { wrapper, calls, bodies }
}

async function flush(wrapper: { vm: { $nextTick: () => Promise<void> } }) {
  await Promise.resolve()
  await Promise.resolve()
  await wrapper.vm.$nextTick()
}

const field = (wrapper: ReturnType<typeof mountWithGettext>) => wrapper.find('input[type="text"]')

const buttonNamed = (wrapper: ReturnType<typeof mountWithGettext>, label: string) =>
  wrapper.findAll('button').find((b) => b.text().trim() === label)!

// Deliberately *not* stubbing `window` the way the composable tests do. The
// composable only reads `window.location.origin`, so a bare
// `{ location: { origin } }` is enough there - but replacing the global here
// takes jsdom's event constructors with it, and `setValue` and `trigger` build
// real DOM events, so every interaction died with "is not a constructor".
// jsdom's own origin is fine: the fake fetch parses whatever URL it is handed.

describe('SettingsView', () => {
  it('shows the stored topic in the field', async () => {
    const { wrapper, calls } = await open([{ status: 200, body: { ntfy_topic: 'prm-abc' } }])

    expect(calls).toEqual(['GET settings'])
    expect((field(wrapper).element as HTMLInputElement).value).toBe('prm-abc')
  })

  it('says the module is absent instead of offering a form that does nothing', async () => {
    const { wrapper } = await open([{ status: 404 }])

    expect(field(wrapper).exists()).toBe(false)
    expect(wrapper.text()).toContain('does not run')
  })

  it('saves what was typed', async () => {
    const { wrapper, bodies } = await open([
      { status: 200, body: { ntfy_topic: '' } },
      { status: 200, body: { ntfy_topic: 'prm-xyz' } }
    ])

    await field(wrapper).setValue('prm-xyz')
    await buttonNamed(wrapper, 'Save').trigger('click')
    await flush(wrapper)

    expect(bodies[0]).toBe(JSON.stringify({ ntfy_topic: 'prm-xyz', language: 'en' }))
    expect(wrapper.text()).toContain('Saved')
  })

  it('tells the user what to do next, because saving a topic delivers nothing on its own', async () => {
    const { wrapper } = await open([
      { status: 200, body: { ntfy_topic: '' } },
      { status: 200, body: { ntfy_topic: 'prm-xyz' } }
    ])

    await field(wrapper).setValue('prm-xyz')
    await buttonNamed(wrapper, 'Save').trigger('click')
    await flush(wrapper)

    // The notification goes nowhere until the topic is subscribed to on a
    // phone, so "Saved" on its own is a half-finished instruction.
    expect(wrapper.text()).toContain('Subscribe to this topic')
  })

  it('says delivery stopped when the topic is cleared, not just "saved"', async () => {
    const { wrapper, bodies } = await open([
      { status: 200, body: { ntfy_topic: 'prm-abc' } },
      { status: 200, body: { ntfy_topic: '' } }
    ])

    await field(wrapper).setValue('')
    await buttonNamed(wrapper, 'Save').trigger('click')
    await flush(wrapper)

    expect(bodies[0]).toBe(JSON.stringify({ ntfy_topic: '', language: 'en' }))
    // Turning something off deserves a confirmation of what is now off.
    expect(wrapper.text()).toContain('no longer delivered')
  })

  it('refuses an invalid topic in place, without a request', async () => {
    const { wrapper, calls } = await open([{ status: 200, body: { ntfy_topic: '' } }])

    await field(wrapper).setValue('not a topic')
    await buttonNamed(wrapper, 'Save').trigger('click')
    await flush(wrapper)

    expect(calls).toEqual(['GET settings'])
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    // Announced to a screen reader as a problem with this field, not as loose
    // text somewhere on the page.
    expect(field(wrapper).attributes('aria-invalid')).toBe('true')
  })

  it('marks the field invalid only for a topic this app refused', async () => {
    // #95: both cases used to be `error.value` holding a string, and the view
    // told them apart by comparing against the literal 'invalid-topic'. A 403
    // pointing aria-invalid at the field blames the user for the server.
    const { wrapper } = await open([
      { status: 200, body: { ntfy_topic: '' } },
      { status: 403, text: 'forbidden' }
    ])

    await field(wrapper).setValue('prm-abc')
    await buttonNamed(wrapper, 'Save').trigger('click')
    await flush(wrapper)

    expect(wrapper.find('[role="alert"]').text()).toContain('do not have permission')
    expect(field(wrapper).attributes('aria-invalid')).toBeUndefined()
  })

  it('says a sentence rather than a status when the rejection has no body', async () => {
    const { wrapper } = await open([
      { status: 200, body: { ntfy_topic: '' } },
      { status: 400, text: '' }
    ])

    await field(wrapper).setValue('prm-abc')
    await buttonNamed(wrapper, 'Save').trigger('click')
    await flush(wrapper)

    // It used to read the literal `HTTP 400`, synthesised by the client and
    // shown as though the server had written it.
    const alert = wrapper.find('[role="alert"]').text()
    expect(alert).toBe('The server rejected the change.')
    expect(alert).not.toContain('HTTP')
  })

  it('keeps what the user wrote when the server rejects it', async () => {
    const { wrapper } = await open([
      { status: 200, body: { ntfy_topic: 'prm-old' } },
      { status: 400, text: 'invalid topic' }
    ])

    await field(wrapper).setValue('prm-new')
    await buttonNamed(wrapper, 'Save').trigger('click')
    await flush(wrapper)

    // Reverting the field would throw away the attempt and leave the user
    // guessing what was wrong with it.
    expect((field(wrapper).element as HTMLInputElement).value).toBe('prm-new')
    expect(wrapper.text()).toContain('invalid topic')
  })

  it('generates a topic without saving it', async () => {
    const { wrapper, calls } = await open([{ status: 200, body: { ntfy_topic: '' } }])

    await buttonNamed(wrapper, 'Generate').trigger('click')
    await flush(wrapper)

    const value = (field(wrapper).element as HTMLInputElement).value
    expect(value).toMatch(/^prm-[a-z0-9]{16}$/)
    // Saving it here would start delivering to a topic nobody has subscribed
    // to yet, and the user would conclude that reminders do not work.
    expect(calls).toEqual(['GET settings'])
  })

  it('does not offer to save when nothing was changed', async () => {
    const { wrapper } = await open([{ status: 200, body: { ntfy_topic: 'prm-abc' } }])

    expect(buttonNamed(wrapper, 'Save').attributes('disabled')).toBeDefined()
    await field(wrapper).setValue('prm-other')
    expect(buttonNamed(wrapper, 'Save').attributes('disabled')).toBeUndefined()
  })

  it('warns that the topic is a credential, in the form and not in a tooltip', async () => {
    const { wrapper } = await open([{ status: 200, body: { ntfy_topic: '' } }])

    // Someone who picks "birthdays" gets other people's test messages and
    // publishes their own reminders to strangers, so this has to be read
    // before the field is filled in, not hovered afterwards.
    expect(wrapper.text()).toContain('A topic is a password')
  })

  it('warns that the notification carries only the label', async () => {
    const { wrapper } = await open([{ status: 200, body: { ntfy_topic: '' } }])

    // prm stores a vCard UID and holds no credential to read the card, so
    // there is no name to put in the payload.
    expect(wrapper.text()).toContain('does not include the contact')
  })

  it('has Spanish wording for the screen that turns delivery on', async () => {
    const { impl } = route([{ status: 200, body: { ntfy_topic: '' } }])
    vi.stubGlobal('fetch', impl)
    const wrapper = mountWithGettext(SettingsView, undefined, { language: 'es' })
    await flush(wrapper)

    expect(wrapper.text()).toContain('Tema de ntfy')
    expect(wrapper.text()).toContain('Un tema es una contraseña')
  })
})

// gnacho/ocapps#138: the sentence under the reminder label is written by the
// server, so which language it uses is a fact about the server. Shown here
// because it is otherwise invisible until a notification lands on a phone.
describe('the language reminders arrive in', () => {
  const notice = (wrapper: ReturnType<typeof mountWithGettext>) =>
    textsOf(wrapper, '.st-hint').find((t) => t.includes('delivered in') || t.includes('llegan en'))

  it('says Spanish when the server stored Spanish', async () => {
    // Mounted in Spanish: the app and the server agreeing is the normal case,
    // because the language is written from the app on every save.
    const { wrapper } = await open(
      [{ status: 200, body: { ntfy_topic: 'prm-abc', language: 'es' } }],
      'es'
    )

    expect(notice(wrapper)).toBe(
      'Los recordatorios llegan en español, el idioma de esta aplicación.'
    )
  })

  it('says English for a user who never chose, which is what the server will send', async () => {
    // "auto" is not shown as a third language: to the reader it means English,
    // because that is what the server resolves it to off-request.
    const { wrapper } = await open([
      { status: 200, body: { ntfy_topic: 'prm-abc', language: 'auto' } }
    ])

    expect(notice(wrapper)).toBe('Reminders are delivered in English, the language of this app.')
  })

  it('says nothing at all while delivery is off', async () => {
    // With no topic nothing is delivered, so announcing a language would be
    // describing a notification that is never sent.
    const { wrapper } = await open([{ status: 200, body: { ntfy_topic: '', language: 'es' } }])

    expect(notice(wrapper)).toBeUndefined()
  })

  // Pairing a phone is about this account's credentials and not about the
  // relationship module, so it is offered even where the module is absent -
  // which is the condition that hides everything else on this screen.
  it('offers to pair a phone even where the relationship module is not installed', async () => {
    const { wrapper } = await open([{ status: 404 }])

    expect(wrapper.findComponent({ name: 'MobileLink' }).exists()).toBe(true)
  })
})

// The app's language and the stored one can disagree: the language travels
// with each save, so switching the app to English and never reopening this
// screen leaves Spanish reminders arriving. That is the one case where a
// notice saying "the language of this app" would be a lie.
describe('when the app and the server disagree about the language', () => {
  const notice = (wrapper: ReturnType<typeof mountWithGettext>) =>
    textsOf(wrapper, '.st-hint').find((t) => t.includes('delivered in') || t.includes('llegan en'))

  it('names the mismatch instead of claiming the language of the app', async () => {
    // App in English, server still wording Spanish from an earlier save.
    const { wrapper } = await open(
      [{ status: 200, body: { ntfy_topic: 'prm-abc', language: 'es' } }],
      'en'
    )

    expect(notice(wrapper)).toBe(
      'Reminders are delivered in Spanish. Save to switch them to English.'
    )
  })

  it('treats auto and en as the same sentence, because the server does', async () => {
    // "auto" is not a mismatch for an English app: off-request it resolves to
    // English, so telling the user to save would be asking for a no-op.
    const { wrapper } = await open(
      [{ status: 200, body: { ntfy_topic: 'prm-abc', language: 'auto' } }],
      'en'
    )

    expect(notice(wrapper)).toBe('Reminders are delivered in English, the language of this app.')
  })

  it('asks a Spanish reader to save when the server is still on English', async () => {
    const { wrapper } = await open(
      [{ status: 200, body: { ntfy_topic: 'prm-abc', language: 'auto' } }],
      'es'
    )

    expect(notice(wrapper)).toBe(
      'Los recordatorios llegan en inglés. Guarda para que pasen a llegar en español.'
    )
  })
})
