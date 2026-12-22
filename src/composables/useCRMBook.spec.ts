// @vitest-environment jsdom
//
// The composable the relationship pages share. It had no tests at all: branch
// coverage reported 12 of its 15 functions never executed, with four views
// depending on it, which is how #174 went unnoticed.
//
// `book` is module level by design - moving from home to reminders keeps the
// same book - so every test here resets it, or the pick of the previous one
// leaks into the next.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import type { Contact } from '../types/contact'
import { PRMUnavailableError, type PRMClient, type PRMClientOptions } from '../utils/prm-client'

vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: 'tok' }),
  useUserStore: () => ({ user: { id: 'u-1' } })
}))

const loadContacts = vi.fn(() => Promise.resolve())
const bookNames = ref<Record<string, string>>({})
const defaultBook = ref<{ href: string; displayName: string } | null>(null)
vi.mock('./useCardDAV', () => ({
  useCardDAV: () => ({ loadContacts, bookNames, defaultBook })
}))

const available = ref<boolean | null>(true)
const probe = vi.fn(() => Promise.resolve())
vi.mock('./useCRM', () => ({
  useCRM: () => ({ available, probe })
}))

const contacts = ref<Contact[]>([])
vi.mock('./useContactStore', () => ({
  useContactStore: () => ({ contacts })
}))

// Only the client factory is replaced. `bookFromHref` and `collectionPathOf`
// are the two halves of the key this composable is built on, and stubbing them
// would test the stub instead of the agreement between them.
const summary = vi.fn(() => Promise.resolve({}))
const createPRMClient = vi.fn(
  (options: PRMClientOptions): PRMClient => (options && { summary }) as unknown as PRMClient
)
vi.mock('../utils/prm-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/prm-client')>()),
  createPRMClient: (options: PRMClientOptions) => createPRMClient(options)
}))

const { useCRMBook } = await import('./useCRMBook')

const WORK = '/carddav/u-1/zz-work/'
const OLD = '/carddav/u-1/aa-old/'

function person(uid: string, displayName: string, book: string): Contact {
  return {
    uid,
    displayName,
    href: `${book}${uid}.vcf`,
    emails: [],
    phones: []
  } as unknown as Contact
}

beforeEach(() => {
  useCRMBook().book.value = ''
  contacts.value = []
  bookNames.value = { [WORK]: 'Work', [OLD]: 'Old junk' }
  defaultBook.value = null
  available.value = true
  vi.clearAllMocks()
})

