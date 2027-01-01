import { computed, ref } from 'vue'
import { createPRMClient, PRMUnavailableError } from '../utils/prm-client'

/**
 * Whether the relationship features are on, for this user, right now.
 *
 * Two switches decide it and they belong to two different people:
 *
 * - The administrator decides whether the ocapps `prm` module exists. That is
 *   not a setting this app can read; it is learnt by asking, and a `404` (or
 *   no token) means "not here". Until the first answer it is unknown, which is
 *   not the same as absent: the navigation must not flash the CRM entries in
 *   and out while the first request is in flight.
 * - The user decides whether they want it. A person who only wants an address
 *   book should get one, even on a server that has the module. Their choice is
 *   a preference of this browser, kept in `localStorage`, and turning it off
 *   hides the features without deleting anything on the server.
 *
 * The state is module level, like the contact store, so the navigation (built
 * once in `index.ts`), the views and the panel all read the same answer.
 */

export const CRM_PREFERENCE_KEY = 'opencloud-contacts.crm-enabled'
export const CRM_MODULES_KEY = 'opencloud-contacts.crm-modules'
export const CRM_STALE_KEY = 'opencloud-contacts.crm-stale-days'

/** The silences the settings offer, in days. */
export const STALE_CHOICES = [30, 60, 90, 180] as const
const STALE_DEFAULT = 90

function readStale(): number {
  try {
    const n = Number(localStorage.getItem(CRM_STALE_KEY))
    return (STALE_CHOICES as readonly number[]).includes(n) ? n : STALE_DEFAULT
  } catch {
    return STALE_DEFAULT
  }
}

/** The parts of the contact page a user can hide. Activity, dates and tasks
 *  are the CRM itself and cannot be hidden on their own. */
export const CRM_MODULES = ['relationships', 'events', 'pets', 'belongings'] as const
export type CRMModule = (typeof CRM_MODULES)[number]

function readPreference(): boolean {
  try {
    return localStorage.getItem(CRM_PREFERENCE_KEY) !== 'false'
  } catch {
    // Storage blocked (private mode, a sandboxed frame): the default is on,
    // because the server-side switch is the one that really decides.
    return true
  }
}

function readModules(): Record<CRMModule, boolean> {
  const all = Object.fromEntries(CRM_MODULES.map((m) => [m, true])) as Record<CRMModule, boolean>
  try {
    const raw = localStorage.getItem(CRM_MODULES_KEY)
    if (!raw) return all
    const parsed = JSON.parse(raw) as Record<string, unknown>
    for (const m of CRM_MODULES) {
      if (parsed[m] === false) all[m] = false
    }
  } catch {
    // A corrupt value is a preference nobody can read: fall back to all on.
  }
  return all
}

const available = ref<boolean | null>(null)
const userEnabled = ref<boolean>(readPreference())
const modules = ref<Record<CRMModule, boolean>>(readModules())
/** After how many days without an interaction someone shows as "not heard from". */
const staleDays = ref<number>(readStale())
let probing: Promise<void> | null = null

/** On: the module answered and the user has not switched it off. */
const enabled = computed(() => available.value === true && userEnabled.value)

/**
 * Not known to be off. The contact panel renders while the first answer is in
 * flight (and then disappears on a 404), which is what it always did; the
 * navigation waits for `enabled` instead.
 */
const maybeEnabled = computed(() => available.value !== false && userEnabled.value)

/** Record what a request to the module just learnt. Called by every
 *  composable that talks to it, so the first answer anywhere settles it. */
export function reportCRMAvailability(value: boolean): void {
  available.value = value
}

export function useCRM() {
  /**
   * Ask the module once whether it is there, for views that need the answer
   * before any contact has been opened (the navigation, the home page). A
   * failure other than "not there" leaves the state unknown rather than
   * declaring the module absent on a network blip.
   */
  function probe(book: string, getToken: () => string | null | undefined): Promise<void> {
    if (available.value !== null || !book) return Promise.resolve()
    if (probing) return probing
    const client = createPRMClient({ origin: window.location.origin, getToken })
    probing = client
      .summary(book)
      .then(() => reportCRMAvailability(true))
      .catch((err: unknown) => {
        if (err instanceof PRMUnavailableError && err.reason === 'module')
          reportCRMAvailability(false)
      })
      .finally(() => {
        probing = null
      })
    return probing
  }

  function setUserEnabled(value: boolean): void {
    userEnabled.value = value
    try {
      localStorage.setItem(CRM_PREFERENCE_KEY, value ? 'true' : 'false')
    } catch {
      // The choice still holds for this page; it just will not survive a reload.
    }
  }

  function setModule(module: CRMModule, value: boolean): void {
    modules.value = { ...modules.value, [module]: value }
    try {
      localStorage.setItem(CRM_MODULES_KEY, JSON.stringify(modules.value))
    } catch {
      // As above: kept for this page only.
    }
  }

  function setStaleDays(days: number): void {
    if (!(STALE_CHOICES as readonly number[]).includes(days)) return
    staleDays.value = days
    try {
      localStorage.setItem(CRM_STALE_KEY, String(days))
    } catch {
      // Kept for this page only.
    }
  }

  return {
    available,
    userEnabled,
    enabled,
    maybeEnabled,
    modules,
    staleDays,
    probe,
    setUserEnabled,
    setModule,
    setStaleDays
  }
}

/** Test seam: back to the state of a fresh page. */
export function resetCRMForTests(): void {
  available.value = null
  userEnabled.value = readPreference()
  modules.value = readModules()
  staleDays.value = readStale()
  probing = null
}
