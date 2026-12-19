import { describe, it, expect, vi, beforeEach } from 'vitest'

// Same reason as useJournal's test: the composable only needs the access token,
// and the real package drags the whole web runtime in.
vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'tok' })
}))

const { usePRMSettings } = await import('./usePRMSettings')
const { InvalidTopicError } = await import('../utils/prm-error')
const { PRMRequestError } = await import('../utils/prm-client')

interface Reply {
  status: number
  body?: unknown
  text?: string
}

/** Records every request and answers in order. */
function route(replies: Reply[]) {
  const calls: string[] = []
  const bodies: string[] = []
  const impl = ((url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname.replace('/index.php/apps/prm/api/v1/', '')
    calls.push(`${init.method ?? 'GET'} ${path}${new URL(url).search}`)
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

beforeEach(() => {
  vi.stubGlobal('window', { location: { origin: 'https://cloud.example.com' } })
})

describe('usePRMSettings', () => {
  it('starts out not knowing whether the module is there', () => {
    const settings = usePRMSettings()
    // Not false: the form must not render "this instance has no prm" before
    // anything has been asked, and must not render the form either.
    expect(settings.available.value).toBeNull()
    expect(settings.topic.value).toBe('')
  })

  it('reads the topic without a book scope', async () => {
    const { impl, calls } = route([{ status: 200, body: { ntfy_topic: 'prm-abc' } }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()
    await settings.load()

    expect(settings.topic.value).toBe('prm-abc')
    expect(settings.available.value).toBe(true)
    // The setting belongs to the person, not to one of their address books.
    expect(calls).toEqual(['GET settings'])
  })

  it('treats an unset topic as empty rather than as a failure', async () => {
    const { impl } = route([{ status: 200, body: { ntfy_topic: '' } }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()
    await settings.load()

    expect(settings.topic.value).toBe('')
    expect(settings.error.value).toBeNull()
    // Reachable and empty is the normal state of a fresh install, so the form
    // has to be offered rather than hidden.
    expect(settings.available.value).toBe(true)
  })

  it('hides itself when the module is not installed, without an error', async () => {
    const { impl } = route([{ status: 404 }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()
    await settings.load()

    expect(settings.available.value).toBe(false)
    // "Not installed" is not something the user can act on, so it is a state
    // and not an error message.
    expect(settings.error.value).toBeNull()
  })

  it('saves the topic and reports that it was stored', async () => {
    const { impl, calls, bodies } = route([{ status: 200, body: { ntfy_topic: 'prm-abc' } }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()

    expect(await settings.save('prm-abc')).toBe(true)
    expect(calls).toEqual(['PUT settings'])
    expect(bodies[0]).toBe(JSON.stringify({ ntfy_topic: 'prm-abc' }))
    // Saving a value equal to the stored one looks like nothing happened
    // without this.
    expect(settings.saved.value).toBe(true)
  })

  it('keeps the value the server echoed, not the one that was typed', async () => {
    // The echo deliberately differs from the input, which the first version of
    // this test did not do: with both equal, a mutant that stored the typed
    // value survived, and the assertion proved only that saving does not blank
    // the field.
    const { impl } = route([{ status: 200, body: { ntfy_topic: 'prm-normalised' } }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()
    await settings.save('prm-typed')

    // Leaves the screen agreeing with what is stored if the backend ever
    // normalises the value, rather than showing a topic nothing delivers to.
    expect(settings.topic.value).toBe('prm-normalised')
  })

  it('sends an empty topic as an empty topic, which is how delivery is stopped', async () => {
    const { impl, bodies } = route([{ status: 200, body: { ntfy_topic: '' } }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()

    expect(await settings.save('')).toBe(true)
    // Not an omitted field: that would leave the stored topic untouched and
    // make clearing the box look like it worked while it kept delivering.
    expect(bodies[0]).toBe(JSON.stringify({ ntfy_topic: '' }))
    expect(settings.topic.value).toBe('')
  })

  it('trims the value, because a trailing space is invisible and fatal', async () => {
    const { impl, bodies } = route([{ status: 200, body: { ntfy_topic: 'prm-abc' } }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()
    await settings.save('  prm-abc  ')

    expect(bodies[0]).toBe(JSON.stringify({ ntfy_topic: 'prm-abc' }))
  })

  it('rejects an invalid topic without asking the server', async () => {
    const { impl, calls } = route([{ status: 200, body: { ntfy_topic: 'x' } }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()

    expect(await settings.save('not a topic')).toBe(false)
    // A typo the user can fix in place reads as the app being broken when it
    // comes back as a 400 a moment later.
    expect(calls).toEqual([])
    expect(settings.error.value).toBeInstanceOf(InvalidTopicError)
    expect(settings.saved.value).toBe(false)
  })

  it('reports a server rejection as the error it is', async () => {
    const { impl } = route([{ status: 400, text: 'invalid topic' }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()

    // Valid here, rejected there: the local check narrows the gap, it does not
    // replace the server's.
    expect(await settings.save('prm-abc')).toBe(false)
    expect(settings.error.value).toBeInstanceOf(PRMRequestError)
    expect((settings.error.value as InstanceType<typeof PRMRequestError>).detail).toBe(
      'invalid topic'
    )
    expect(settings.saved.value).toBe(false)
  })

  it('leaves the stored topic alone when a save fails', async () => {
    const { impl } = route([
      { status: 200, body: { ntfy_topic: 'prm-old' } },
      { status: 400, text: 'nope' }
    ])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()
    await settings.load()
    await settings.save('prm-new')

    // Otherwise a failed save shows the new value as though it had been
    // accepted, and the user stops waiting for notifications that will go to
    // the old topic.
    expect(settings.topic.value).toBe('prm-old')
  })

  it('clears the saved notice and the inline error when the field is edited', async () => {
    const { impl } = route([{ status: 200, body: { ntfy_topic: 'prm-abc' } }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()
    await settings.save('prm-abc')
    expect(settings.saved.value).toBe(true)

    settings.touch()
    expect(settings.saved.value).toBe(false)

    await settings.save('bad topic')
    expect(settings.error.value).toBeInstanceOf(InvalidTopicError)
    settings.touch()
    // Only the local complaint is cleared by typing; a server error stays until
    // something is actually tried again.
    expect(settings.error.value).toBeNull()
  })

  it('keeps a server error on screen while the field is edited', async () => {
    const { impl } = route([{ status: 500, text: 'boom' }])
    vi.stubGlobal('fetch', impl)
    const settings = usePRMSettings()
    await settings.save('prm-abc')
    const message = settings.error.value

    settings.touch()
    // The user did not fix a 500 by typing, and hiding it would leave the form
    // looking like the save is pending.
    expect(settings.error.value).toBe(message)
  })
})