describe('useCRMBook.ready', () => {
  it('opens on the book the user chose, not on the one that sorts first', async () => {
    // #174. `books` is sorted by path, and a path is an opaque identifier the
    // user never sees: on a server that names collections by UUID the first one
    // is effectively arbitrary. The app honours `defaultBook` when it creates a
    // contact and when it imports, so the pages that pick a book on the user's
    // behalf have to honour it too.
    contacts.value = [person('a', 'Ada', WORK), person('b', 'Bob', OLD)]
    defaultBook.value = { href: WORK, displayName: 'Work' }

    const { book, bookName, ready } = useCRMBook()
    await ready()

    expect(book.value).toBe(WORK)
    expect(bookName.value).toBe('Work')
  })

  it('matches the default even when the server serves its href without a trailing slash', async () => {
    // A collection href may come back with or without one, while every contact
    // inside it yields a key that ends in one. collectionPathOf exists for
    // exactly this, and a lookup that skipped it would silently miss and fall
    // back to the first book - the very bug, just harder to see.
    contacts.value = [person('a', 'Ada', WORK), person('b', 'Bob', OLD)]
    defaultBook.value = { href: '/carddav/u-1/zz-work', displayName: 'Work' }

    const { book, ready } = useCRMBook()
    await ready()

    expect(book.value).toBe(WORK)
  })

  it('matches the default when the server reports it as a full URL', async () => {
    contacts.value = [person('a', 'Ada', WORK), person('b', 'Bob', OLD)]
    defaultBook.value = { href: `https://cloud.example/${WORK.slice(1)}`, displayName: 'Work' }

    const { book, ready } = useCRMBook()
    await ready()

    expect(book.value).toBe(WORK)
  })

  it('falls back to the first book when the default holds no contacts', async () => {
    // The default may be empty, or belong to another user on a shared browser.
    // The module keeps state per contact, so a book with no contacts has
    // nothing to show: the first one is better than an empty page.
    //
    // Two books in the list on purpose. With one, "the first" and "the last"
    // are the same book and the assertion says nothing - measured: a mutant
    // taking books[length - 1] survived a single-book fixture.
    contacts.value = [person('a', 'Ada', WORK), person('b', 'Bob', OLD)]
    defaultBook.value = { href: '/carddav/u-1/empty/', displayName: 'Empty' }

    const { book, ready } = useCRMBook()
    await ready()

    expect(book.value).toBe(OLD)
  })

  it('leaves an empty string when there are no books at all', async () => {
    const { book, ready } = useCRMBook()
    await ready()

    expect(book.value).toBe('')
    // Nothing to ask the module about, and useCRM.probe ignores an empty book.
    expect(probe).toHaveBeenCalledWith('', expect.any(Function))
  })

  it('keeps the book already in view, which is the point of it being shared', async () => {
    contacts.value = [person('a', 'Ada', WORK), person('b', 'Bob', OLD)]
    defaultBook.value = { href: OLD, displayName: 'Old junk' }
    const { book, ready } = useCRMBook()
    book.value = WORK

    await ready()

    expect(book.value).toBe(WORK)
  })

  it('replaces the book in view when it is no longer among the books', async () => {
    // It was deleted, or its last contact was moved out. Leaving it would show
    // an empty page with a name in the picker that no longer exists.
    contacts.value = [person('a', 'Ada', WORK), person('b', 'Bob', OLD)]
    defaultBook.value = { href: OLD, displayName: 'Old junk' }
    const { book, ready } = useCRMBook()
    book.value = '/carddav/u-1/gone/'

    await ready()

    expect(book.value).toBe(OLD)
  })

  it('loads the contacts when the store is empty, since a direct link lands here', async () => {
    const { ready } = useCRMBook()
    await ready()

    expect(loadContacts).toHaveBeenCalledTimes(1)
  })

  it('does not load them again when they are already there', async () => {
    contacts.value = [person('a', 'Ada', WORK)]
    const { ready } = useCRMBook()

    await ready()

    expect(loadContacts).not.toHaveBeenCalled()
  })

  it('still resolves when the load fails, because the empty page says the rest', async () => {
    loadContacts.mockRejectedValueOnce(new Error('offline'))
    const { book, ready } = useCRMBook()

    await expect(ready()).resolves.toBeUndefined()
    expect(book.value).toBe('')
  })
})

describe('useCRMBook.books', () => {
  it('derives the books from the contacts and names them the way the server does', () => {
    contacts.value = [person('a', 'Ada', WORK), person('b', 'Bob', OLD), person('c', 'Cy', WORK)]

    expect(useCRMBook().books.value).toEqual([
      { path: OLD, label: 'Old junk' },
      { path: WORK, label: 'Work' }
    ])
  })

  it('labels a book the server did not name after its own path', () => {
    bookNames.value = {}
    contacts.value = [person('a', 'Ada', WORK)]

    expect(useCRMBook().books.value).toEqual([{ path: WORK, label: 'zz-work' }])
  })

  it('leaves out a contact that belongs to no book', () => {
    contacts.value = [
      { uid: 'x', displayName: 'No href', emails: [], phones: [] } as unknown as Contact,
      person('a', 'Ada', WORK)
    ]

    expect(useCRMBook().books.value.map((b) => b.path)).toEqual([WORK])
  })
})

describe('useCRMBook.bookName', () => {
  it('is empty while no book is in view, rather than naming one at random', () => {
    contacts.value = [person('a', 'Ada', WORK)]

    expect(useCRMBook().bookName.value).toBe('')
  })
})

describe('useCRMBook.people', () => {
  it('holds the people of the book in view, by UID', () => {
    contacts.value = [person('a', 'Ada', WORK), person('b', 'Bob', OLD)]
    const { book, people } = useCRMBook()
    book.value = WORK

    expect([...people.value.keys()]).toEqual(['a'])
    expect(people.value.get('a')!.displayName).toBe('Ada')
  })

  it('leaves groups out: the module keeps state for people', () => {
    contacts.value = [
      person('a', 'Ada', WORK),
      { ...person('g', 'Team', WORK), kind: 'group' } as unknown as Contact
    ]
    const { book, people } = useCRMBook()
    book.value = WORK

    expect([...people.value.keys()]).toEqual(['a'])
  })

  it('sorts the list by name the way the reader expects, not by UID', () => {
    contacts.value = [
      person('z', 'Ada', WORK),
      person('a', 'Zoe', WORK),
      person('m', 'ñandú', WORK)
    ]
    const { book, peopleList } = useCRMBook()
    book.value = WORK

    // localeCompare, so ñ lands after n rather than after z as a code-unit
    // comparison would have it.
    expect(peopleList.value.map((p) => p.displayName)).toEqual(['Ada', 'ñandú', 'Zoe'])
  })
})

