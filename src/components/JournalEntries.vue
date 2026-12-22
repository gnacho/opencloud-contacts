<template>
  <div class="jr-entries">
    <form class="jr-form" @submit.prevent="submit">
      <div class="jr-form-row">
        <label class="jr-field">
          <span class="jr-field-label">{{ $gettext('Day') }}</span>
          <input
            v-model="form.date"
            type="date"
            required
            class="oc-text-input"
            :aria-label="$gettext('Day')"
          />
        </label>
        <input
          v-model="form.title"
          type="text"
          class="oc-text-input jr-grow"
          :placeholder="$gettext('Title (optional)')"
          :aria-label="$gettext('Title')"
        />
      </div>

      <!-- Five buttons in order, best to worst, so the row reads as a scale.
           None of them is preselected: an entry written without a mood is not
           an "ok" day, it is a day nobody rated. -->
      <div class="jr-moods" role="group" :aria-label="$gettext('How the day went')">
        <button
          v-for="m in moods"
          :key="m"
          type="button"
          class="jr-mood"
          :class="{ 'jr-mood--on': form.mood === m }"
          :aria-pressed="form.mood === m"
          :aria-label="moodLabel(m, $gettext)"
          :title="moodLabel(m, $gettext)"
          @click="form.mood = form.mood === m ? '' : m"
        >
          <span aria-hidden="true">{{ moodEmoji(m) }}</span>
        </button>
        <oc-button
          v-if="form.mood"
          type="button"
          appearance="raw"
          class="jr-mood-clear"
          @click="form.mood = ''"
        >
          {{ $gettext('No mood') }}
        </oc-button>
      </div>

      <textarea
        v-model="form.body"
        rows="4"
        class="oc-textarea"
        :placeholder="$gettext('What happened today')"
        :aria-label="$gettext('What happened today')"
      />

      <div class="jr-mentions">
        <span class="jr-field-label">{{ $gettext('Mentions') }}</span>
        <ul v-if="form.mentions.length" class="jr-mention-list">
          <li v-for="(uid, i) in form.mentions" :key="uid" class="jr-mention">
            {{ nameOf(uid) }}
            <!-- Explicitly not a submit: a button inside a form submits it
                 by default, so removing a mention would file the entry. -->
            <oc-button
              type="button"
              appearance="raw"
              :aria-label="$gettext('Remove the mention')"
              @click="form.mentions.splice(i, 1)"
            >
              <oc-icon name="close" size="small" />
            </oc-button>
          </li>
        </ul>
        <select
          v-model="pick"
          class="oc-text-input"
          :aria-label="$gettext('Mention a contact')"
          @change="addMention"
        >
          <option value="">{{ $gettext('Mention a contact') }}</option>
          <option v-for="c in candidates" :key="c.uid" :value="c.uid">
            {{ c.displayName }}
          </option>
        </select>
      </div>

      <div class="jr-actions">
        <oc-button type="submit" appearance="filled" :disabled="busy || !form.date">
          {{ editingId !== null ? $gettext('Save') : $gettext('Add entry') }}
        </oc-button>
        <oc-button v-if="editingId !== null" type="button" appearance="raw" @click="cancel">
          {{ $gettext('Cancel') }}
        </oc-button>
      </div>
      <p v-if="formError" class="jr-error">{{ formError }}</p>
    </form>

    <p v-if="!entries.length" class="jr-empty">{{ $gettext('No entries yet.') }}</p>

    <ul v-else class="jr-list">
      <li v-for="entry in entries" :key="entry.id" class="jr-entry">
        <div class="jr-entry-head">
          <span v-if="entry.mood" class="jr-entry-mood" :title="moodLabel(entry.mood, $gettext)">
            <span aria-hidden="true">{{ moodEmoji(entry.mood) }}</span>
            <span class="jr-sr">{{ moodLabel(entry.mood, $gettext) }}</span>
          </span>
          <span class="jr-entry-date">{{ dayLabel(entry) }}</span>
          <span v-if="entry.title" class="jr-entry-title">{{ entry.title }}</span>
          <div class="jr-spacer" />
          <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(entry)">
            <oc-icon name="edit" size="small" />
          </oc-button>
          <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(entry)">
            <oc-icon name="delete-bin" size="small" />
          </oc-button>
        </div>
        <p v-if="entry.body" class="jr-entry-body">{{ entry.body }}</p>
        <ul v-if="entry.mentions.length" class="jr-mention-list">
          <li v-for="uid in entry.mentions" :key="uid" class="jr-mention">
            <oc-button appearance="raw" @click="emit('navigate', uid)">
              {{ nameOf(uid) }}
            </oc-button>
          </li>
        </ul>
      </li>
    </ul>
    <confirm-dialog
      v-if="confirmation"
      :confirmation="confirmation"
      @confirm="acceptConfirm"
      @cancel="declineConfirm"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useConfirm } from '../composables/useConfirm'
import ConfirmDialog from './ConfirmDialog.vue'

import { MOODS, moodEmoji, moodLabel } from '../utils/event-labels'
import { dayToInput, todayInput } from '../utils/prm-format'
import type { JournalInput, Mood, PRMJournalEntry } from '../types/prm'

