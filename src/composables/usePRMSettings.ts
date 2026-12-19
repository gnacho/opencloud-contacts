import { ref, readonly } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useAuthStore } from '@opencloud-eu/web-pkg'
import {
  createPRMClient,
  isValidNtfyTopic,
  PRMUnavailableError,
  type PRMClient
} from '../utils/prm-client'
import { InvalidTopicError } from '../utils/prm-error'
import type { PRMSettings } from '../types/prm'

/**
 * The settings that belong to the person using the app rather than to one of
 * their address books.
 *
 * There is one today and it decides whether reminders are delivered at all:
 * the backend engine publishes to an ntfy topic stored per user, with no
 * instance-wide fallback, so a user with no topic receives nothing. That makes
 * this screen the on switch for a feature that already works on the server.
 *
 * Unscoped on purpose. `usePRM` is keyed by book and contact and `useJournal`
 * by book; neither has anywhere to put a value that is not about either.
 */
/**
 * The language the backend should word reminders in, derived from the language
 * this app is running in (gnacho/ocapps#138).
 *
 * Deliberately not a second selector on the settings screen. The user already
 * chose a language for the app; asking again is how the two answers end up
 * disagreeing, and the one that would be wrong is the one they never see,
 * because it only shows up on a notification that arrives days later.
 *
 * Anything the backend cannot word a reminder in becomes `auto`, which it
 * resolves to English. That is honest rather than clever: a reader of the
 * German UI gets an English reminder, not a German sentence this project does
 * not have.
 */
export function reminderLanguage(appLocale: string): string {
  const tag = (appLocale || '').trim().toLowerCase().replace('_', '-')
  if (tag === 'es' || tag.startsWith('es-')) return 'es'
  if (tag === 'en' || tag.startsWith('en-')) return 'en'
  return 'auto'
}

export function usePRMSettings() {
  const authStore = useAuthStore()
  const { current } = useGettext()

  let client: PRMClient | null = null
  function api(): PRMClient {
    if (!client) {
      client = createPRMClient({
        origin: window.location.origin,
        getToken: () => authStore.accessToken
      })
    }
    return client
  }

  // null until the first answer: "unknown" is not "the module is missing", and
  // the form must not appear and then vanish on a instance that has no prm.
  const available = ref<boolean | null>(null)
  const loading = ref(false)
  const saving = ref(false)
  // Stored as thrown; `prmMessage` turns it into a sentence at display time.
  const error = ref<unknown>(null)
  // Set after a successful save and cleared on the next edit, so the user is
  // told the topic reached the server. Without it, saving a value that equals
  // what was already there looks like nothing happened.
  const saved = ref(false)

  const topic = ref('')
  // What the server says it will word reminders in. Read back rather than
  // assumed: a backend older than #138 ignores the field, and claiming on
  // screen that reminders are in Spanish when the server will send English is
  // worse than saying nothing.
  const language = ref('auto')

  async function guard<T>(op: () => Promise<T>): Promise<T | undefined> {
    try {
      const out = await op()
      available.value = true
      return out
    } catch (err) {
      if (err instanceof PRMUnavailableError) {
        available.value = false
        error.value = null
        return undefined
      }
      error.value = err
      return undefined
    }
  }

  /** Read the stored settings. An unset topic comes back as an empty string. */
  async function load(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      const out = await guard(() => api().settings())
      if (out) {
        topic.value = out.ntfy_topic ?? ''
        language.value = out.language ?? 'auto'
      }
    } finally {
      loading.value = false
    }
  }

  /**
   * Store the topic. Returns whether it was stored, so the caller does not
   * have to infer success from the absence of an error.
   *
   * The value is validated here as well as on the server. That is not
   * belt-and-braces for its own sake: an invalid topic is a typo the user can
   * fix in place, and a 400 three hundred milliseconds later reads as the app
   * being broken rather than as the field being wrong.
   */
  async function save(next: string): Promise<boolean> {
    const value = next.trim()
    if (!isValidNtfyTopic(value)) {
      error.value = new InvalidTopicError()
      saved.value = false
      return false
    }
    saving.value = true
    error.value = null
    saved.value = false
    try {
      // The language goes with every write, and not only when it changes.
      // This endpoint is a replacement and not a patch, so omitting the field
      // *clears* the stored language: saving a topic would silently undo it.
      const out = await guard(() =>
        api().saveSettings({ ntfy_topic: value, language: reminderLanguage(current) })
      )
      if (!out) return false
      // What the server echoes, not what was typed: trailing whitespace and
      // any future normalisation then show up in the field instead of leaving
      // the screen disagreeing with the stored value.
      topic.value = out.ntfy_topic ?? ''
      language.value = out.language ?? 'auto'
      saved.value = true
      return true
    } finally {
      saving.value = false
    }
  }

  /** Drop the "saved" notice, for when the field is edited again. */
  function touch(): void {
    saved.value = false
    if (error.value instanceof InvalidTopicError) error.value = null
  }

  return {
    available: readonly(available),
    loading: readonly(loading),
    saving: readonly(saving),
    error: readonly(error),
    saved: readonly(saved),
    topic,
    language: readonly(language),
    load,
    save,
    touch
  }
}

export type PRMSettingsStore = ReturnType<typeof usePRMSettings>
export type { PRMSettings }
