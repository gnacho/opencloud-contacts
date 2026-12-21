<template>
  <div class="prm-dates">
    <form class="prm-date-form" @submit.prevent="submit">
      <input
        v-model="form.label"
        type="text"
        class="oc-text-input prm-grow"
        :placeholder="$gettext('What is the date about? e.g. wedding anniversary')"
      />
      <select v-model="form.kind" class="oc-text-input prm-kind" :aria-label="$gettext('Kind')">
        <option value="birthday">{{ $gettext('Birthday') }}</option>
        <option value="anniversary">{{ $gettext('Anniversary') }}</option>
        <option value="deceased">{{ $gettext('Passed away') }}</option>
        <option value="custom">{{ $gettext('Other') }}</option>
      </select>
      <input
        v-model="form.date"
        type="date"
        class="oc-text-input prm-day"
        :aria-label="$gettext('Date')"
      />
      <label class="prm-check">
        <input v-model="form.unknownYear" type="checkbox" />
        {{ $gettext('Year unknown') }}
      </label>
      <oc-button type="submit" appearance="filled" :disabled="!canSubmit || busy">
        {{ editingId ? $gettext('Save') : $gettext('Add date') }}
      </oc-button>
      <oc-button v-if="editingId" appearance="raw" @click="cancel">{{
        $gettext('Cancel')
      }}</oc-button>
    </form>

    <!-- A birthday already in the vCard is offered instead of asking the user
         to retype something the contact card already knows. -->
    <p v-if="suggestion" class="prm-suggestion">
      {{
        $gettext('This contact has a birthday on their card: %{date}.', { date: suggestionLabel })
      }}
      <oc-button appearance="raw" @click="useSuggestion">{{ $gettext('Track it here') }}</oc-button>
    </p>

    <p v-if="!dates.length" class="prm-empty">{{ $gettext('No important dates yet.') }}</p>

    <ul v-else class="prm-list">
      <li v-for="date in sorted" :key="date.id" class="prm-date">
        <oc-icon :name="iconFor(date.kind)" size="small" class="prm-date-icon" />
        <div class="prm-date-main">
          <span class="prm-date-label">{{ date.label }}</span>
          <span class="prm-date-when">
            {{ formatCivilDate(date.year, date.month, date.day, locale) }}
            <template v-if="ageLabel(date)"> · {{ ageLabel(date) }}</template>
          </span>
        </div>
        <span class="prm-date-countdown">{{ countdown(date) }}</span>
        <oc-button
          appearance="raw"
          :aria-label="$gettext('Remind me')"
          @click="emit('remind', date)"
        >
          <oc-icon name="alarm" size="small" />
        </oc-button>
        <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(date)">
          <oc-icon name="edit" size="small" />
        </oc-button>
        <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(date)">
          <oc-icon name="delete-bin" size="small" />
        </oc-button>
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
import { ref, reactive, computed } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useConfirm } from '../composables/useConfirm'
import ConfirmDialog from './ConfirmDialog.vue'
import {
  ageOn,
  civilFromVCardDate,
  formatCivilDate,
  nextOccurrence,
  daysUntil,
  parseCivilInput
} from '../utils/prm-format'
import type { DateInput, DateKind, PRMDate } from '../types/prm'

const props = defineProps<{
  dates: PRMDate[]
  /** Raw vCard BDAY of the contact, offered as a shortcut when it is not tracked yet. */
  birthday?: string
  busy?: boolean
}>()

const emit = defineEmits<{
  add: [input: DateInput]
  edit: [id: number, input: DateInput]
  remove: [id: number]
  /** Ask the parent to open the reminder form prefilled from this date. */
  remind: [date: PRMDate]
}>()

const { $gettext, $ngettext, current: locale } = useGettext()
const {
  pending: confirmation,
  ask: askConfirm,
  accept: acceptConfirm,
  decline: declineConfirm
} = useConfirm()

