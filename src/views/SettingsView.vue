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

    <!-- Whether this user wants the relationship features at all. The switch is
         always shown: the answer it gives ("not on this server") is a setting
         the person cannot change, and it is better shown than discovered. -->
    <section class="settings-card">
      <div class="settings-switch-row">
        <div class="settings-switch-text">
          <h2 class="settings-h2">{{ $gettext('Relationship management (CRM)') }}</h2>
          <p class="settings-muted">
            {{
              $gettext(
                'Adds the history of each contact: interactions, notes, dates and reminders, tasks, relationships, life events, pets, gifts and debts. Your vCards are not changed and keep syncing with every CardDAV client.'
              )
            }}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          class="settings-switch"
          :class="{ 'settings-switch--on': crm.enabled.value }"
          :aria-checked="crm.enabled.value"
          :aria-label="$gettext('Relationship management (CRM)')"
          :disabled="crm.available.value !== true"
          @click="crm.setUserEnabled(!crm.userEnabled.value)"
        >
          <span class="settings-knob" />
        </button>
      </div>
      <p v-if="crm.available.value === false" class="settings-note">
        <strong>{{ $gettext('Not available on this server.') }}</strong>
        {{
          $gettext(
            'An administrator has to enable the prm module of ocapps. Until then, Contacts works as an address book.'
          )
        }}
      </p>
      <p v-else-if="crm.available.value === null" class="settings-note">
        {{ $gettext('Checking whether the server offers it…') }}
      </p>
      <p v-else-if="!crm.userEnabled.value" class="settings-note">
        {{
          $gettext(
            'Off for you only: nothing is deleted, and everything comes back when you switch it on again.'
          )
        }}
      </p>
    </section>

    <template v-if="crm.enabled.value">
      <section class="settings-card">
        <h2 class="settings-h2">{{ $gettext('Sections of the contact page') }}</h2>
        <p class="settings-muted">
          {{ $gettext('Activity, dates and reminders are always there.') }}
        </p>
        <label v-for="m in moduleRows" :key="m.id" class="settings-check">
          <input
            type="checkbox"
            :checked="crm.modules.value[m.id]"
            @change="crm.setModule(m.id, ($event.target as HTMLInputElement).checked)"
          />
          <span>
            <span class="settings-check-label">{{ m.label }}</span>
            <span class="settings-muted settings-check-hint">{{ m.hint }}</span>
          </span>
        </label>
      </section>

      <section class="settings-card">
        <h2 class="settings-h2">{{ $gettext('Dashboard') }}</h2>
        <label class="settings-inline">
          <span>{{ $gettext('Suggest getting in touch after') }}</span>
          <select
            class="oc-text-input settings-select"
            :value="crm.staleDays.value"
            @change="crm.setStaleDays(Number(($event.target as HTMLSelectElement).value))"
          >
            <option v-for="d in STALE_CHOICES" :key="d" :value="d">
              {{ $gettext('%{n} days', { n: String(d) }) }}
            </option>
          </select>
        </label>
      </section>
    </template>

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
import { STALE_CHOICES, useCRM, type CRMModule } from '../composables/useCRM'
import { useCRMBook } from '../composables/useCRMBook'
import MobileLink from '../components/MobileLink.vue'

const { $gettext, interpolate, current } = useGettext()
const settings = usePRMSettings()
const crm = useCRM()
const { ready } = useCRMBook()

/**
 * The sections of the contact page a user can hide, with a hint for each.
 * Activity, dates and reminders are the CRM itself and cannot be hidden.
 */
const moduleRows = computed<Array<{ id: CRMModule; label: string; hint: string }>>(() => [
  {
    id: 'relationships',
    label: $gettext('Relationships'),
    hint: $gettext('Family, partner, friends and colleagues, with the family tree')
  },
  {
    id: 'events',
    label: $gettext('Life events'),
    hint: $gettext('Moves, jobs, births… shared between the people who were there')
  },
  { id: 'pets', label: $gettext('Pets'), hint: $gettext('Species, breed, age and notes') },
  {
    id: 'belongings',
    label: $gettext('Gifts and debts'),
    hint: $gettext('Gift ideas and debts in either direction, per currency')
  }
])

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
  // The CRM switch can only be offered once it is known whether the module
  // exists, which is what the book-wide pages use `ready` for.
  void ready()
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
  color: var(--oc-role-error);
}

.st-ok {
  color: var(--oc-color-swatch-success-default);
}

.settings-card {
  padding: 1.1rem 1.25rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.75rem;
}

.settings-h2 {
  margin: 0 0 0.25rem;
  font-size: 1rem;
  font-weight: 700;
}

.settings-muted {
  margin: 0;
  font-size: 0.88rem;
  color: var(--oc-role-on-surface-variant);
}

.settings-switch-row {
  display: flex;
  gap: 1rem;
  align-items: flex-start;
}

.settings-switch-text {
  flex: 1;
}

.settings-switch {
  position: relative;
  flex: none;
  width: 3rem;
  height: 1.75rem;
  border: 0;
  border-radius: 999px;
  background: var(--oc-role-outline-variant);
  cursor: pointer;
}

.settings-switch:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.settings-switch--on {
  background: var(--oc-role-primary);
}

.settings-knob {
  position: absolute;
  top: 0.2rem;
  left: 0.2rem;
  width: 1.35rem;
  height: 1.35rem;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  transition: left 0.15s ease;
}

.settings-switch--on .settings-knob {
  left: 1.45rem;
}

@media (prefers-reduced-motion: reduce) {
  .settings-knob {
    transition: none;
  }
}

.settings-note {
  margin: 0.75rem 0 0;
  padding: 0.6rem 0.8rem;
  border-radius: 0.5rem;
  background: var(--oc-role-surface-container-high);
  font-size: 0.88rem;
}

.settings-check {
  display: flex;
  gap: 0.75rem;
  align-items: flex-start;
  padding: 0.6rem 0;
  border-top: 1px solid var(--oc-role-outline-variant);
  cursor: pointer;
}

.settings-check:first-of-type {
  margin-top: 0.5rem;
}

.settings-check-label {
  display: block;
  font-weight: 600;
}

.settings-check-hint {
  display: block;
}

.settings-inline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.settings-select {
  max-width: 10rem;
}
</style>
