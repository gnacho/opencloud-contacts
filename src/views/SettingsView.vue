<template>
  <main class="st-view">
    <UpdateBanner />
    <header class="st-head">
      <h1 class="st-title">
        <oc-icon name="settings-3" size="large" />
        {{ $gettext('Settings') }}
      </h1>
      <oc-spinner v-if="settings.loading.value" size="small" />
    </header>

    <!-- The module ships disabled, so "not installed" is a normal answer and
         not a failure. An empty form would invite the user to configure
         delivery that nothing is going to perform. -->
    <p v-if="settings.available.value === false" class="st-off">
      {{
        $gettext(
          'Reminder delivery needs the relationship module, which this instance does not run.'
        )
      }}
    </p>

    <section
      v-else-if="settings.available.value !== null || settings.loading.value"
      class="st-card"
    >
      <h2 class="st-section">{{ $gettext('Reminder notifications') }}</h2>

      <p class="st-explain">
        {{
          $gettext(
            'Reminders are delivered by the server, so they arrive on days you do not open this app. They are published to an ntfy topic that you subscribe to from your phone.'
          )
        }}
      </p>

      <label class="st-field">
        <span class="st-field-label">{{ $gettext('ntfy topic') }}</span>
        <span class="st-row">
          <input
            v-model="draft"
            type="text"
            class="oc-text-input"
            autocomplete="off"
            spellcheck="false"
            :placeholder="$gettext('Empty means reminders are not delivered')"
            :aria-label="$gettext('ntfy topic')"
            :aria-invalid="invalid ? 'true' : undefined"
            :aria-describedby="invalid ? 'st-topic-error' : 'st-topic-hint'"
            @input="settings.touch"
            @keydown.enter.prevent="submit"
          />
          <oc-button appearance="raw" :disabled="!dirty || settings.saving.value" @click="submit">
            {{ $gettext('Save') }}
          </oc-button>
          <oc-button appearance="raw" @click="suggest">
            {{ $gettext('Generate') }}
          </oc-button>
        </span>
      </label>

      <!-- Said in the form rather than in a tooltip, because the consequence of
           getting it wrong is other people reading your reminders. -->
      <p id="st-topic-hint" class="st-hint">
        {{
          $gettext(
            'A topic is a password, not a name: anyone who knows it can read these notifications and send their own to you. Use Generate rather than something memorable.'
          )
        }}
      </p>

      <p v-if="settings.error.value" id="st-topic-error" class="st-error" role="alert">
        {{ errorMessage }}
      </p>
      <p v-else-if="settings.saved.value" class="st-ok" role="status">
        {{
          settings.topic.value
            ? $gettext('Saved. Subscribe to this topic in the ntfy app to receive reminders.')
            : $gettext('Saved. Reminders are no longer delivered.')
        }}
      </p>

      <!-- The server words the sentence under the label, so which language it
           does that in is a fact about the server and not about this screen.
           Shown because it is otherwise invisible until a notification lands
           on a phone days later (gnacho/ocapps#138). -->
      <p v-if="settings.topic.value" class="st-hint">
        {{ languageNotice }}
      </p>

      <!-- The payload carries the label and nothing else, so a label of
           "Birthday" produces a notification that says only "Birthday". Worth
           saying where delivery is switched on, not only where reminders are
           written. -->
      <p class="st-hint">
        {{
          $gettext(
            'A notification contains the text you wrote for the reminder. It does not include the contact it belongs to, because the server stores no names.'
          )
        }}
      </p>
    </section>

    <!-- Outside the section above on purpose: pairing a phone is about this
         account's credentials, not about the relationship module. The phone
         app degrades to a plain address book when the module is missing, the
         same way this app does, so an instance without it still has a reason
         to hand out a connection. -->
    <mobile-link />
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import UpdateBanner from '../components/UpdateBanner.vue'
import { InvalidTopicError, prmMessage } from '../utils/prm-error'

import { usePRMSettings, reminderLanguage } from '../composables/usePRMSettings'
import { isValidNtfyTopic, suggestNtfyTopic } from '../utils/prm-client'
import MobileLink from '../components/MobileLink.vue'

const { $gettext, interpolate, current } = useGettext()
const settings = usePRMSettings()

/**
 * The field is a draft rather than the stored value directly: typing must not
 * look like it has been saved, and a failed save must leave what the user
 * wrote on screen instead of reverting it.
 */
const draft = ref('')

watch(
  () => settings.topic.value,
  (next) => {
    draft.value = next
  }
)

const dirty = computed(() => draft.value.trim() !== settings.topic.value)
// The field is marked invalid only for a topic this app refused, not for a
// server rejection: aria-invalid on a 403 points at the wrong thing.
const invalid = computed(() => settings.error.value instanceof InvalidTopicError)
const errorMessage = computed(() => prmMessage(settings.error.value, $gettext))

/**
 * Which language the server will word the reminders in.
 *
 * Read off the server and not assumed from the app, because the two can
 * disagree: the language travels with each save, so somebody who switches the
 * app to English and never opens this screen again keeps receiving Spanish
 * reminders. Saying "English, the language of this app" there would be a
 * visible lie about a notification that is about to arrive in Spanish, so the
 * mismatch is named instead, and the fix is the button already on screen.
 *
 * "auto" is not shown as a third language: off-request the server resolves it
 * to English, so to the reader it *is* English, and that is what it says.
 */
function languageName(lang: string): string {
  return lang === 'es' ? $gettext('Spanish') : $gettext('English')
}

const languageNotice = computed(() => {
  // Compared as what the server will actually word, not as what is stored:
  // "auto" and "en" are two values and one sentence.
  const stored = settings.language.value === 'es' ? 'es' : 'en'
  const wouldSend = reminderLanguage(current) === 'es' ? 'es' : 'en'

  if (stored === wouldSend) {
    return interpolate(
      $gettext('Reminders are delivered in %{language}, the language of this app.'),
      { language: languageName(stored) }
    )
  }
  return interpolate(
    $gettext('Reminders are delivered in %{language}. Save to switch them to %{appLanguage}.'),
    { language: languageName(stored), appLanguage: languageName(wouldSend) }
  )
})

function submit() {
  void settings.save(draft.value)
}

function suggest() {
  draft.value = suggestNtfyTopic()
  settings.touch()
  // Not saved for them: a generated topic is useless until it is subscribed to
  // on the phone, and saving silently would start delivering to a topic nobody
  // is listening on.
}

onMounted(() => {
  void settings.load()
})

defineExpose({ draft, dirty, isValidNtfyTopic })
</script>

<style scoped>
.st-view {
  padding: var(--oc-space-medium);
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-medium);
}

.st-head {
  display: flex;
  align-items: center;
  gap: var(--oc-space-small);
}

.st-title {
  display: flex;
  align-items: center;
  gap: var(--oc-space-xsmall);
  margin: 0;
  font-size: var(--oc-font-size-large);
}

.st-card {
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-small);
  max-width: 40rem;
}

.st-section {
  margin: 0;
  font-size: var(--oc-font-size-medium);
}

.st-field {
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-xsmall);
}

.st-field-label {
  font-size: var(--oc-font-size-small);
  color: var(--oc-role-on-surface-variant);
}

.st-row {
  display: flex;
  align-items: center;
  gap: var(--oc-space-xsmall);
  flex-wrap: wrap;
}

.st-row .oc-text-input {
  flex: 1 1 18rem;
}

.st-off,
.st-explain,
.st-hint {
  margin: 0;
  font-size: var(--oc-font-size-small);
  color: var(--oc-role-on-surface-variant);
}

.st-error,
.st-ok {
  margin: 0;
  font-size: var(--oc-font-size-small);
}

.st-error {
  color: var(--oc-color-swatch-danger-default);
}

.st-ok {
  color: var(--oc-color-swatch-success-default);
}
</style>