const editingId = ref<number | null>(null)
const form = reactive({ label: '', kind: 'birthday' as DateKind, date: '', unknownYear: false })

const canSubmit = computed(() => Boolean(form.label.trim() && parseCivilInput(form.date)))

/** Soonest first, by the next time the date comes round. */
const sorted = computed(() => {
  const today = Math.floor(Date.now() / 1000)
  return [...props.dates].sort(
    (a, b) => nextOccurrence(a.month, a.day, today) - nextOccurrence(b.month, b.day, today)
  )
})

/** The vCard birthday, only while no birthday is tracked here yet. */
const suggestion = computed(() => {
  if (props.dates.some((d) => d.kind === 'birthday')) return null
  return civilFromVCardDate(props.birthday)
})

const suggestionLabel = computed(() => {
  const s = suggestion.value
  return s ? formatCivilDate(s.year, s.month, s.day, locale) : ''
})

function useSuggestion() {
  const s = suggestion.value
  if (!s) return
  emit('add', {
    label: $gettext('Birthday'),
    kind: 'birthday',
    year: s.year,
    month: s.month,
    day: s.day
  })
}

function iconFor(kind: string): string {
  if (kind === 'birthday') return 'cake-2'
  if (kind === 'anniversary') return 'heart'
  if (kind === 'deceased') return 'emotion-sad'
  return 'calendar-event'
}

function ageLabel(date: PRMDate): string {
  const age = ageOn(date.year, date.month, date.day, new Date())
  if (age === null) return ''
  if (date.kind === 'birthday') return $ngettext('1 year old', '%{n} years old', age, { n: age })
  return $ngettext('1 year', '%{n} years', age, { n: age })
}

function countdown(date: PRMDate): string {
  const today = Math.floor(Date.now() / 1000)
  const days = daysUntil(nextOccurrence(date.month, date.day, today), today)
  if (days === 0) return $gettext('today')
  if (days === 1) return $gettext('tomorrow')
  return $gettext('in %{n} days', { n: String(days) })
}

function startEdit(date: PRMDate) {
  editingId.value = date.id
  form.label = date.label
  form.kind = date.kind
  form.unknownYear = date.year === null
  const year = date.year ?? new Date().getFullYear()
  const pad = (n: number) => String(n).padStart(2, '0')
  form.date = `${year}-${pad(date.month)}-${pad(date.day)}`
}

function cancel() {
  editingId.value = null
  form.label = ''
  form.kind = 'birthday'
  form.date = ''
  form.unknownYear = false
}

function submit() {
  const parts = parseCivilInput(form.date)
  const label = form.label.trim()
  if (!parts || !label) return
  const input: DateInput = {
    label,
    kind: form.kind,
    year: form.unknownYear ? null : parts.year,
    month: parts.month,
    day: parts.day
  }
  if (editingId.value !== null) {
    emit('edit', editingId.value, input)
  } else {
    emit('add', input)
  }
  cancel()
}

async function remove(date: PRMDate) {
  if (!(await askConfirm($gettext('Delete the date "%{label}"?', { label: date.label })))) return
  emit('remove', date.id)
}
</script>

<style scoped>
.prm-date-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 1rem;
}

.prm-grow {
  flex: 1;
  min-width: 12rem;
}

.prm-kind {
  max-width: 11rem;
}

.prm-day {
  max-width: 11rem;
}

.prm-check {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-suggestion {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0 0 1rem;
}

.prm-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.prm-date {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.6rem 0;
  border-bottom: 1px solid var(--oc-role-outline-variant);
}

.prm-date:last-child {
  border-bottom: none;
}

.prm-date-icon {
  color: var(--oc-role-on-surface-variant);
}

.prm-date-main {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.prm-date-label {
  font-size: 0.9rem;
  word-break: break-word;
}

.prm-date-when {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-date-countdown {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
  white-space: nowrap;
}

.prm-empty {
  font-size: 0.875rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0;
}
</style>
