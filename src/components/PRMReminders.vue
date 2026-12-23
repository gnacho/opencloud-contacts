<template>
  <div class="prm-reminders">
    <form class="prm-reminder-form" @submit.prevent="submit">
      <input
        v-model="form.label"
        type="text"
        class="oc-text-input prm-grow"
        :placeholder="$gettext('What should you be reminded of?')"
      />
      <input
        v-model="form.date"
        type="date"
        class="oc-text-input prm-day"
        :aria-label="$gettext('First occurrence')"
      />
      <!--
        A one-off reminder needs a year, so the question is not asked for it:
        the backend answers `a one-off reminder needs a year`. Hidden rather
        than disabled, like the interval input above, and neutralised in
        submit() too so switching frequency afterwards cannot send a null.
      -->
      <label v-if="form.frequency !== 'once'" class="prm-check">
        <input v-model="form.unknownYear" type="checkbox" />
        {{ $gettext('Year unknown') }}
      </label>
      <select
        v-model="form.frequency"
        class="oc-text-input prm-freq"
        :aria-label="$gettext('Repeat')"
      >
        <option value="once">{{ $gettext('Once') }}</option>
        <option value="daily">{{ $gettext('Daily') }}</option>
        <option value="weekly">{{ $gettext('Weekly') }}</option>
        <option value="monthly">{{ $gettext('Monthly') }}</option>
        <option value="yearly">{{ $gettext('Yearly') }}</option>
      </select>
      <input
        v-if="form.frequency !== 'once'"
        v-model.number="form.recurEvery"
        type="number"
        min="1"
        max="365"
        class="oc-text-input prm-every"
        :aria-label="$gettext('Every N intervals')"
      />
      <oc-button type="submit" appearance="filled" :disabled="!canSubmit || busy">
        {{ editingId ? $gettext('Save') : $gettext('Add reminder') }}
      </oc-button>
      <oc-button v-if="editingId" appearance="raw" @click="cancel">{{
        $gettext('Cancel')
      }}</oc-button>
    </form>

    <p v-if="!reminders.length" class="prm-empty">{{ $gettext('No reminders yet.') }}</p>

    <ul v-else class="prm-list">
      <li
        v-for="reminder in sorted"
        :key="reminder.id"
        class="prm-reminder"
        :class="{ 'prm-reminder--due': isDue(reminder) }"
      >
        <oc-icon name="alarm" size="small" class="prm-reminder-icon" />
        <div class="prm-reminder-main">
          <span class="prm-reminder-label">{{ reminder.label }}</span>
          <span class="prm-reminder-when">{{ scheduleLabel(reminder) }}</span>
        </div>
        <oc-button
          v-if="reminder.next_at"
          appearance="raw"
          :aria-label="$gettext('Dismiss this occurrence')"
          @click="emit('dismiss', reminder.id)"
        >
          <oc-icon name="check" size="small" />
        </oc-button>
        <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(reminder)">
          <oc-icon name="edit" size="small" />
        </oc-button>
        <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(reminder)">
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
import { ref, reactive, computed, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useConfirm } from '../composables/useConfirm'
import ConfirmDialog from './ConfirmDialog.vue'
import { daysUntil, formatCivilDate, parseCivilInput } from '../utils/prm-format'
import { frequencyLabel as repeatLabel } from '../utils/crm-feed'
import type { Frequency, PRMReminder, ReminderInput, ReminderPrefill } from '../types/prm'

const props = defineProps<{
  reminders: PRMReminder[]
  /** Seed of the form, set when the user asks to be reminded of a date. */
  prefill?: ReminderPrefill | null
  busy?: boolean
}>()

const emit = defineEmits<{
  add: [input: ReminderInput]
  edit: [id: number, input: ReminderInput]
  remove: [id: number]
  dismiss: [id: number]
}>()

const { $gettext, $ngettext, current: locale } = useGettext()
const {
  pending: confirmation,
  ask: askConfirm,
  accept: acceptConfirm,
  decline: declineConfirm
} = useConfirm()

const editingId = ref<number | null>(null)
const dateId = ref<number | null>(null)
const form = reactive({
  label: '',
  date: '',
  frequency: 'yearly' as Frequency,
  recurEvery: 1,
  /**
   * The date input needs a year to show anything, so one is always filled in.
   * This is what says whether that year is real: without it, reminding
   * someone of a birthday nobody knows the year of recorded the current year,
   * and the list then showed it back as "May 4, 2026" (#237).
   */
  unknownYear: false
})

