<template>
  <div class="prm-notes">
    <!-- Composer: a note is the most frequent thing to add, so it is always
         one click away instead of hidden behind a dialog. -->
    <form class="prm-composer" @submit.prevent="submit">
      <input
        v-if="expanded"
        v-model="form.title"
        type="text"
        class="oc-text-input"
        :placeholder="$gettext('Title (optional)')"
      />
      <textarea
        v-model="form.body"
        class="oc-text-input prm-composer-body"
        :rows="expanded ? 4 : 2"
        :placeholder="$gettext('Write a note about this person…')"
        @focus="expanded = true"
      />
      <div v-if="expanded" class="prm-composer-actions">
        <input
          v-model="form.emotion"
          type="text"
          class="oc-text-input prm-emotion"
          :placeholder="$gettext('Mood (optional)')"
        />
        <label class="prm-check">
          <input v-model="form.pinned" type="checkbox" />
          {{ $gettext('Pin to the top') }}
        </label>
        <div class="prm-spacer" />
        <oc-button appearance="raw" @click="cancel">{{ $gettext('Cancel') }}</oc-button>
        <oc-button type="submit" appearance="filled" :disabled="!form.body.trim() || busy">
          {{ editingId ? $gettext('Save note') : $gettext('Add note') }}
        </oc-button>
      </div>
    </form>

    <p v-if="!notes.length" class="prm-empty">{{ $gettext('No notes yet.') }}</p>

    <ul v-else class="prm-list">
      <li
        v-for="note in sorted"
        :key="note.id"
        class="prm-item"
        :class="{ 'prm-item--pinned': note.pinned }"
      >
        <div class="prm-item-head">
          <oc-icon v-if="note.pinned" name="pushpin" size="small" class="prm-pin" />
          <span v-if="note.title" class="prm-item-title">{{ note.title }}</span>
          <span v-if="note.emotion" class="prm-chip">{{ note.emotion }}</span>
          <span class="prm-item-date" :title="formatInstantLong(note.created_at, locale)">
            {{ formatInstant(note.created_at, locale) }}
          </span>
          <div class="prm-spacer" />
          <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(note)">
            <oc-icon name="edit" size="small" />
          </oc-button>
          <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(note)">
            <oc-icon name="delete-bin" size="small" />
          </oc-button>
        </div>
        <p class="prm-item-body">{{ note.body }}</p>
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
import { formatInstant, formatInstantLong } from '../utils/prm-format'
import type { NoteInput, PRMNote } from '../types/prm'

const props = defineProps<{ notes: PRMNote[]; busy?: boolean }>()
const emit = defineEmits<{
  add: [input: NoteInput]
  edit: [id: number, input: NoteInput]
  remove: [id: number]
}>()

const { $gettext, current: locale } = useGettext()
const {
  pending: confirmation,
  ask: askConfirm,
  accept: acceptConfirm,
  decline: declineConfirm
} = useConfirm()

const expanded = ref(false)
const editingId = ref<number | null>(null)
const form = reactive({ title: '', body: '', emotion: '', pinned: false })

/** Pinned first, then newest first, matching what the timeline shows. */
const sorted = computed(() =>
  [...props.notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    return b.created_at - a.created_at
  })
)

function startEdit(note: PRMNote) {
  editingId.value = note.id
  form.title = note.title
  form.body = note.body
  form.emotion = note.emotion ?? ''
  form.pinned = note.pinned
  expanded.value = true
}

function cancel() {
  editingId.value = null
  form.title = ''
  form.body = ''
  form.emotion = ''
  form.pinned = false
  expanded.value = false
}

function submit() {
  const body = form.body.trim()
  if (!body) return
  const input: NoteInput = {
    title: form.title.trim(),
    body,
    emotion: form.emotion.trim(),
    pinned: form.pinned
  }
  if (editingId.value !== null) {
    emit('edit', editingId.value, input)
  } else {
    emit('add', input)
  }
  cancel()
}

async function remove(note: PRMNote) {
  const label = note.title || note.body.slice(0, 40)
  if (!(await askConfirm($gettext('Delete the note "%{label}"?', { label })))) return
  emit('remove', note.id)
}
</script>

<style scoped>
.prm-composer {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-bottom: 1.25rem;
}

.prm-composer-body {
  resize: vertical;
  font-family: inherit;
}

.prm-composer-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.prm-emotion {
  max-width: 12rem;
}

.prm-check {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.85rem;
  color: var(--oc-color-text-muted);
}

.prm-spacer {
  flex: 1;
}

.prm-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.prm-item {
  border: 1px solid var(--oc-color-border);
  border-radius: 0.5rem;
  padding: 0.75rem 1rem;
  background: var(--oc-color-background-default);
}

.prm-item--pinned {
  border-color: var(--oc-color-swatch-brand-default);
}

.prm-item-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.35rem;
}

.prm-item-title {
  font-weight: 600;
  font-size: 0.95rem;
}

.prm-item-date {
  font-size: 0.75rem;
  color: var(--oc-color-text-muted);
}

.prm-item-body {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.6;
  white-space: pre-wrap;
}

.prm-chip {
  padding: 0.1rem 0.5rem;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  background: var(--oc-color-background-highlight);
  color: var(--oc-color-text-muted);
}

.prm-pin {
  color: var(--oc-color-swatch-brand-default);
}

.prm-empty {
  font-size: 0.875rem;
  color: var(--oc-color-text-muted);
  margin: 0;
}
</style>
