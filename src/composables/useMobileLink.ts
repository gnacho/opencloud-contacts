import { ref, readonly } from 'vue'
import { useAuthStore, useUserStore } from '@opencloud-eu/web-pkg'
import { collectionPathOf } from '../utils/prm-client'
import { davFailure, NoAddressBookError } from '../utils/carddav-error'
import {
  encodeConnectionCode,
  isSecureServer,
  PHONE_TOKEN_EXPIRY,
  PHONE_TOKEN_LABEL
} from '../utils/mobile-link'
import { useCardDAV } from './useCardDAV'

/**
 * Pairing the phone app with this account.
 *
 * Two things happen here and they are both about one credential. Creating a
 * connection mints an app token labelled for the phone and renders it into a
 * code; listing the pairings reads back which of those tokens exist, so they
 * can be revoked from the same screen that handed them out.
 *
 * The code never leaves this module's memory. Not `localStorage`, not the URL,
 * not a store that survives the route: it is an account-wide password, and the
 * screen that shows it is the only place it needs to exist. Leaving the page
 * forgets it, which is correct - the token is still valid and still listed, so
 * nothing is lost except the one copy that could be read off a screen.
 *
 * The token is **not** revoked on leaving, unlike the hourly CardDAV ones. A
 * phone that was paired keeps working, which is the entire point.
 */

/** A token this account has handed to a phone, as the server lists it. */
export interface PairedPhone {
  /** The id `DELETE /auth-app/tokens?token=` takes. The listing endpoint
   *  returns ids rather than usable tokens, which is why revoking works from
   *  here and showing a code again does not. */
  id: string
  /** ISO-8601, as the server reported them. */
  created: string
  expires: string
  /** A token past its expiry is still listed: the phone it is on has already
   *  stopped syncing, so it is shown as what it is rather than hidden. */
  expired: boolean
}

interface ServerToken {
  token: string
  label: string
  created_date: string
  expiration_date: string
}