const canSubmit = computed(() => Boolean(form.label.trim() && parseCivilInput(form.date)))

/**
 * Seed the form when the parent asks to be reminded of a date. A reminder for
 * an anniversary is yearly by default, which is the only useful answer.
 */
watch(
  () => props.prefill,
  (prefill) => {
    if (!prefill) return
    const pad = (n: number) => String(n).padStart(2, '0')
    const year = prefill.year ?? new Date().getFullYear()
    editingId.value = null
    dateId.value = prefill.dateId
    form.unknownYear = prefill.year === null
    form.label = prefill.label
    form.date = `${year}-${pad(prefill.month)}-${pad(prefill.day)}`
    form.frequency = 'yearly'
    form.recurEvery = 1
  },
  { immediate: true }
)

/** Pending occurrences first and soonest first; fired one-offs sink. */
const sorted = computed(() =>
  [...props.reminders].sort(
    (a, b) => (a.next_at ?? Number.MAX_SAFE_INTEGER) - (b.next_at ?? Number.MAX_SAFE_INTEGER)
  )
)

function isDue(reminder: PRMReminder): boolean {
  if (!reminder.next_at) return false
  return daysUntil(reminder.next_at, Math.floor(Date.now() / 1000)) <= 0
}

function frequencyLabel(reminder: PRMReminder): string {
  return repeatLabel(reminder.frequency, reminder.recur_every, $gettext, $ngettext)
}

function scheduleLabel(reminder: PRMReminder): string {
  const when = formatCivilDate(reminder.year, reminder.month, reminder.day, locale)
  if (!reminder.next_at) {
    return $gettext('%{when} · done', { when })
  }
  const days = daysUntil(reminder.next_at, Math.floor(Date.now() / 1000))
  let due: string
  if (days < 0) due = $ngettext('1 day late', '%{n} days late', -days, { n: -days })
  else if (days === 0) due = $gettext('today')
  else if (days === 1) due = $gettext('tomorrow')
  else due = $gettext('in %{n} days', { n: String(days) })
  return `${when} · ${due} · ${frequencyLabel(reminder)}`
}

function startEdit(reminder: PRMReminder) {
  editingId.value = reminder.id
  dateId.value = reminder.date_id
  form.unknownYear = reminder.year === null
  form.label = reminder.label
  form.frequency = reminder.frequency
  form.recurEvery = reminder.recur_every
  const pad = (n: number) => String(n).padStart(2, '0')
  const year = reminder.year ?? new Date().getFullYear()
  form.date = `${year}-${pad(reminder.month)}-${pad(reminder.day)}`
}

function cancel() {
  editingId.value = null
  dateId.value = null
  form.label = ''
  form.date = ''
  form.frequency = 'yearly'
  form.recurEvery = 1
  form.unknownYear = false
}

function submit() {
  const parts = parseCivilInput(form.date)
  const label = form.label.trim()
  if (!parts || !label) return
  const input: ReminderInput = {
    label,
    frequency: form.frequency,
    recur_every: form.frequency === 'once' ? 1 : Math.max(1, form.recurEvery || 1),
    year: form.frequency !== 'once' && form.unknownYear ? null : parts.year,
    month: parts.month,
    day: parts.day,
    date_id: dateId.value
  }
  if (editingId.value !== null) {
    emit('edit', editingId.value, input)
  } else {
    emit('add', input)
  }
  cancel()
}

async function remove(reminder: PRMReminder) {
  if (!(await askConfirm($gettext('Delete the reminder "%{label}"?', { label: reminder.label }))))
    return
  emit('remove', reminder.id)
}
</script>

<style scoped>
.prm-reminder-form {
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

.prm-day {
  max-width: 11rem;
}

/* Same rule as the other forms that ask this question: styles are scoped, so
   each one carries its own copy. */
.prm-check {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-freq {
  max-width: 9rem;
}

.prm-every {
  max-width: 5rem;
}

.prm-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.prm-reminder {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.6rem 0;
  border-bottom: 1px solid var(--oc-role-outline-variant);
}

.prm-reminder:last-child {
  border-bottom: none;
}

.prm-reminder-icon {
  color: var(--oc-role-on-surface-variant);
}

.prm-reminder--due .prm-reminder-icon {
  color: var(--oc-role-primary);
}

.prm-reminder-main {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.prm-reminder-label {
  font-size: 0.9rem;
  word-break: break-word;
}

.prm-reminder-when {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-empty {
  font-size: 0.875rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0;
}
</style>
