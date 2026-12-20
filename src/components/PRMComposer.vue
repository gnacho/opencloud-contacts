<template>
  <form class="prm-composer" @submit.prevent="submit">
    <div class="prm-composer-kinds" role="group" :aria-label="$gettext('What to add')">
      <button
        v-for="k in kinds"
        :key="k.id"
        type="button"
        class="prm-composer-kind"
        :class="{ 'prm-composer-kind--active': kind === k.id }"
        :aria-pressed="kind === k.id"
        @click="kind = k.id"
      >
        {{ k.label }}
      </button>
    </div>
    <div class="prm-composer-row">
      <input
        v-model="text"
        type="text"
        class="oc-text-input prm-composer-text"
        :aria-label="placeholder"
        :placeholder="placeholder"
      />
      <input
        v-if="kind !== 'note'"
        v-model="date"
        type="date"
        class="oc-text-input prm-composer-date"
        :aria-label="dateLabel"
        :title="dateLabel"
      />
      <select
        v-if="kind === 'reminder'"
        v-model="frequency"
        class="oc-text-input prm-composer-freq"
        :aria-label="$gettext('Repeat')"
      >
        <option value="once">{{ $gettext('Does not repeat') }}</option>
        <option value="weekly">{{ $gettext('Every week') }}</option>
        <option value="monthly">{{ $gettext('Every month') }}</option>
        <option value="yearly">{{ $gettext('Every year') }}</option>
      </select>
      <oc-button type="submit" appearance="filled" :disabled="!canSubmit || busy">
        {{ $gettext('Save') }}
      </oc-button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { dateInputToUnix, parseCivilInput, todayInput } from '../utils/prm-format'
import type { ActivityInput, Frequency, NoteInput, ReminderInput, TaskInput } from '../types/prm'

/**
 * One line to write down anything about a contact.
 *
 * The four kinds used to live behind four tabs, each with its own form, so
 * logging "called her, she's moving in March" meant first deciding which tab a
 * call belongs to. Here the kind is a toggle above the same text box. The
 * full forms (with descriptions, mood, editing) stay where they were, in the
 * filtered lists underneath.
 */

type Kind = 'activity' | 'note' | 'task' | 'reminder'

defineProps<{ busy?: boolean }>()

const emit = defineEmits<{
  'add-activity': [input: ActivityInput]
  'add-note': [input: NoteInput]
  'add-task': [input: TaskInput]
  'add-reminder': [input: ReminderInput]
}>()

const { $gettext } = useGettext()

const kind = ref<Kind>('activity')
const text = ref('')
const date = ref(todayInput())
const frequency = ref<Frequency>('once')

const kinds = computed<Array<{ id: Kind; label: string }>>(() => [
  { id: 'activity', label: $gettext('Interaction') },
  { id: 'note', label: $gettext('Note') },
  { id: 'task', label: $gettext('Task') },
  { id: 'reminder', label: $gettext('Reminder') }
])

const placeholder = computed(() => {
  switch (kind.value) {
    case 'note':
      return $gettext('Something to remember about them')
    case 'task':
      return $gettext('Something to do for them')
    case 'reminder':
      return $gettext('Remind me to…')
    default:
      return $gettext('What did you talk about?')
  }
})

const dateLabel = computed(() => {
  switch (kind.value) {
    case 'task':
      return $gettext('Due')
    case 'reminder':
      return $gettext('Date')
    default:
      return $gettext('When')
  }
})

// A task usually has no due date and a reminder always needs one, so the date
// is cleared or reset when the kind changes rather than carried across.
watch(kind, (k) => {
  if (k === 'task') date.value = ''
  else if (!date.value) date.value = todayInput()
})

const canSubmit = computed(() => {
  if (!text.value.trim()) return false
  if (kind.value === 'reminder') return parseCivilInput(date.value) !== null
  return true
})

function submit() {
  if (!canSubmit.value) return
  const value = text.value.trim()
  switch (kind.value) {
    case 'note':
      emit('add-note', { body: value })
      break
    case 'task':
      emit('add-task', { title: value, due_at: dateInputToUnix(date.value) })
      break
    case 'reminder': {
      const parts = parseCivilInput(date.value)
      if (!parts) return
      emit('add-reminder', {
        label: value,
        frequency: frequency.value,
        recur_every: 1,
        year: parts.year,
        month: parts.month,
        day: parts.day
      })
      break
    }
    default:
      emit('add-activity', {
        kind: 'other',
        summary: value,
        happened_at: dateInputToUnix(date.value) ?? Math.floor(Date.now() / 1000)
      })
  }
  text.value = ''
}
</script>

<style scoped>
.prm-composer {
  border: 1px solid var(--oc-color-border);
  border-radius: 0.75rem;
  padding: 0.75rem;
  background: var(--oc-color-background-highlight);
  margin-bottom: 1rem;
}

.prm-composer-kinds {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin-bottom: 0.5rem;
}

.prm-composer-kind {
  border: 0;
  border-radius: 0.4rem;
  padding: 0.35rem 0.75rem;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  background: var(--oc-color-background-default);
  color: var(--oc-color-text-muted);
}

.prm-composer-kind--active {
  background: var(--oc-color-text-default);
  color: var(--oc-color-background-default);
}

.prm-composer-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}

.prm-composer-text {
  flex: 1;
  min-width: 14rem;
}

.prm-composer-date {
  max-width: 11rem;
}

.prm-composer-freq {
  max-width: 12rem;
}
</style>