const props = withDefaults(
  defineProps<{
    entries: PRMJournalEntry[]
    /** Contacts of this address book, to turn stored UIDs into names. */
    contacts?: Array<{ uid: string; displayName: string }>
    busy?: boolean
    /**
     * Write the entry, answering whether it reached the server.
     *
     * A prop and not an event because the answer is the point: `emit` cannot
     * carry one back, and this form used to clear itself on submit without
     * one. The entry here is the only place in the app where somebody writes
     * at length, there is no other copy of that text, and a write can fail
     * with the server unreachable - so emptying the form before knowing threw
     * away a page of writing and said nothing about it.
     */
    save: (input: JournalInput) => Promise<boolean>
    /** Same contract as `save`, for an entry that already exists. */
    update: (id: number, input: JournalInput) => Promise<boolean>
  }>(),
  { contacts: () => [], busy: false }
)

const emit = defineEmits<{
  remove: [id: number]
  navigate: [uid: string]
}>()

const { $gettext, current: locale } = useGettext()
const {
  pending: confirmation,
  ask: askConfirm,
  accept: acceptConfirm,
  decline: declineConfirm
} = useConfirm()

const moods = MOODS
const editingId = ref<number | null>(null)
const formError = ref('')
const pick = ref('')

const form = reactive({
  date: todayInput(),
  title: '',
  body: '',
  mood: '' as Mood | '',
  mentions: [] as string[]
})

const byUid = computed(() => new Map(props.contacts.map((c) => [c.uid, c.displayName])))

function nameOf(uid: string): string {
  // A mention whose contact is not on hand still has to be readable: the UID is
  // the honest fallback, and dropping it would quietly rewrite what was
  // written.
  return byUid.value.get(uid) ?? uid
}

const candidates = computed(() => {
  const taken = new Set(form.mentions)
  return [...props.contacts]
    .filter((c) => !taken.has(c.uid))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, locale))
})

function dayLabel(entry: PRMJournalEntry): string {
  // Midday UTC keeps the parts intact in every timezone the viewer may be in.
  const sample = new Date(Date.UTC(entry.date.year, entry.date.month - 1, entry.date.day, 12))
  return sample.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
    timeZone: 'UTC'
  })
}

function addMention() {
  if (!pick.value) return
  form.mentions.push(pick.value)
  pick.value = ''
}

function startEdit(entry: PRMJournalEntry) {
  editingId.value = entry.id
  form.date = dayToInput(entry.date.year, entry.date.month, entry.date.day)
  form.title = entry.title ?? ''
  form.body = entry.body ?? ''
  form.mood = (entry.mood ?? '') as Mood | ''
  form.mentions = [...entry.mentions]
  formError.value = ''
}

function cancel() {
  editingId.value = null
  form.date = todayInput()
  form.title = ''
  form.body = ''
  form.mood = ''
  form.mentions = []
  pick.value = ''
  formError.value = ''
}

async function submit() {
  const parts = form.date.split('-').map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n === 0)) {
    formError.value = $gettext('An entry needs the day it is about.')
    return
  }
  if (!form.title.trim() && !form.body.trim()) {
    // An entry with a date and nothing else says nothing, and the backend takes
    // it, so the guard belongs here.
    formError.value = $gettext('Write a title or something in the entry.')
    return
  }

  const input: JournalInput = {
    date: { year: parts[0], month: parts[1], day: parts[2] },
    title: form.title.trim(),
    body: form.body.trim(),
    mood: form.mood,
    mentions: [...form.mentions]
  }
  const landed =
    editingId.value !== null ? await props.update(editingId.value, input) : await props.save(input)
  // Only a write that got through may empty the form. When it did not, the
  // text stays exactly as it was typed and the view says why above it, so the
  // next attempt is one button press rather than writing the entry again.
  if (landed) cancel()
}

async function remove(entry: PRMJournalEntry) {
  const what = entry.title || dayLabel(entry)
  if (!(await askConfirm($gettext('Delete the entry "%{what}"?', { what })))) return
  emit('remove', entry.id)
}
</script>

<style scoped>
.jr-entries {
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-medium);
}

.jr-form {
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-xsmall);
}

.jr-form-row {
  display: flex;
  gap: var(--oc-space-xsmall);
  align-items: flex-end;
  flex-wrap: wrap;
}

.jr-grow {
  flex: 1 1 12rem;
}

.jr-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.jr-field-label {
  font-size: var(--oc-font-size-xsmall);
  color: var(--oc-role-on-surface-variant);
}

.jr-moods {
  display: flex;
  gap: var(--oc-space-xsmall);
  align-items: center;
}

.jr-mood {
  background: none;
  border: 1px solid transparent;
  border-radius: 50%;
  cursor: pointer;
  font-size: 1.4rem;
  line-height: 1;
  padding: 4px;
  filter: grayscale(1);
  opacity: 0.6;
}

.jr-mood--on {
  border-color: var(--oc-role-primary);
  filter: none;
  opacity: 1;
}

.jr-mentions {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.jr-mention-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--oc-space-xsmall);
}

.jr-mention {
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: var(--oc-font-size-small);
}

.jr-actions {
  display: flex;
  gap: var(--oc-space-xsmall);
}

.jr-error {
  margin: 0;
  color: var(--oc-role-error);
  font-size: var(--oc-font-size-small);
}

.jr-empty {
  color: var(--oc-role-on-surface-variant);
  font-size: var(--oc-font-size-small);
}

.jr-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-medium);
}

.jr-entry {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.jr-entry-head {
  display: flex;
  align-items: center;
  gap: var(--oc-space-xsmall);
}

.jr-entry-mood {
  font-size: 1.1rem;
}

.jr-entry-date {
  font-weight: 600;
}

.jr-entry-title {
  color: var(--oc-role-on-surface-variant);
}

.jr-entry-body {
  margin: 0;
  white-space: pre-wrap;
}

.jr-spacer {
  flex: 1 1 auto;
}

.jr-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}
</style>
