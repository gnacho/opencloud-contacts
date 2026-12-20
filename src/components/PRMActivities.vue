<template>
  <div class="prm-activities">
    <form class="prm-activity-form" @submit.prevent="submit">
      <select v-model="form.kind" class="oc-text-input prm-kind" :aria-label="$gettext('Kind')">
        <option value="call">{{ $gettext('Phone call') }}</option>
        <option value="meeting">{{ $gettext('Met in person') }}</option>
        <option value="message">{{ $gettext('Message') }}</option>
        <option value="email">{{ $gettext('Email') }}</option>
        <option value="letter">{{ $gettext('Letter') }}</option>
        <option value="other">{{ $gettext('Other') }}</option>
      </select>
      <input
        v-model="form.summary"
        type="text"
        class="oc-text-input prm-grow"
        :placeholder="$gettext('What did you talk about?')"
      />
      <input
        v-model="form.date"
        type="date"
        class="oc-text-input prm-day"
        :aria-label="$gettext('When')"
      />
      <oc-button type="submit" appearance="filled" :disabled="!form.summary.trim() || busy">
        {{ editingId ? $gettext('Save') : $gettext('Log it') }}
      </oc-button>
      <oc-button v-if="editingId" appearance="raw" @click="cancel">{{
        $gettext('Cancel')
      }}</oc-button>
      <!-- The long form only appears once there is something to detail, so
           logging a quick call stays a single line. -->
      <textarea
        v-if="form.summary.trim() || form.description"
        v-model="form.description"
        class="oc-text-input prm-activity-detail"
        rows="3"
        :placeholder="$gettext('Details (optional)')"
      />
    </form>

    <p v-if="!activities.length" class="prm-empty">{{ $gettext('No interactions logged yet.') }}</p>

    <ul v-else class="prm-list">
      <li v-for="activity in sorted" :key="activity.id" class="prm-activity">
        <oc-icon :name="iconFor(activity.kind)" size="small" class="prm-activity-icon" />
        <div class="prm-activity-main">
          <span class="prm-activity-summary">{{ activity.summary }}</span>
          <span class="prm-activity-when" :title="formatInstantLong(activity.happened_at, locale)">
            {{ kindLabel(activity.kind) }} · {{ formatInstant(activity.happened_at, locale) }}
          </span>
          <p v-if="activity.description" class="prm-activity-body">{{ activity.description }}</p>
        </div>
        <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(activity)">
          <oc-icon name="edit" size="small" />
        </oc-button>
        <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(activity)">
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
  dateInputToUnix,
  formatInstant,
  formatInstantLong,
  unixToDateInput
} from '../utils/prm-format'
import type { ActivityInput, ActivityKind, PRMActivity } from '../types/prm'

const props = defineProps<{ activities: PRMActivity[]; busy?: boolean }>()
const emit = defineEmits<{
  add: [input: ActivityInput]
  edit: [id: number, input: ActivityInput]
  remove: [id: number]
}>()

const { $gettext, current: locale } = useGettext()
const {
  pending: confirmation,
  ask: askConfirm,
  accept: acceptConfirm,
  decline: declineConfirm
} = useConfirm()

const editingId = ref<number | null>(null)
const form = reactive({
  kind: 'call' as ActivityKind,
  summary: '',
  description: '',
  date: unixToDateInput(Math.floor(Date.now() / 1000))
})

/** Most recent interaction first: that is the question being asked here. */
const sorted = computed(() => [...props.activities].sort((a, b) => b.happened_at - a.happened_at))

function iconFor(kind: string): string {
  switch (kind) {
    case 'call':
      return 'phone'
    case 'meeting':
      return 'user-received'
    case 'message':
      return 'chat-1'
    case 'email':
      return 'mail'
    case 'letter':
      return 'mail-send'
    default:
      return 'chat-3'
  }
}

function kindLabel(kind: string): string {
  switch (kind) {
    case 'call':
      return $gettext('Phone call')
    case 'meeting':
      return $gettext('Met in person')
    case 'message':
      return $gettext('Message')
    case 'email':
      return $gettext('Email')
    case 'letter':
      return $gettext('Letter')
    default:
      return $gettext('Other')
  }
}

function startEdit(activity: PRMActivity) {
  editingId.value = activity.id
  form.kind = activity.kind
  form.summary = activity.summary
  form.description = activity.description ?? ''
  form.date = unixToDateInput(activity.happened_at)
}

function cancel() {
  editingId.value = null
  form.kind = 'call'
  form.summary = ''
  form.description = ''
  form.date = unixToDateInput(Math.floor(Date.now() / 1000))
}

function submit() {
  const summary = form.summary.trim()
  if (!summary) return
  // An interaction without a date happened now: the common case is logging a
  // call right after hanging up.
  const happened = dateInputToUnix(form.date) ?? Math.floor(Date.now() / 1000)
  const input: ActivityInput = {
    kind: form.kind,
    summary,
    description: form.description.trim(),
    happened_at: happened
  }
  if (editingId.value !== null) {
    emit('edit', editingId.value, input)
  } else {
    emit('add', input)
  }
  cancel()
}

async function remove(activity: PRMActivity) {
  if (
    !(await askConfirm($gettext('Delete the interaction "%{label}"?', { label: activity.summary })))
  )
    return
  emit('remove', activity.id)
}
</script>

<style scoped>
.prm-activity-form {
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
  max-width: 10rem;
}

.prm-day {
  max-width: 11rem;
}

.prm-activity-detail {
  flex-basis: 100%;
  resize: vertical;
  font-family: inherit;
}

.prm-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.prm-activity {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
  padding: 0.6rem 0;
  border-bottom: 1px solid var(--oc-color-border);
}

.prm-activity:last-child {
  border-bottom: none;
}

.prm-activity-icon {
  color: var(--oc-color-text-muted);
  margin-top: 0.15rem;
}

.prm-activity-main {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.prm-activity-summary {
  font-size: 0.9rem;
  word-break: break-word;
}

.prm-activity-when {
  font-size: 0.75rem;
  color: var(--oc-color-text-muted);
}

.prm-activity-body {
  margin: 0.35rem 0 0;
  font-size: 0.85rem;
  line-height: 1.5;
  white-space: pre-wrap;
  color: var(--oc-color-text-muted);
}

.prm-empty {
  font-size: 0.875rem;
  color: var(--oc-color-text-muted);
  margin: 0;
}
</style>
