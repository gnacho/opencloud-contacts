import { ref, readonly } from 'vue'
import { useAuthStore, useUserStore } from '@opencloud-eu/web-pkg'
import {
  parseVCard,
  parseCardDAVReport,
  firstFailedPropstatStatus,
  parseAddressBookPropfind,
  decodeXmlEntities
} from '../utils/vcard-parser'
import { collectionPathOf } from '../utils/prm-client'
import { labelFromPath } from '../utils/book-label'
import { dedupeContacts } from '../utils/contact-dedup'
import {
  collectionHrefOf,
  contactHref,
  isSafeCardDAVPath,
  isChildCollectionPath
} from '../utils/carddav-url'
import { useContactStore } from './useContactStore'
import { useAddressBookStore } from './useAddressBookStore'
import type { Contact, AddressBook } from '../types/contact'
import { CardDAVError, davFailure, NoAddressBookError } from '../utils/carddav-error'

/**
 * Thrown when an update is rejected with 412 Precondition Failed: the stored
 * vCard changed on the server (another client, another tab) after it was
 * loaded. Callers surface this to the user instead of treating it as a
 * generic failure - the remote change must be reloaded, not overwritten.
 */
export class ContactConflictError extends Error {
  constructor(href: string) {
    super(`Contact changed on the server: ${href} (412 Precondition Failed)`)
    this.name = 'ContactConflictError'
  }
}

const PROPFIND_BODY = `<?xml version="1.0" encoding="utf-8" ?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
  <D:prop>
    <D:resourcetype/>
    <D:displayname/>
    <C:addressbook-description/>
  </D:prop>
</D:propfind>`

const ADDRESSBOOK_QUERY = `<?xml version="1.0" encoding="utf-8" ?>
<C:addressbook-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
  <D:prop>
    <D:getetag/>
    <C:address-data/>
  </D:prop>
</C:addressbook-query>`

// MKCOL creating an address book collection (RFC 6352 §6.2.1): the resourcetype
// must mark it as an addressbook, and the display name is set in the same
// request so a nameless collection is never created.
function mkcolBody(displayName: string): string {
  return `<?xml version="1.0" encoding="utf-8" ?>
<D:mkcol xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
  <D:set>
    <D:prop>
      <D:resourcetype><D:collection/><C:addressbook/></D:resourcetype>
      <D:displayname>${xmlEscape(displayName)}</D:displayname>
    </D:prop>
  </D:set>
</D:mkcol>`
}

// PROPPATCH renaming a collection: only the display name changes, the href (and
// with it the PRM state keyed by book) stays put.
function proppatchBody(displayName: string): string {
  return `<?xml version="1.0" encoding="utf-8" ?>
<D:propertyupdate xmlns:D="DAV:">
  <D:set>
    <D:prop>
      <D:displayname>${xmlEscape(displayName)}</D:displayname>
    </D:prop>
  </D:set>
</D:propertyupdate>`
}

// Display names are embedded in XML bodies, so the five reserved characters
// must be escaped or a name like "A&B" produces a malformed request.
function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

// The collection path segment is an opaque slug: it only needs to be a safe,
// unique-enough path segment, while the human name is carried by DAV:displayname.
function addressBookSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'addressbook'
}

// Lightweight PROPFIND to list all items in a collection - used for delete
// where we want every href regardless of vCard validity
const ETAG_PROPFIND = `<?xml version="1.0" encoding="utf-8" ?>
<D:propfind xmlns:D="DAV:">
  <D:prop><D:getetag/></D:prop>
</D:propfind>`

/**
 * The ETag of a reply, when it can serve as an `If-Match` precondition, or
 * `undefined` when it cannot.
 *
 * A weak validator is refused rather than passed on. RFC 9110 §13.1.1: "An
 * origin server MUST use the strong comparison function when comparing entity
 * tags for If-Match", and §8.8.3.2 defines that comparison as equivalent only
 * when "both are not weak" - so `If-Match: W/"x"` cannot match anything and the
 * server must answer 412. Sending one back would read to the user as a conflict
 * with no way out of it (#171).
 */
function usableETag(raw: string | null | undefined): string | undefined {
  const value = raw?.trim()
  if (!value || /^W\//i.test(value)) return undefined
  return value
}

const LIST_ITEMS_PROPFIND = `<?xml version="1.0" encoding="utf-8" ?>
<D:propfind xmlns:D="DAV:">
  <D:prop><D:resourcetype/></D:prop>
</D:propfind>`

// App tokens act as account-wide app passwords, so they are kept in memory only
// (never in localStorage) and are short-lived. A page reload simply creates a new one.
const TOKEN_EXPIRY = '1h'
const TOKEN_EXPIRY_MS = 60 * 60 * 1000 // matches server-side expiry=1h
const TOKEN_RENEW_MARGIN_MS = 5 * 60 * 1000 // renew early so long batches don't hit expiry

// Tokens from older versions were persisted under this prefix - migrated away on first use.
const LEGACY_TOKEN_KEY_PREFIX = 'oc-contacts-app-token-'

interface StoredToken {
  token: string
  expiresAt: number
}

// In-memory token cache keyed by userId.
const tokenCache = new Map<string, StoredToken>()

function loadStoredToken(userId: string): string | null {
  const stored = tokenCache.get(userId)
  if (!stored) return null
  if (Date.now() >= stored.expiresAt - TOKEN_RENEW_MARGIN_MS) {
    tokenCache.delete(userId)
    return null
  }
  return stored.token
}

function saveToken(userId: string, token: string): void {
  tokenCache.set(userId, { token, expiresAt: Date.now() + TOKEN_EXPIRY_MS })
}

function revokeToken(token: string, bearerToken: string, keepalive = false): Promise<unknown> {
  return fetch(`/auth-app/tokens?token=${encodeURIComponent(token)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${bearerToken}` },
    keepalive
  }).catch(() => {})
}

