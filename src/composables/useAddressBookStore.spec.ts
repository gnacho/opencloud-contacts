import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useAddressBookStore } from './useAddressBookStore'

const A = { href: 'https://cloud.example.com/carddav/u-1/a/', displayName: 'A' }
const B = { href: 'https://cloud.example.com/carddav/u-1/b/', displayName: 'B' }

let store: ReturnType<typeof useAddressBookStore>

beforeEach(() => {
  store = useAddressBookStore()
  store.reset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useAddressBookStore', () => {
  it('falls back to the first book when nothing is stored', () => {
    vi.stubGlobal('localStorage', { getItem: (): string | null => null })
    store.setAddressBooks([A, B])
    expect(store.defaultBook.value?.href).toBe(A.href)
  })

  it('restores a stored default when it is still among the books', () => {
    vi.stubGlobal('localStorage', { getItem: () => B.href })
    store.setAddressBooks([A, B])
    expect(store.defaultBook.value?.href).toBe(B.href)
  })

  it('ignores a stored default that no longer exists', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'https://cloud.example.com/gone/' })
    store.setAddressBooks([A, B])
    expect(store.defaultBook.value?.href).toBe(A.href)
  })

  it('persists the choice when the default changes', () => {
    const setItem = vi.fn()
    vi.stubGlobal('localStorage', { getItem: (): string | null => null, setItem })
    store.setAddressBooks([A, B])
    store.setDefaultBook(B)
    expect(store.defaultBook.value?.href).toBe(B.href)
    expect(setItem).toHaveBeenCalledWith('opencloud-contacts.default-address-book', B.href)
  })

  it('matches a contact href to its book by collection prefix', () => {
    store.setAddressBooks([A, B])
    expect(store.bookForHref(`${B.href}uid.vcf`)?.href).toBe(B.href)
  })
})
