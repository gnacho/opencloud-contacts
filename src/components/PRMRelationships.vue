<template>
  <div class="prm-relationships">
    <form class="prm-rel-form" @submit.prevent="submit">
      <!-- The other end is either a contact of this address book or a plain
           name: the module cannot create a vCard, so a relative who is not in
           the book is recorded as text instead of being refused. -->
      <div class="prm-rel-row">
        <label class="prm-rel-field">
          <span class="prm-rel-label">{{ $gettext('Who') }}</span>
          <select v-if="!freeText" v-model="form.other" class="oc-text-input">
            <option value="">{{ $gettext('Pick a contact…') }}</option>
            <option v-for="c in candidates" :key="c.uid" :value="c.uid">
              {{ c.displayName }}
            </option>
          </select>
          <input
            v-else
            v-model="form.otherName"
            type="text"
            class="oc-text-input"
            :placeholder="$gettext('Name of someone not in this address book')"
          />
        </label>

        <label class="prm-rel-field">
          <span class="prm-rel-label">{{ $gettext('Is this contact’s') }}</span>
          <select v-model="form.type" class="oc-text-input">
            <optgroup
              v-for="group in typeGroups"
              :key="group.group"
              :label="relationshipGroupLabel(group.group, $gettext)"
            >
              <option v-for="type in group.types" :key="type.slug" :value="type.slug">
                {{ relationshipLabel(type.slug, $gettext) }}
              </option>
            </optgroup>
          </select>
        </label>
      </div>

      <input
        v-model="form.note"
        type="text"
        class="oc-text-input"
        :placeholder="$gettext('Note (optional)')"
      />

      <div class="prm-rel-actions">
        <label v-if="editingId === null" class="prm-check">
          <input v-model="freeText" type="checkbox" />
          {{ $gettext('Not in this address book') }}
        </label>
        <div class="prm-spacer" />
        <oc-button v-if="editingId !== null" appearance="raw" @click="cancel">
          {{ $gettext('Cancel') }}
        </oc-button>
        <oc-button type="submit" appearance="filled" :disabled="!submittable || busy">
          {{ editingId !== null ? $gettext('Save relationship') : $gettext('Add relationship') }}
        </oc-button>
      </div>
    </form>

    <p v-if="!relationships.length" class="prm-empty">
      {{ $gettext('No relationships recorded yet.') }}
    </p>

    <template v-else>
      <section v-for="section in grouped" :key="section.group" class="prm-rel-group">
        <h4 class="prm-rel-group-title">
          {{ relationshipGroupLabel(section.group, $gettext) }}
        </h4>
        <ul class="prm-list">
          <li v-for="rel in section.rows" :key="rel.id" class="prm-item prm-rel-item">
            <div class="prm-item-head">
              <oc-button
                v-if="rel.other && nameOf(rel.other)"
                appearance="raw"
                class="prm-rel-name"
                @click="emit('navigate', rel.other)"
              >
                {{ nameOf(rel.other) }}
              </oc-button>
              <!-- A UID that resolves to nothing is a relationship to a contact
                   this address book no longer holds. It is shown, not hidden:
                   hiding it hides exactly what the orphan scan is about to
                   report, and the user could not delete it. -->
              <span v-else-if="rel.other" class="prm-rel-name prm-rel-name--missing">
                {{ $gettext('Contact no longer in this address book') }}
              </span>
              <span v-else class="prm-rel-name prm-rel-name--plain">{{ rel.other_name }}</span>

              <span class="prm-chip">{{ relationshipLabel(rel.type, $gettext) }}</span>
              <div class="prm-spacer" />
              <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(rel)">
                <oc-icon name="edit" size="small" />
              </oc-button>
              <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(rel)">
                <oc-icon name="delete-bin" size="small" />
              </oc-button>
            </div>
            <p v-if="rel.note" class="prm-item-body">{{ rel.note }}</p>
          </li>
        </ul>
      </section>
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
import { ref, reactive, computed, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useConfirm } from '../composables/useConfirm'
import ConfirmDialog from './ConfirmDialog.vue'
import { relationshipLabel, relationshipGroupLabel, groupOrder } from '../utils/relationship-labels'
import type { PRMRelationship, RelationshipInput, RelationshipType } from '../types/prm'

const props = defineProps<{
  relationships: PRMRelationship[]
  /** The catalogue, fetched by the panel; empty until it arrives. */
  types: RelationshipType[]
  /** Contacts of this address book, for the picker. */
  contacts: Array<{ uid: string; displayName: string }>
  /** The contact being viewed, which cannot be related to itself. */
  uid: string
  busy?: boolean
}>()

const emit = defineEmits<{
  add: [input: RelationshipInput]
  edit: [id: number, input: RelationshipInput]
  remove: [id: number]
  navigate: [uid: string]
}>()

const { $gettext } = useGettext()
const {
  pending: confirmation,
  ask: askConfirm,
  accept: acceptConfirm,
  decline: declineConfirm
} = useConfirm()