/**
 * Remove app tokens persisted in localStorage by older versions. The current
 * user's token is revoked server-side; other users' tokens can't be revoked
 * with this bearer token and are only removed locally (they expire within 24h).
 */
function migrateLegacyTokens(userId: string, bearerToken: string): void {
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(LEGACY_TOKEN_KEY_PREFIX))
    for (const key of keys) {
      const raw = localStorage.getItem(key)
      localStorage.removeItem(key)
      if (key !== `${LEGACY_TOKEN_KEY_PREFIX}${userId}` || !raw) continue
      const { token } = JSON.parse(raw) as StoredToken
      if (token) revokeToken(token, bearerToken)
    }
  } catch {
    // Storage unavailable or malformed entry - nothing to migrate
  }
}

// Module-level counter so concurrent loadContacts() calls across any component
// instance can detect stale writes. Incremented at the start of every load;
// only the latest invocation is allowed to commit results to the store.
/**
 * Display name of each address book, keyed by its collection path.
 *
 * Module level, like the token cache, because the refs returned by this
 * composable are created per call: the view that loads the contacts and the
 * view that needs to name a book are not the same instance, and a per-instance
 * map would be empty in the one that only reads.
 */
const bookNames = ref<Record<string, string>>({})

let loadEpoch = 0

// In-flight token requests keyed by userId - prevents two concurrent callers
// from each triggering a separate POST /auth-app/tokens.
const tokenRequestsInFlight = new Map<string, Promise<string>>()

// Track which users have had expired tokens purged this session.
const purgedThisSession = new Set<string>()

// Track which users have had legacy localStorage tokens migrated this session.
const migratedThisSession = new Set<string>()

let pageLifecycleHooked = false