describe('useCRMBook.nameOf', () => {
  it('names a person of the book in view', () => {
    contacts.value = [person('a', 'Ada', WORK)]
    const { book, nameOf } = useCRMBook()
    book.value = WORK

    expect(nameOf('a')).toBe('Ada')
  })

  it('falls back to the UID, since the module keeps no names', () => {
    // State left for a contact that has since been deleted still has to render
    // as something. Ugly, but it says which record it is.
    expect(useCRMBook().nameOf('ghost')).toBe('ghost')
  })
})

describe('useCRMBook.call', () => {
  it('marks the module available when a request goes through', async () => {
    available.value = null
    const { call } = useCRMBook()

    await expect(call(() => Promise.resolve('ok'))).resolves.toBe('ok')
    expect(available.value).toBe(true)
  })

  it('flips the shared state when the module is not there, so the navigation follows', async () => {
    const { call } = useCRMBook()

    await expect(call(() => Promise.reject(new PRMUnavailableError('gone')))).rejects.toThrow()
    expect(available.value).toBe(false)
  })

  /**
   * Only "not installed here" is an answer about the module. `CRMPage` swaps
   * its whole body for "The relationship features are off." on that flag, and a
   * 5xx or a dropped request would have made it say so untruthfully (#230).
   */
  it('does not flip the shared state when the module answers 503', async () => {
    const { call } = useCRMBook()

    await expect(
      call(() => Promise.reject(new PRMUnavailableError('HTTP 503', 'serving')))
    ).rejects.toThrow()
    expect(available.value).toBe(true)
  })

  it('does not flip it when the request never arrived', async () => {
    const { call } = useCRMBook()

    await expect(
      call(() => Promise.reject(new PRMUnavailableError('Failed to fetch', 'network')))
    ).rejects.toThrow()
    expect(available.value).toBe(true)
  })

  it('leaves the shared state alone for any other failure, which is the caller to show', async () => {
    // A 500 or a dropped connection says nothing about whether the module
    // exists. Hiding the whole feature on one bad request would be worse than
    // the error the page shows.
    const { call } = useCRMBook()

    await expect(call(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    expect(available.value).toBe(true)
  })

  /**
   * `CRMPage` swaps its whole body - the create form included - for "The
   * relationship features are off." as soon as the flag goes false, so a write
   * that answered this question took the user's typed text with it and said
   * something that was not true (#227).
   */
  describe('useCRMBook.write', () => {
    it('does not flip the shared state when the module answers 503', async () => {
      const { write } = useCRMBook()

      // What prm-client raises for 501-504 and for a rejected fetch alike.
      await expect(
        write(() => Promise.reject(new PRMUnavailableError('HTTP 503')))
      ).rejects.toThrow()
      expect(available.value).toBe(true)
    })

    it('does not flip it when the request never left the browser either', async () => {
      const { write } = useCRMBook()

      await expect(
        write(() => Promise.reject(new PRMUnavailableError('Failed to fetch', 'network')))
      ).rejects.toThrow()
      expect(available.value).toBe(true)
    })

    it('still marks it available when the write goes through', async () => {
      // This direction holds: a write the server took proves it is there.
      available.value = null
      const { write } = useCRMBook()

      await expect(write(() => Promise.resolve('ok'))).resolves.toBe('ok')
      expect(available.value).toBe(true)
    })

    it('leaves a read free to answer it, which is where the question belongs', async () => {
      const { call, write } = useCRMBook()

      await expect(write(() => Promise.reject(new PRMUnavailableError('gone')))).rejects.toThrow()
      expect(available.value).toBe(true)

      await expect(call(() => Promise.reject(new PRMUnavailableError('gone')))).rejects.toThrow()
      expect(available.value).toBe(false)
    })

    it('hands the caller the error, since the page is what says so', async () => {
      const { write } = useCRMBook()

      await expect(write(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    })
  })

  it('builds the client once and reads the token at request time', async () => {
    const { call } = useCRMBook()

    await call(() => Promise.resolve(1))
    await call(() => Promise.resolve(2))

    expect(createPRMClient).toHaveBeenCalledTimes(1)
    // A token read once at construction would go stale when it is renewed.
    expect(createPRMClient.mock.calls[0][0].getToken()).toBe('tok')
  })
})