const freeText = ref(false)
const editingId = ref<number | null>(null)
const form = reactive({ other: '', otherName: '', type: '', note: '' })

/** Everyone in the book except the contact in view: a self link is refused. */
const candidates = computed(() =>
  [...props.contacts]
    .filter((c) => c.uid && c.uid !== props.uid)
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
)

const byUid = computed(() => new Map(props.contacts.map((c) => [c.uid, c.displayName])))

function nameOf(uid: string): string {
  return byUid.value.get(uid) ?? ''
}

/** The catalogue as option groups, in the panel's group order. */
const typeGroups = computed(() => {
  const groups = new Map<string, RelationshipType[]>()
  for (const type of props.types) {
    const list = groups.get(type.group) ?? []
    list.push(type)
    groups.set(type.group, list)
  }
  return [...groups.entries()]
    .sort((a, b) => groupOrder(a[0]) - groupOrder(b[0]))
    .map(([group, types]) => ({
      group,
      types: types.sort((a, b) =>
        relationshipLabel(a.slug, $gettext).localeCompare(relationshipLabel(b.slug, $gettext))
      )
    }))
})

/** Rows by group, so the closest circle reads first. */
const grouped = computed(() => {
  const groups = new Map<string, PRMRelationship[]>()
  for (const rel of props.relationships) {
    const list = groups.get(rel.group) ?? []
    list.push(rel)
    groups.set(rel.group, list)
  }
  return [...groups.entries()]
    .sort((a, b) => groupOrder(a[0]) - groupOrder(b[0]))
    .map(([group, rows]) => ({
      group,
      rows: rows.sort((a, b) => displayNameOf(a).localeCompare(displayNameOf(b)))
    }))
})

function displayNameOf(rel: PRMRelationship): string {
  if (rel.other) return nameOf(rel.other) || rel.other
  return rel.other_name ?? ''
}

/** The first type of the catalogue, so the picker is never blank. */
watch(
  () => props.types,
  (types) => {
    if (!form.type && types.length) form.type = typeGroups.value[0]?.types[0]?.slug ?? ''
  },
  { immediate: true }
)

const submittable = computed(() => {
  if (!form.type) return false
  if (editingId.value !== null) return true
  return freeText.value ? form.otherName.trim().length > 0 : form.other.length > 0
})

function startEdit(rel: PRMRelationship) {
  editingId.value = rel.id
  form.other = rel.other ?? ''
  form.otherName = rel.other_name ?? ''
  form.type = rel.type
  form.note = rel.note ?? ''
  freeText.value = !rel.other
}

function cancel() {
  editingId.value = null
  form.other = ''
  form.otherName = ''
  form.note = ''
  freeText.value = false
}

function submit() {
  if (!submittable.value) return
  if (editingId.value !== null) {
    // The other end is not editable: changing who a relationship is with is a
    // different relationship, and the backend keys the row on both ends.
    emit('edit', editingId.value, { type: form.type, note: form.note.trim() })
    cancel()
    return
  }
  const input: RelationshipInput = freeText.value
    ? { other_name: form.otherName.trim(), type: form.type, note: form.note.trim() }
    : { other: form.other, type: form.type, note: form.note.trim() }
  emit('add', input)
  cancel()
}

async function remove(rel: PRMRelationship) {
  const label = displayNameOf(rel) || relationshipLabel(rel.type, $gettext)
  if (!(await askConfirm($gettext('Delete the relationship with %{label}?', { label })))) return
  emit('remove', rel.id)
}
</script>

<style scoped>
.prm-rel-form {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-bottom: 1.25rem;
}

.prm-rel-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.prm-rel-field {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  flex: 1 1 12rem;
}

.prm-rel-label {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-rel-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.prm-check {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-spacer {
  flex: 1;
}

.prm-rel-group + .prm-rel-group {
  margin-top: 1rem;
}

.prm-rel-group-title {
  margin: 0 0 0.4rem;
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--oc-role-on-surface-variant);
}

.prm-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.prm-item {
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.5rem;
  padding: 0.5rem 0.75rem;
  background: var(--oc-role-surface);
}

.prm-item-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.prm-rel-name {
  font-weight: 600;
  font-size: 0.95rem;
}

.prm-rel-name--missing,
.prm-rel-name--plain {
  font-weight: 500;
}

.prm-rel-name--missing {
  color: var(--oc-role-on-surface-variant);
  font-style: italic;
}

.prm-item-body {
  margin: 0.25rem 0 0;
  font-size: 0.9rem;
  line-height: 1.5;
  color: var(--oc-role-on-surface-variant);
}

.prm-chip {
  padding: 0.1rem 0.5rem;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  background: var(--oc-role-surface-container-high);
  color: var(--oc-role-on-surface-variant);
}

.prm-empty {
  font-size: 0.875rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0;
}
</style>
