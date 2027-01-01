// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { mountWithGettext } from '../test-utils/mount'
import type { PRMPet } from '../types/prm'
import { PRMUnavailableError } from '../utils/prm-client'

/**
 * The page had no test, which is how a 503 on "Add pet" got to take the whole
 * page away - `CRMPage` swaps its body for "The relationship features are off."
 * as soon as the shared flag goes false, and the create form, with the name the
 * user had just typed, went with it (#227).
 *
 * Mounted for real: the thing to prove is that the typed text is still on the
 * screen after a failed save, which is a question about what is rendered, not
 * about which helper was called.
 */

const available = ref<boolean | null>(true)
const userEnabled = ref(true)

vi.mock('@opencloud-eu/web-pkg', () => ({
  useRouter: () => ({ push: vi.fn() })
}))

vi.mock('../composables/useCRM', () => ({
  useCRM: () => ({ available, userEnabled })
}))

/**
 * `call` is the read path and answers whether the module is there; `write` must
 * not. Both are stubs here so a test can fail one of them on its own.
 */
const call = vi.fn()
const write = vi.fn()

vi.mock('../composables/useCRMBook', () => ({
  useCRMBook: () => ({
    book: ref('/carddav/u-1/contacts/'),
    books: ref([{ href: '/carddav/u-1/contacts/', displayName: 'Contacts' }]),
    peopleList: ref([{ uid: 'ana-1', displayName: 'Ana' }]),
    people: ref(new Map([['ana-1', 'Ana']])),
    nameOf: (uid: string) => uid,
    ready: () => Promise.resolve(),
    call,
    write
  })
}))

const { default: PetsView } = await import('./PetsView.vue')

/** The reads the page makes on mount: no contact has any state yet. */
function emptyBook() {
  call.mockReset()
  call.mockImplementation(() => Promise.resolve([[], []]))
}

async function mountPage() {
  const wrapper = mountWithGettext(PetsView)
  await flushPromises()
  return wrapper
}

const nameInput = (w: Awaited<ReturnType<typeof mountPage>>) =>
  w.findAll('input[type="text"]').find((i) => i.attributes('aria-label') === 'Name')!

async function fillAndSubmit(w: Awaited<ReturnType<typeof mountPage>>) {
  await w.find('select').setValue('ana-1')
  await nameInput(w).setValue('Nala')
  await w.find('form.pets-form').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  available.value = true
  userEnabled.value = true
  emptyBook()
  write.mockReset()
})

describe('PetsView - a save that does not go through (issue #227)', () => {
  it('keeps the page and the typed name when the module answers 503', async () => {
    const wrapper = await mountPage()
    write.mockRejectedValueOnce(new PRMUnavailableError('HTTP 503'))

    await fillAndSubmit(wrapper)

    // The form is still there, with what was typed in it.
    expect(wrapper.find('form.pets-form').exists()).toBe(true)
    expect((nameInput(wrapper).element as HTMLInputElement).value).toBe('Nala')
    expect(wrapper.text()).not.toContain('The relationship features are off.')
  })

  it('keeps them when the request never left the browser', async () => {
    const wrapper = await mountPage()
    write.mockRejectedValueOnce(new PRMUnavailableError('Failed to fetch', 'network'))

    await fillAndSubmit(wrapper)

    expect((nameInput(wrapper).element as HTMLInputElement).value).toBe('Nala')
    expect(wrapper.text()).not.toContain('The relationship features are off.')
  })

  it('writes through the path that does not answer for the module', async () => {
    // Going back to `call` here is what caused this: it flips the shared flag
    // on any PRMUnavailableError, and the page is rendered on that flag.
    const wrapper = await mountPage()
    write.mockResolvedValueOnce({ id: 1 })

    await fillAndSubmit(wrapper)

    expect(write).toHaveBeenCalledTimes(1)
  })

  it('clears the name once the pet is on the server', async () => {
    const wrapper = await mountPage()
    write.mockResolvedValueOnce({ id: 1 })

    await fillAndSubmit(wrapper)

    expect((nameInput(wrapper).element as HTMLInputElement).value).toBe('')
  })

  it('still says the features are off when the module really is', async () => {
    // The message has an owner, and it is the reads: this is what it looks like
    // when they have answered.
    available.value = false
    const wrapper = await mountPage()

    expect(wrapper.text()).toContain('The relationship features are off.')
    expect(wrapper.find('form.pets-form').exists()).toBe(false)
  })
})

describe('PetsView - age', () => {
  it('does not count a birthday still to come this year', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 10) })
    const pet: Partial<PRMPet> = {
      id: 1,
      name: 'Laika',
      species: 'dog',
      born: { year: 2020, month: 12, day: 1 },
      died: null
    }
    call.mockResolvedValueOnce([['ana-1'], []]).mockResolvedValueOnce([[pet]])
    const wrapper = await mountPage()
    expect(wrapper.text()).toContain('Born in 2020 · 5 years')
    vi.useRealTimers()
  })
})
