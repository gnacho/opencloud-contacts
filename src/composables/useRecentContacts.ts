import { ref } from 'vue'

/**
 * The contacts opened most recently in this browser, newest first, for the
 * "Recently viewed" list on the home page.
 *
 * Only UIDs are kept, never names: a name read back from storage would be
 * stale the moment the card is renamed in another client, and the store
 * already has the current one.
 */

export const RECENT_KEY = 'opencloud-contacts.recent'
export const RECENT_MAX = 8

function read(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

const recent = ref<string[]>(read())

/** The list after `uid` was opened: moved to the front, capped, no duplicates. */
export function pushRecent(list: string[], uid: string, max = RECENT_MAX): string[] {
  if (!uid) return list
  return [uid, ...list.filter((x) => x !== uid)].slice(0, max)
}

export function useRecentContacts() {
  function touch(uid: string): void {
    recent.value = pushRecent(recent.value, uid)
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recent.value))
    } catch {
      // Kept for this page only.
    }
  }
  return { recent, touch }
}