export function useMobileLink() {
  const authStore = useAuthStore()
  const userStore = useUserStore()
  const cardDAV = useCardDAV()

  const loading = ref(false)
  const creating = ref(false)
  const revoking = ref<string | null>(null)
  /** Stored as thrown; `cardDAVMessage` turns it into a sentence at display
   *  time, the same way every other failure of this app is worded. */
  const error = ref<unknown>(null)

  /** The code on screen, or null when there is none to show. */
  const code = ref<string | null>(null)
  /** When the token behind the code on screen expires, as the server said. */
  const expiresAt = ref<string | null>(null)
  /** How many address books the code carries, for a screen that says so. */
  const bookCount = ref(0)
  /**
   * The id of the token behind the code on screen, matched back from the
   * listing. The creation endpoint answers with the token value and not with
   * its id, so without this the one credential the user can see would be the
   * only one they could not revoke.
   */
  const codeId = ref<string | null>(null)

  const paired = ref<PairedPhone[]>([])

  /** Whether the phone will accept a code for this origin at all. */
  const secure = isSecureServer(window.location.origin)

  /**
   * The login Basic auth accepts.
   *
   * Resolved exactly as `useCardDAV` resolves it for its own requests, because
   * it is the same credential pair: the account UUID is answered with a 401, so
   * a code built with it looks like a wrong password on the phone.
   */
  function login(): string {
    const user = userStore.user
    return user?.onPremisesSamAccountName || user?.id || ''
  }

  function bearer(): string {
    const token = authStore.accessToken
    if (!token) throw new Error('No access token available')
    return token
  }

  /** Every app token of this account that was minted for a phone. */
  async function fetchPhoneTokens(): Promise<ServerToken[]> {
    const response = await fetch('/auth-app/tokens', {
      headers: { Authorization: `Bearer ${bearer()}` }
    })
    if (!response.ok) throw davFailure('App token listing', response)
    const tokens = (await response.json()) as ServerToken[]
    return tokens.filter((t) => t.label === PHONE_TOKEN_LABEL)
  }

  function describe(token: ServerToken, now: number): PairedPhone {
    const expires = token.expiration_date ?? ''
    const at = Date.parse(expires)
    return {
      id: token.token,
      created: token.created_date ?? '',
      expires,
      // An unparseable or absent expiry is not treated as expired: a server
      // that does not report one issues tokens that do not expire, and showing
      // a working phone as dead is the worse of the two mistakes.
      expired: Number.isFinite(at) ? at <= now : false
    }
  }

  /** Newest first, which is the one the user just created and the one they are
   *  most likely looking for. */
  function adopt(tokens: ServerToken[]): void {
    const now = Date.now()
    paired.value = tokens
      .map((t) => describe(t, now))
      .sort((a, b) => b.created.localeCompare(a.created))
  }

  /** Read back which phones are paired. */
  async function load(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      adopt(await fetchPhoneTokens())
    } catch (err) {
      error.value = err
    } finally {
      loading.value = false
    }
  }

  /**
   * Mint a token for a phone and render the code for it.
   *
   * Returns whether there is now a code on screen, so the caller does not have
   * to infer it from the absence of an error.
   */
  async function create(): Promise<boolean> {
    creating.value = true
    error.value = null
    try {
      // The books first: a code minted before discovering there are none would
      // leave a live token on the account for a code that cannot be used.
      const books = (await cardDAV.listAddressBooks())
        .map((book) => collectionPathOf(book.href))
        .filter(Boolean)
      if (!books.length) throw new NoAddressBookError()

      const response = await fetch(
        `/auth-app/tokens?expiry=${PHONE_TOKEN_EXPIRY}&label=${PHONE_TOKEN_LABEL}`,
        { method: 'POST', headers: { Authorization: `Bearer ${bearer()}` } }
      )
      if (!response.ok) throw davFailure('App token request', response)
      const minted = (await response.json()) as Partial<ServerToken>
      if (!minted.token) throw new Error('App token response carried no token')

      code.value = encodeConnectionCode({
        // The origin the app is being served from, not a configured address: a
        // code for a hostname this page is not on is a code that reaches a
        // server this token is not valid against.
        server: window.location.origin,
        user: login(),
        token: minted.token,
        books,
        expires: minted.expiration_date
      })
      expiresAt.value = minted.expiration_date ?? null
      bookCount.value = books.length

      // Match the new token back to its id, by the creation instant the server
      // reported for it, so the code on screen can also be revoked.
      const created = minted.created_date
      const tokens = await fetchPhoneTokens()
      adopt(tokens)
      codeId.value = created
        ? (tokens.find((t) => t.created_date === created)?.token ?? null)
        : null

      return true
    } catch (err) {
      error.value = err
      return false
    } finally {
      creating.value = false
    }
  }

  /**
   * Revoke one pairing. The phone it is on stops syncing at its next request,
   * which is what a lost phone needs and what a photographed screen needs too.
   */
  async function revoke(id: string): Promise<boolean> {
    revoking.value = id
    error.value = null
    try {
      const response = await fetch(`/auth-app/tokens?token=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${bearer()}` }
      })
      if (!response.ok) throw davFailure('App token revocation', response)
      // The code on screen is this token: showing it any longer would be
      // offering a credential that no longer works.
      if (codeId.value === id) forget()
      paired.value = paired.value.filter((phone) => phone.id !== id)
      return true
    } catch (err) {
      error.value = err
      return false
    } finally {
      revoking.value = null
    }
  }

  /** Drop the code from the screen and from memory. The token stays valid:
   *  this is for the user who has finished scanning, not for a mistake. */
  function forget(): void {
    code.value = null
    expiresAt.value = null
    bookCount.value = 0
    codeId.value = null
  }

  return {
    secure,
    loading: readonly(loading),
    creating: readonly(creating),
    revoking: readonly(revoking),
    error: readonly(error),
    code: readonly(code),
    expiresAt: readonly(expiresAt),
    bookCount: readonly(bookCount),
    codeId: readonly(codeId),
    paired: readonly(paired),
    load,
    create,
    revoke,
    forget
  }
}

export type MobileLinkStore = ReturnType<typeof useMobileLink>
