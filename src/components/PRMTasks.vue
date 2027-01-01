<template>
  <div class="prm-tasks">
    <form class="prm-task-form" @submit.prevent="submit">
      <input
        v-model="form.title"
        type="text"
        class="oc-text-input prm-grow"
        :placeholder="$gettext('Something to do for this person…')"
      />
      <input
        v-model="form.due"
        type="date"
        class="oc-text-input prm-due"
        :aria-label="$gettext('Due date')"
      />
      <oc-button type="submit" appearance="filled" :disabled="!form.title.trim() || busy">
        {{ editingId ? $gettext('Save') : $gettext('Add task') }}
      </oc-button>
      <oc-button v-if="editingId" appearance="raw" @click="cancel">{{
        $gettext('Cancel')
      }}</oc-button>
    </form>

    <p v-if="!tasks.length" class="prm-empty">{{ $gettext('No tasks yet.') }}</p>

    <template v-else>
      <ul class="prm-list">
        <li
          v-for="task in open"
          :key="task.id"
          class="prm-task"
          :class="{ 'prm-task--overdue': isOverdue(task) }"
        >
          <input
            type="checkbox"
            :checked="false"
            :aria-label="$gettext('Mark as done')"
            @change="emit('toggle', task)"
          />
          <span class="prm-task-title">{{ task.title }}</span>
          <span v-if="task.due_at" class="prm-task-due">
            {{ dueLabel(task) }}
          </span>
          <div class="prm-spacer" />
          <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(task)">
            <oc-icon name="edit" size="small" />
          </oc-button>
          <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(task)">
            <oc-icon name="delete-bin" size="small" />
          </oc-button>
        </li>
      </ul>

      <div v-if="done.length" class="prm-done">
        <button type="button" class="prm-done-toggle" @click="showDone = !showDone">
          <oc-icon :name="showDone ? 'arrow-down-s' : 'arrow-right-s'" size="small" />
          {{ $gettext('Completed (%{n})', { n: String(done.length) }) }}
        </button>
        <ul v-if="showDone" class="prm-list">
          <li v-for="task in done" :key="task.id" class="prm-task prm-task--done">
            <input
              type="checkbox"
              :checked="true"
              :aria-label="$gettext('Mark as open again')"
              @change="emit('toggle', task)"
            />
            <span class="prm-task-title">{{ task.title }}</span>
            <span class="prm-task-due">{{ formatInstant(task.completed_at, locale) }}</span>
            <div class="prm-spacer" />
            <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(task)">
              <oc-icon name="delete-bin" size="small" />
            </oc-button>
          </li>
        </ul>
      </div>
    </template>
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
import { formatInstant, dateInputToUnix, unixToDateInput, daysUntilDue } from '../utils/prm-format'
import type { PRMTask, TaskInput } from '../types/prm'

const props = defineProps<{ tasks: PRMTask[]; busy?: boolean }>()
const emit = defineEmits<{
  add: [input: TaskInput]
  edit: [id: number, input: TaskInput]
  remove: [id: number]
  toggle: [task: PRMTask]
}>()

const { $gettext, $ngettext, current: locale } = useGettext()
const {
  pending: confirmation,
  ask: askConfirm,
  accept: acceptConfirm,
  decline: declineConfirm
} = useConfirm()

const showDone = ref(false)
const editingId = ref<number | null>(null)
const form = reactive({ title: '', due: '' })

/** Open tasks by due date, the undated ones last: a date is a commitment. */
const open = computed(() =>
  props.tasks
    .filter((t) => !t.completed_at)
    .sort((a, b) => (a.due_at ?? Number.MAX_SAFE_INTEGER) - (b.due_at ?? Number.MAX_SAFE_INTEGER))
)

const done = computed(() =>
  props.tasks
    .filter((t) => t.completed_at)
    .sort((a, b) => (b.completed_at ?? 0) - (a.completed_at ?? 0))
)

function isOverdue(task: PRMTask): boolean {
  if (!task.due_at) return false
  return daysUntilDue(task.due_at, Math.floor(Date.now() / 1000)) < 0
}

function dueLabel(task: PRMTask): string {
  if (!task.due_at) return ''
  const days = daysUntilDue(task.due_at, Math.floor(Date.now() / 1000))
  if (days === 0) return $gettext('today')
  if (days === 1) return $gettext('tomorrow')
  if (days < 0) return $ngettext('1 day overdue', '%{n} days overdue', -days, { n: -days })
  return formatInstant(task.due_at, locale)
}

function startEdit(task: PRMTask) {
  editingId.value = task.id
  form.title = task.title
  form.due = unixToDateInput(task.due_at)
}

function cancel() {
  editingId.value = null
  form.title = ''
  form.due = ''
}

function submit() {
  const title = form.title.trim()
  if (!title) return
  // The endpoint replaces the row, so an edit has to carry the fields this
  // form does not show. Leaving them out emptied a description written
  // elsewhere, and would have reopened a task that was already done (#234).
  const current = props.tasks.find((t) => t.id === editingId.value)
  const input: TaskInput = {
    title,
    due_at: dateInputToUnix(form.due),
    // Spread rather than always sent: a new task has no record to preserve,
    // and a create that mentions fields the form does not manage is a second
    // contract to keep in step for no gain.
    ...(current
      ? { description: current.description ?? '', completed: current.completed_at != null }
      : {})
  }
  if (editingId.value !== null) {
    emit('edit', editingId.value, input)
  } else {
    emit('add', input)
  }
  cancel()
}

async function remove(task: PRMTask) {
  if (!(await askConfirm($gettext('Delete the task "%{label}"?', { label: task.title })))) return
  emit('remove', task.id)
}
</script>

<style scoped>
.prm-task-form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 1.25rem;
}

.prm-grow {
  flex: 1;
  min-width: 12rem;
}

.prm-due {
  max-width: 11rem;
}

.prm-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.prm-task {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid var(--oc-role-outline-variant);
  font-size: 0.9rem;
}

.prm-task:last-child {
  border-bottom: none;
}

.prm-task--done .prm-task-title {
  text-decoration: line-through;
  color: var(--oc-role-on-surface-variant);
}

.prm-task-title {
  word-break: break-word;
}

.prm-task-due {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
  white-space: nowrap;
}

.prm-task--overdue .prm-task-due {
  color: var(--oc-role-error);
  font-weight: 600;
}

.prm-spacer {
  flex: 1;
}

.prm-done {
  margin-top: 1rem;
}

.prm-done-toggle {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--oc-role-on-surface-variant);
}

.prm-empty {
  font-size: 0.875rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0;
}
</style>