export function useCardDAV() {
  const authStore = useAuthStore()
  const userStore = useUserStore()
  const contactStore = useContactStore()
  const addressBookStore = useAddressBookStore()

  if (!pageLifecycleHooked) {
    pageLifecycleHooked = true
    // Best effort: revoke tokens when the page is left (reload, tab close, logout
    // redirect). keepalive lets the request outlive the page. If the bearer token
    // is already gone, the server-side expiry is the backstop.
    window.addEventListener('pagehide', () => {
      const bearerToken = authStore.accessToken
      if (bearerToken) {
        for (const { token } of tokenCache.values()) revokeToken(token, bearerToken, true)
      }
      tokenCache.clear()
    })
  }

  const contacts = ref<Contact[]>([])
  const loading = ref(false)
  // Kept as the error itself rather than a message: the wording is picked
  // per language at display time, by `cardDAVMessage`.
  const error = ref<unknown>(null)

  function getUsername(): string {
    const u = userStore.user
    return u?.onPremisesSamAccountName || u?.id || ''
  }

  function getCardDAVBase(): string {
    return `${window.location.origin}/carddav`
  }

  function getUserPath(): string {
    const uuid = userStore.user?.id
    if (uuid) return `${getCardDAVBase()}/${uuid}/`
    return `${getCardDAVBase()}/${encodeURIComponent(getUsername())}/`
  }

  function basicAuthHeader(token: string): string {
    // btoa takes one byte per character, and a user name can hold any.
    const bytes = new TextEncoder().encode(`${getUsername()}:${token}`)
    return `Basic ${btoa(String.fromCharCode(...bytes))}`
  }

  /**
   * If a response indicates the app token is invalid, evict it from the cache
   * so the next operation creates a fresh one. Call this after every fetch.
   */
  function evictTokenOnAuthFailure(status: number): void {
    if (status === 401 || status === 403) {
      const userId = userStore.user?.id
      if (userId) tokenCache.delete(userId)
    }
  }

  function cardDAVHeaders(
    appToken: string,
    extra: Record<string, string> = {}
  ): Record<string, string> {
    return {
      Authorization: basicAuthHeader(appToken),
      'Content-Type': 'application/xml; charset=utf-8',
      ...extra
    }
  }

  /** Delete expired contacts-app tokens to avoid accumulation without invalidating other devices. */
  async function purgeExpiredAppTokens(bearerToken: string): Promise<void> {
    try {
      const resp = await fetch('/auth-app/tokens', {
        headers: { Authorization: `Bearer ${bearerToken}` }
      })
      if (!resp.ok) return
      const tokens = (await resp.json()) as Array<{
        token: string
        label: string
        expiration_date: string
      }>
      const now = new Date()
      await Promise.all(
        tokens
          .filter((t) => t.label === 'contacts-app' && new Date(t.expiration_date) <= now)
          .map((t) => revokeToken(t.token, bearerToken))
      )
    } catch {
      // Non-critical - ignore errors during cleanup
    }
  }

  /** Create a new app token via the auth-app API */
  async function createAppToken(bearerToken: string): Promise<string> {
    await purgeExpiredAppTokens(bearerToken)
    const resp = await fetch(`/auth-app/tokens?expiry=${TOKEN_EXPIRY}&label=contacts-app`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearerToken}` }
    })
    if (!resp.ok) {
      throw davFailure('App token request', resp)
    }
    const data = (await resp.json()) as { token: string }
    return data.token
  }

  /** Get or create a cached app token for CardDAV Basic Auth */
  async function getAppToken(): Promise<string> {
    const userId = userStore.user?.id
    if (!userId) throw new Error('No user logged in')

    const cached = loadStoredToken(userId)
    if (cached) return cached

    // Deduplicate concurrent token creation requests for the same user.
    const inflight = tokenRequestsInFlight.get(userId)
    if (inflight) return inflight

    const bearerToken = authStore.accessToken
    if (!bearerToken) throw new Error('No access token available')

    if (!migratedThisSession.has(userId)) {
      migratedThisSession.add(userId)
      migrateLegacyTokens(userId, bearerToken)
    }

    const request = createAppToken(bearerToken)
      .then((token) => {
        saveToken(userId, token)
        tokenRequestsInFlight.delete(userId)
        return token
      })
      .catch((err) => {
        tokenRequestsInFlight.delete(userId)
        throw err
      })

    tokenRequestsInFlight.set(userId, request)
    return await request
  }

  /**
   * Resolve a server-supplied href to a full URL and verify it is same-origin
   * and within the /carddav/ path. Throws otherwise - prevents a compromised
   * CardDAV server from redirecting Authorization headers to internal endpoints
   * (e.g. /auth-app/tokens) or external hosts.
   */
  function resolveCardDAVUrl(href: string): string {
    const resolved = href.startsWith('http') ? href : `${window.location.origin}${href}`
    const url = new URL(resolved)
    if (url.origin !== window.location.origin) {
      throw new Error(`Rejected CardDAV URL with unexpected origin: ${url.origin}`)
    }
    if (!isSafeCardDAVPath(url.pathname)) {
      throw new Error(`Rejected CardDAV URL outside /carddav/ path: ${url.pathname}`)
    }
    return resolved
  }

  async function discoverAddressBooks(appToken: string): Promise<AddressBook[]> {
    const url = getUserPath()
    const response = await fetch(url, {
      method: 'PROPFIND',
      headers: cardDAVHeaders(appToken, { Depth: '1' }),
      body: PROPFIND_BODY
    })

    if (!response.ok) {
      evictTokenOnAuthFailure(response.status)
      throw davFailure('PROPFIND', response)
    }

    const xml = await response.text()
    const books = parseAddressBookPropfind(xml)

    // No addressbook resourcetype found: some servers expose the home as the
    // single book. Treat the home itself as the only collection.
    if (books.length === 0) {
      return [{ href: url, displayName: 'Contacts' }]
    }

    // The parser reports the displayname only when the server sent one, since
    // "has no name" and "is called def-addressbook" are different facts. The
    // label is resolved here, through the same function the views use, so a
    // book without a displayname is never shown blank and is never named by a
    // second rule that could drift from the first.
    const resolved = books.map((b) => {
      const href = resolveCardDAVUrl(b.href)
      return {
        href,
        displayName: b.displayName || labelFromPath(collectionPathOf(href) ?? href)
      }
    })
    // A stable order makes "the first book" deterministic: PROPFIND order is
    // not contractual, and writes must not depend on it.
    resolved.sort((a, b) => a.href.localeCompare(b.href))
    return resolved
  }

  /**
   * The address books, discovered if they are not known yet.
   *
   * Exposed for a screen that needs the collections without the contacts in
   * them: the phone connection code carries the book paths, and loading every
   * contact of every book to learn them is a listing nobody asked for. The
   * result goes through the same store as the contact list, so the two cannot
   * disagree about the set of books or about which one is the default.
   */
  async function listAddressBooks(): Promise<AddressBook[]> {
    const known = addressBookStore.addressBooks.value
    if (known.length) return [...known]
    const books = await discoverAddressBooks(await getAppToken())
    addressBookStore.setAddressBooks(books)
    return books
  }

  /**
   * The book new contacts and imports go to: an explicitly passed href, the
   * remembered default, or - as a last resort - the first discovered book.
   */
  async function resolveTargetBook(appToken: string, bookUrl?: string): Promise<string> {
    if (bookUrl) return bookUrl
    const remembered = addressBookStore.defaultBook.value?.href
    if (remembered) return remembered
    const books = await discoverAddressBooks(appToken)
    if (!books.length) throw new NoAddressBookError()
    return books[0].href
  }

  async function fetchContactsFromBook(bookUrl: string, appToken: string): Promise<Contact[]> {
    const response = await fetch(bookUrl, {
      method: 'REPORT',
      headers: cardDAVHeaders(appToken, { Depth: '1' }),
      body: ADDRESSBOOK_QUERY
    })

    if (!response.ok) {
      evictTokenOnAuthFailure(response.status)
      throw davFailure('REPORT', response, bookUrl)
    }

    const xml = await response.text()
    const entries = parseCardDAVReport(xml)

    return entries.map(({ href, vcardRaw, etag }) => {
      const uid = href.split('/').filter(Boolean).pop() ?? href
      const contact = parseVCard(vcardRaw, uid)
      contact.href = resolveCardDAVUrl(href)
      contact.etag = etag
      return contact
    })
  }

  async function loadContacts(retried = false): Promise<void> {
    const epoch = ++loadEpoch
    loading.value = true
    error.value = null
    try {
      const appToken = await getAppToken()

      // Purge stale contacts-app tokens once per session. Done here because
      // the bearer token is guaranteed to be available after getAppToken().
      const userId = userStore.user?.id
      if (userId && !purgedThisSession.has(userId)) {
        purgedThisSession.add(userId)
        const bearerToken = authStore.accessToken
        if (bearerToken) purgeExpiredAppTokens(bearerToken).catch(() => {})
      }
      const addressBooks = await discoverAddressBooks(appToken)
      addressBookStore.setAddressBooks(addressBooks)
      const allContacts: Contact[] = []

      for (const book of addressBooks) {
        const bookContacts = await fetchContactsFromBook(book.href, appToken)
        allContacts.push(...bookContacts)
      }

      if (epoch !== loadEpoch) return // stale - a newer load has started

      // Kept so the UI can name a book the way the server names it. Without
      // this the only name on hand is the collection path, which a rename does
      // not touch: a renamed book went on being labelled with its old name.
      // After the staleness check, like the contacts: a superseded load must
      // not leave its names behind either.
      const names: Record<string, string> = {}
      for (const book of addressBooks) {
        const key = collectionPathOf(book.href)
        if (key && book.displayName) names[key] = book.displayName
      }
      bookNames.value = names

      const deduped = dedupeContacts(allContacts)
      contacts.value = deduped
      contactStore.setContacts(deduped)
    } catch (err) {
      if (epoch !== loadEpoch) return // stale - discard error from superseded load
      // If the cached token was manually revoked on the server, evictTokenOnAuthFailure
      // already removed it from the cache - retry once to get a fresh token.
      // Read off the status, not out of the message: matching /40[13]/ on an
      // English sentence also matched a 413 and any href with 401 in it.
      const authFailed = err instanceof CardDAVError && (err.status === 401 || err.status === 403)
      if (authFailed && !retried) {
        return loadContacts(true)
      }
      error.value = err
      console.error('[useCardDAV] Error loading contacts:', err)
    } finally {
      if (epoch === loadEpoch) loading.value = false
    }
  }

  /** Delete a single contact by its full URL. With an ETag the delete is
   *  conditional: a contact changed on another device since it was loaded
   *  answers 412 (ContactConflictError) instead of being removed. */
  async function deleteContact(url: string, appToken: string, etag?: string): Promise<void> {
    const headers: Record<string, string> = { Authorization: basicAuthHeader(appToken) }
    if (etag) headers['If-Match'] = etag
    const response = await fetch(url, { method: 'DELETE', headers })
    if (response.status === 412) throw new ContactConflictError(url)
    if (!response.ok && response.status !== 404) {
      evictTokenOnAuthFailure(response.status)
      throw davFailure('DELETE', response, url)
    }
  }

  /**
   * Delete all contacts in all address books using a sliding window for speed.
   *
   * Reports what happened rather than throwing on the first refusal, the way
   * `deleteContactsBatch` does for a selection. Aborting mid-run used to lose
   * the count of what had already gone - the caller could not tell 0 deleted
   * from 24 - while `Promise.all` rejected and the other nineteen workers kept
   * draining the queue, so the run carried on after reporting that it had
   * failed. Measured in #180: five more contacts went after the error.
   */
  async function deleteAllContacts(
    onProgress?: (done: number, total: number) => void
  ): Promise<{ deleted: number; failed: { href: string; error: unknown }[] }> {
    const appToken = await getAppToken()
    const addressBooks = await discoverAddressBooks(appToken)
    const allHrefs: string[] = []

    for (const book of addressBooks) {
      // Use PROPFIND (not REPORT) so we get ALL hrefs regardless of vCard validity.
      // parseCardDAVReport filters on BEGIN:VCARD content and would miss broken entries.
      const response = await fetch(book.href, {
        method: 'PROPFIND',
        headers: cardDAVHeaders(appToken, { Depth: '1' }),
        body: LIST_ITEMS_PROPFIND
      })
      if (!response.ok) {
        evictTokenOnAuthFailure(response.status)
        throw davFailure('PROPFIND', response, book.href)
      }
      const xml = await response.text()
      // Extract every href that is a resource (not a collection).
      // Collections end with '/' or resolve to the address book URL itself.
      const bookPath = new URL(book.href).pathname
      const hrefRegex = /<[^:>]*:?href[^>]*>([\s\S]*?)<\/[^:>]*:?href>/gi
      let m: RegExpExecArray | null
      while ((m = hrefRegex.exec(xml)) !== null) {
        const href = decodeXmlEntities(m[1].trim())
        if (href.endsWith('/')) continue
        const path = href.startsWith('http') ? new URL(href).pathname : href
        if (path === bookPath) continue
        try {
          allHrefs.push(resolveCardDAVUrl(href))
        } catch {
          // Skip hrefs pointing to unexpected origins
        }
      }
    }

    const total = allHrefs.length
    // `done` counts attempts, so progress reaches the total either way;
    // `deleted` counts what the server took. Keeping them apart is what lets
    // the caller say how many went without inferring it from a subtraction.
    let done = 0
    let deleted = 0
    const failed: { href: string; error: unknown }[] = []
    onProgress?.(0, total)

    const CONCURRENCY = 20
    const queue = [...allHrefs]
    const workers = Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length > 0) {
        const url = queue.shift()!
        try {
          await deleteContact(url, appToken)
          deleted++
        } catch (err) {
          failed.push({ href: url, error: err })
        }
        // Incremented outside the optional call for the reason given in
        // putContactsBatch: `onProgress?.(++done)` never evaluates its argument
        // when there is no callback.
        done++
        onProgress?.(done, total)
      }
    })
    await Promise.all(workers)
    return { deleted, failed }
  }

  /** Upload a single vCard to the chosen (or default) address book; returns the CardDAV href */
  async function putContact(uid: string, vcardData: string, bookUrl?: string): Promise<string> {
    const appToken = await getAppToken()
    const book = await resolveTargetBook(appToken, bookUrl)
    const url = contactHref(book, uid)

    const response = await fetch(url, {
      method: 'PUT',
      headers: {
        ...cardDAVHeaders(appToken),
        'Content-Type': 'text/vcard; charset=utf-8',
        'If-None-Match': '*'
      },
      body: vcardData
    })

    if (!response.ok && response.status !== 201 && response.status !== 204) {
      evictTokenOnAuthFailure(response.status)
      throw davFailure('PUT', response, uid)
    }

    return url
  }

  /**
   * Upload multiple vCards in parallel batches to the chosen (or default) book.
   * Fetches app token and address book URL only once for the entire batch.
   */
  /**
   * Write a set of new cards. A 412 comes back as `exists`, not as an error:
   * these PUTs carry `If-None-Match: *`, so that status means the server
   * already holds this uid - not that a validator went stale, which is the
   * If-Match meaning and the only one `cardDAVMessage` knows. Reported as an
   * error it reached the user as "it was changed on the server or on another
   * device. Reload the contacts and try again": untrue, since the card came
   * out of a file and was never read, and a loop, since the retry answers 412
   * again. `moveOne` has told the two apart since #185 (#200).
   */
  async function putContactsBatch(
    items: { uid: string; vcard: string }[],
    onProgress?: (done: number, total: number) => void,
    bookUrl?: string
  ): Promise<{ uid: string; href: string; error?: unknown; exists?: true }[]> {
    const appToken = await getAppToken()
    const book = await resolveTargetBook(appToken, bookUrl)
    const results: { uid: string; href: string; error?: unknown; exists?: true }[] = new Array(
      items.length
    )
    let completed = 0

    // Sliding window concurrency: keeps CONCURRENCY requests in-flight at all times.
    // Pure sequential wastes RTT waiting for each response; large batches cause
    // Radicale file-lock contention. 20 concurrent hits the sweet spot.
    const CONCURRENCY = 20
    const queue = items.map((item, index) => ({ ...item, index }))
    const workers = Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length > 0) {
        const { uid, vcard, index } = queue.shift()!
        const url = contactHref(book, uid)
        try {
          const response = await fetch(url, {
            method: 'PUT',
            headers: {
              ...cardDAVHeaders(appToken),
              'Content-Type': 'text/vcard; charset=utf-8',
              'If-None-Match': '*'
            },
            body: vcard
          })
          if (response.status === 412) {
            results[index] = { uid, href: url, exists: true }
            completed++
            onProgress?.(completed, items.length)
            continue
          }
          if (!response.ok && response.status !== 201 && response.status !== 204) {
            evictTokenOnAuthFailure(response.status)
            throw davFailure('PUT', response)
          }
          results[index] = { uid, href: url }
        } catch (err) {
          results[index] = { uid, href: url, error: err }
        }
        // Incremented before the call, not inside it as `onProgress?.(++completed)`:
        // an optional call that short-circuits never evaluates its arguments,
        // so with no callback the counter stayed at 0. That was a real defect
        // in deleteAllContacts, which returns its counter and so reported
        // nothing deleted after deleting everything (#171). Here the counter
        // only feeds the callback, so no test can tell the two forms apart -
        // measured: reverting these four leaves the suite green. They are
        // written this way so the next function that returns one of them does
        // not inherit the trap.
        completed++
        onProgress?.(completed, items.length)
      }
    })
    await Promise.all(workers)
    return results
  }

  /** Update multiple existing contacts in parallel (sliding window).
   *  Sends If-Match when an etag is known; a 412 marks the item as conflict
   *  instead of failing the whole batch. Returns the fresh ETag per item. */
  async function updateContactsBatch(
    items: { href: string; vcard: string; etag?: string }[],
    onProgress?: (done: number, total: number) => void
  ): Promise<{ href: string; etag?: string; error?: unknown; conflict?: boolean }[]> {
    const appToken = await getAppToken()
    const results: { href: string; etag?: string; error?: unknown; conflict?: boolean }[] =
      new Array(items.length)
    let completed = 0

    const CONCURRENCY = 20
    const queue = items.map((item, index) => ({ ...item, index }))
    const workers = Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length > 0) {
        const { href, vcard, etag, index } = queue.shift()!
        try {
          const headers: Record<string, string> = {
            ...cardDAVHeaders(appToken),
            'Content-Type': 'text/vcard; charset=utf-8'
          }
          if (etag) headers['If-Match'] = etag
          const response = await fetch(href, {
            method: 'PUT',
            headers,
            body: vcard
          })
          if (response.status === 412) {
            results[index] = { href, conflict: true }
          } else if (!response.ok && response.status !== 201 && response.status !== 204) {
            evictTokenOnAuthFailure(response.status)
            throw davFailure('PUT', response)
          } else {
            results[index] = {
              href,
              etag:
                usableETag(response.headers.get('ETag')) ?? (await fetchStoredETag(href, appToken))
            }
          }
        } catch (err) {
          results[index] = { href, error: err }
        }
        completed++
        onProgress?.(completed, items.length)
      }
    })
    await Promise.all(workers)
    return results
  }

  /**
   * The ETag the server has for a card, asked for directly.
   *
   * Used when a write reply carries no usable validator: RFC 6352 §6.3.2.1 has
   * the server send one on a PUT only when the stored card is byte-for-byte
   * what the client sent, and tells the client to fetch it otherwise. Without
   * this the store kept `undefined`, and from the next save on no `If-Match`
   * went out at all - conflict detection off, silently (#171).
   *
   * A failure here is not an error for the caller: the write already succeeded,
   * and the worst case is the same unprotected state as before.
   */
  async function fetchStoredETag(href: string, appToken: string): Promise<string | undefined> {
    try {
      const response = await fetch(href, {
        method: 'PROPFIND',
        // Depth 0 is the resource itself. No test can tell it from Depth 1 here
        // and none tries: RFC 4918 §9.1 has PROPFIND answer for "the resource
        // identified by the Request-URI, if the resource does not have any
        // internal members", and a card has none - the two depths are the same
        // request for it. It says what is meant all the same.
        headers: cardDAVHeaders(appToken, { Depth: '0' }),
        body: ETAG_PROPFIND
      })
      if (!response.ok) return undefined
      const xml = await response.text()
      const match = /<[^:>]*:?getetag[^>]*>([\s\S]*?)<\/[^:>]*:?getetag>/i.exec(xml)
      return usableETag(match ? decodeXmlEntities(match[1]) : undefined)
    } catch {
      return undefined
    }
  }

  /** Update an existing contact (PUT with its known href).
   *  Sends If-Match when an etag is known, so a concurrent change from another
   *  client surfaces as ContactConflictError (412) instead of being silently
   *  overwritten. Returns the fresh ETag from the response, if provided. */
  async function updateContact(
    href: string,
    vcardData: string,
    etag?: string
  ): Promise<string | undefined> {
    const appToken = await getAppToken()
    const headers: Record<string, string> = {
      ...cardDAVHeaders(appToken),
      'Content-Type': 'text/vcard; charset=utf-8'
    }
    if (etag) headers['If-Match'] = etag
    const response = await fetch(href, {
      method: 'PUT',
      headers,
      body: vcardData
    })
    if (response.status === 412) throw new ContactConflictError(href)
    if (!response.ok && response.status !== 201 && response.status !== 204) {
      evictTokenOnAuthFailure(response.status)
      throw davFailure('PUT', response)
    }
    // Either a validator the next save can condition on, or nothing. Never the
    // `etag` this call came in with: the card has just changed, so that one
    // would make the next save fail with 412 - a conflict with the user's own
    // previous action (#171).
    return usableETag(response.headers.get('ETag')) ?? (await fetchStoredETag(href, appToken))
  }

  /** Delete a single contact by its CardDAV href (conditional when the ETag is known) */
  async function deleteContactEntry(href: string, etag?: string): Promise<void> {
    const appToken = await getAppToken()
    await deleteContact(href, appToken, etag)
  }

  /** Create an address book collection (MKCOL) under the user's home and return its URL. */
  async function createAddressBook(displayName: string): Promise<string> {
    const appToken = await getAppToken()
    const url = `${getUserPath()}${encodeURIComponent(addressBookSlug(displayName))}/`
    const response = await fetch(url, {
      method: 'MKCOL',
      headers: cardDAVHeaders(appToken),
      body: mkcolBody(displayName)
    })
    if (!response.ok && response.status !== 201 && response.status !== 204) {
      evictTokenOnAuthFailure(response.status)
      throw davFailure('MKCOL', response)
    }
    return url
  }

  /** Rename an address book (PROPPATCH DAV:displayname). The href is unchanged,
   *  so the PRM state keyed by book stays attached. */
  async function renameAddressBook(href: string, displayName: string): Promise<void> {
    const appToken = await getAppToken()
    const url = resolveCardDAVUrl(href)
    const response = await fetch(url, {
      method: 'PROPPATCH',
      headers: cardDAVHeaders(appToken),
      body: proppatchBody(displayName)
    })
    if (!response.ok) {
      evictTokenOnAuthFailure(response.status)
      throw davFailure('PROPPATCH', response)
    }

    // A 207 is `ok` and is the answer the RFC requires for any PROPPATCH that
    // reached the body, refusals included: the outcome lives in the propstat,
    // not in the envelope. Trusting the envelope closed the rename field and
    // reloaded the list, which brought the old name back with no message at
    // all - the only reading of that screen being that the app lost the
    // keystrokes (#203).
    if (response.status === 207) {
      const failed = firstFailedPropstatStatus(await response.text())
      if (failed !== null) {
        evictTokenOnAuthFailure(failed)
        throw davFailure('PROPPATCH', { status: failed, statusText: response.statusText })
      }
    }
  }

  /**
   * Delete an address book collection. The target must first resolve to a
   * same-origin, safe CardDAV URL and be a child collection of the user's own
   * addressbook home: never the home itself, and never a collection outside
   * the user's scope (a shared book lives under another account's path).
   */
  async function deleteAddressBook(href: string): Promise<void> {
    const appToken = await getAppToken()
    const url = resolveCardDAVUrl(href)
    const homePath = new URL(getUserPath()).pathname
    const targetPath = new URL(url).pathname
    if (!isChildCollectionPath(targetPath, homePath)) {
      throw new Error('Refusing to delete an address book outside your own collection')
    }
    const response = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: basicAuthHeader(appToken) }
    })
    if (!response.ok && response.status !== 404) {
      evictTokenOnAuthFailure(response.status)
      throw davFailure('DELETE', response)
    }
  }

  /**
   * Delete a set of contacts, reporting each failure instead of stopping at
   * the first error: one dead href must not abort the rest of a selection.
   * A 412 marks the item as a conflict (changed elsewhere), mirroring the
   * single delete; every other failure carries its message.
   */
  async function deleteContactsBatch(
    items: { href: string; etag?: string }[],
    onProgress?: (done: number, total: number) => void
  ): Promise<{ href: string; error?: unknown; conflict?: boolean }[]> {
    const appToken = await getAppToken()
    const results: { href: string; error?: unknown; conflict?: boolean }[] = new Array(items.length)
    let completed = 0

    const CONCURRENCY = 20
    const queue = items.map((item, index) => ({ ...item, index }))
    const workers = Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length > 0) {
        const { href, etag, index } = queue.shift()!
        try {
          await deleteContact(href, appToken, etag)
          results[index] = { href }
        } catch (err) {
          // A conflict (412) is its own signal, not an error message: the item
          // changed elsewhere and must be reloaded, not reported as broken.
          if (err instanceof ContactConflictError) {
            results[index] = { href, conflict: true }
          } else {
            results[index] = { href, error: err }
          }
        }
        completed++
        onProgress?.(completed, items.length)
      }
    })
    await Promise.all(workers)
    return results
  }

  /**
   * The outcome of moving one card, which has five shapes rather than two.
   *
   * `exists` is being asked to move a card to the book it is already in:
   * nothing was written, nothing was deleted, nothing is wrong, and the right
   * thing to tell the user is that the contact is already there.
   *
   * `inBoth` is the destination refusing the write because it already holds
   * that uid. It used to be reported as `exists` too, and the two are opposite
   * in the way that matters: the card is at the destination AND still at the
   * source, because nothing here deletes a source whose copy it did not write.
   * That is deliberate - the card over there may be an older version or a
   * different person sharing a uid, and deleting this one is the single
   * unrecoverable mistake available - but it leaves work for the user, and
   * saying "already there" told them the move was finished (#185).
   *
   * `copied` is the dangerous one: the card reached the destination and the
   * source would not go away. The user now has two, which is why the order is
   * what it is - the other order loses the card instead.
   */
  interface MoveResult {
    href: string
    toHref?: string
    exists?: boolean
    inBoth?: boolean
    copied?: boolean
    conflict?: boolean
    error?: unknown
  }

  /**
   * Move contacts to another address book, as a PUT at the destination
   * followed by a DELETE at the source.
   *
   * Not `MOVE`, which is the primitive this wants: go-webdav 0.7.0 answers 501
   * to MOVE and COPY on a CardDAV collection from a hardcoded branch
   * (`carddav/server.go:735-741`), so there is nothing to negotiate with. The
   * evidence is written up in #86.
   *
   * The order is the whole design. PUT first means a failure anywhere leaves
   * the card in both books, which is visible and can be undone by hand.
   * DELETE first would mean a failed PUT loses the card, and there is nothing
   * to undo it with: the server has already forgotten it, and the only copy
   * was in a browser tab.
   *
   * `If-None-Match: *` on the PUT so that a uid that already exists at the
   * destination is refused rather than overwritten, which is what `Overwrite:
   * F` would have asked MOVE for.
   *
   * The card is sent as it was received, not rebuilt from the parsed contact:
   * a move must not be a round trip through the parser and the builder, which
   * would quietly drop every property the app does not model.
   */
  async function moveContactsBatch(
    items: { href: string; uid: string; vcard: string; etag?: string }[],
    toBookUrl: string,
    onProgress?: (done: number, total: number) => void
  ): Promise<MoveResult[]> {
    const appToken = await getAppToken()
    const results: MoveResult[] = new Array(items.length)
    let completed = 0

    const CONCURRENCY = 10
    const queue = items.map((item, index) => ({ ...item, index }))
    const workers = Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length > 0) {
        const { href, uid, vcard, etag, index } = queue.shift()!
        results[index] = await moveOne(href, uid, vcard, etag, toBookUrl, appToken)
        completed++
        onProgress?.(completed, items.length)
      }
    })
    await Promise.all(workers)
    return results
  }

  /** One card: write it at the destination, then remove it from the source. */
  async function moveOne(
    href: string,
    uid: string,
    vcard: string,
    etag: string | undefined,
    toBookUrl: string,
    appToken: string
  ): Promise<MoveResult> {
    const toHref = contactHref(toBookUrl, uid)
    if (collectionHrefOf(href) === collectionHrefOf(toHref)) {
      // Moving a card to the book it is already in. Comparing the collections
      // and not the two hrefs: the resource name on the server is whatever
      // wrote the card, and a client that named the file something other than
      // the uid would make this look like a move to a different place and turn
      // into a PUT that 412s, which reads as a conflict it is not.
      return { href, toHref, exists: true }
    }

    let response: Response
    try {
      response = await fetch(toHref, {
        method: 'PUT',
        headers: {
          ...cardDAVHeaders(appToken),
          'Content-Type': 'text/vcard; charset=utf-8',
          'If-None-Match': '*'
        },
        body: vcard
      })
    } catch (err) {
      return { href, error: err }
    }

    // Not `exists`: that is the no-op above. This card is in two books now.
    if (response.status === 412) return { href, toHref, inBoth: true }
    if (!response.ok && response.status !== 201 && response.status !== 204) {
      evictTokenOnAuthFailure(response.status)
      return { href, error: davFailure('PUT', response, uid) }
    }

    try {
      await deleteContact(href, appToken, etag)
    } catch (err) {
      // The copy is already at the destination. Reported as `copied` rather
      // than as an error, because "it failed" would be wrong in the direction
      // that matters: there are two cards now, not none.
      if (err instanceof ContactConflictError) {
        return { href, toHref, copied: true, conflict: true }
      }
      return { href, toHref, copied: true, error: err }
    }

    return { href, toHref }
  }

  /**
   * Drop all cached app tokens (logout / user switch). Revocation is attempted
   * with the current bearer token if one is still available; the server rejects
   * tokens of other users, so failures are ignored.
   */
  function discardAppTokens(): void {
    const bearerToken = authStore.accessToken
    if (bearerToken) {
      for (const { token } of tokenCache.values()) revokeToken(token, bearerToken)
    }
    tokenCache.clear()
    addressBookStore.reset()
  }

  return {
    contacts: readonly(contacts),
    bookNames: readonly(bookNames),
    loading: readonly(loading),
    error: readonly(error),
    addressBooks: readonly(addressBookStore.addressBooks),
    defaultBook: readonly(addressBookStore.defaultBook),
    ContactConflictError,
    loadContacts,
    putContact,
    putContactsBatch,
    updateContactsBatch,
    updateContact,
    deleteContactEntry,
    deleteContactsBatch,
    moveContactsBatch,
    deleteAllContacts,
    listAddressBooks,
    createAddressBook,
    renameAddressBook,
    deleteAddressBook,
    setDefaultBook: addressBookStore.setDefaultBook,
    discardAppTokens
  }
}
