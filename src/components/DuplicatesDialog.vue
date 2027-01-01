<template>
  <oc-modal
    :title="modalTitle"
    :button-confirm-text="state === 'preview' ? confirmLabel : mergeAllLabel"
    :button-confirm-disabled="merging || mergingAll || (state === 'list' && !hasAnyMergeable)"
    show-cancel-action
    @cancel="onCancel"
    @confirm="onConfirm"
  >
    <template #content>
      <!-- LIST -->
      <template v-if="state === 'list'">
        <p v-if="localGroups.length === 0" class="no-duplicates">
          {{ $gettext('No duplicate contacts found.') }}
        </p>
        <template v-else>
          <p class="duplicates-summary">
            {{
              $ngettext(
                '1 group of duplicate contacts found.',
                '%{n} groups of duplicate contacts found.',
                localGroups.length,
                { n: localGroups.length }
              )
            }}
          </p>
          <div v-for="group in localGroups" :key="group.key" class="duplicate-group">
            <h3 class="group-name">{{ group.contacts[0].displayName }}</h3>
            <table class="dup-table">
              <thead>
                <tr>
                  <th class="col-check"></th>
                  <th>{{ $gettext('Name') }}</th>
                  <th>{{ $gettext('Organisation') }}</th>
                  <th>{{ $gettext('Email') }}</th>
                  <th>{{ $gettext('Phone') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="contact in group.contacts" :key="idOf(contact)">
                  <td class="col-check">
                    <input
                      type="checkbox"
                      :checked="isChecked(group.key, idOf(contact))"
                      @change="toggleCheck(group.key, idOf(contact))"
                    />
                  </td>
                  <td>{{ contact.displayName }}</td>
                  <td>{{ contact.organization ?? '–' }}</td>
                  <td>{{ contact.emails[0]?.value ?? '–' }}</td>
                  <td>{{ contact.phones[0]?.value ?? '–' }}</td>
                </tr>
              </tbody>
            </table>
            <div class="group-actions">
              <oc-button
                appearance="filled"
                :disabled="checkedCount(group.key) < 2"
                @click="startMerge(group)"
              >
                {{
                  $ngettext('Merge 1 contact', 'Merge %{n} contacts', checkedCount(group.key), {
                    n: checkedCount(group.key)
                  })
                }}
              </oc-button>
            </div>
          </div>
        </template>
      </template>

      <!-- CONFIRM ALL -->
      <template v-else-if="state === 'confirm-all'">
        <p>
          {{
            $ngettext(
              'This will merge 1 group of duplicate contacts. This cannot be undone.',
              'This will merge %{n} groups of duplicate contacts. This cannot be undone.',
              localGroups.filter((g) => checkedCount(g.key) >= 2).length,
              { n: localGroups.filter((g) => checkedCount(g.key) >= 2).length }
            )
          }}
        </p>
        <p v-if="mergeError" class="merge-error">{{ mergeError }}</p>
      </template>

      <!-- PREVIEW -->
      <template v-else-if="state === 'preview' && previewMerged">
        <p class="preview-intro">
          {{
            $gettext('The following %{n} contacts will be merged into one:', {
              n: previewSelected.length
            })
          }}
        </p>
        <!-- Every scalar field of every source, so nothing is discarded
             without the user having seen it first (issue #5). -->
        <ul class="preview-sources">
          <li v-for="c in previewSelected" :key="idOf(c)">
            {{ c.displayName }}
            <ul class="source-fields">
              <li v-if="c.organization">{{ $gettext('Organisation') }}: {{ c.organization }}</li>
              <li v-if="c.title">{{ $gettext('Title') }}: {{ c.title }}</li>
              <li v-if="c.nickname">{{ $gettext('Nickname') }}: {{ c.nickname }}</li>
              <li v-if="c.birthday">
                {{ $gettext('Birthday') }}: {{ formatVCardBirthday(c.birthday, locale) }}
              </li>
              <li v-for="i in 4" :key="`custom${i}`">
                <template v-if="[c.custom1, c.custom2, c.custom3, c.custom4][i - 1]">
                  {{ $gettext('Custom %{n}', { n: i }) }}:
                  {{ [c.custom1, c.custom2, c.custom3, c.custom4][i - 1] }}
                </template>
              </li>
              <li v-if="c.note">{{ $gettext('Note') }}: {{ c.note }}</li>
            </ul>
          </li>
        </ul>

        <button class="export-btn" @click="downloadCopy">
          {{ $gettext('Download a copy (vCard)') }}
        </button>

        <h3 class="preview-result-label">{{ $gettext('Result') }}</h3>
        <table class="preview-table">
          <tbody>
            <tr>
              <td class="field-key">{{ $gettext('Name') }}</td>
              <td>{{ previewMerged.displayName }}</td>
            </tr>
            <tr v-if="previewMerged.organization">
              <td class="field-key">{{ $gettext('Organisation') }}</td>
              <td>{{ previewMerged.organization }}</td>
            </tr>
            <tr v-if="previewMerged.title">
              <td class="field-key">{{ $gettext('Title') }}</td>
              <td>{{ previewMerged.title }}</td>
            </tr>
            <tr v-if="previewMerged.emails.length">
              <td class="field-key">{{ $gettext('Emails') }}</td>
              <td>{{ previewMerged.emails.map((e) => e.value).join(', ') }}</td>
            </tr>
            <tr v-if="previewMerged.phones.length">
              <td class="field-key">{{ $gettext('Phones') }}</td>
              <td>{{ previewMerged.phones.map((p) => p.value).join(', ') }}</td>
            </tr>
            <tr v-if="previewMerged.categories?.length">
              <td class="field-key">{{ $gettext('Groups') }}</td>
              <td>{{ previewMerged.categories.join(', ') }}</td>
            </tr>
            <tr v-if="previewMerged.photoUrl">
              <td class="field-key">{{ $gettext('Photo') }}</td>
              <td>{{ $gettext('Yes') }}</td>
            </tr>
            <tr v-if="previewMerged.note">
              <td class="field-key">{{ $gettext('Note') }}</td>
              <td class="note-cell">{{ previewMerged.note }}</td>
            </tr>
          </tbody>
        </table>

        <p v-if="mergeError" class="merge-error">{{ mergeError }}</p>
      </template>
    </template>
  </oc-modal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useCardDAV } from '../composables/useCardDAV'
import { contactToVCard } from '../utils/vcard-builder'
import { mergeContacts } from '../utils/duplicates'
import { cardDAVMessage } from '../utils/carddav-error'
import { formatVCardBirthday } from '../utils/prm-format'
import type { DuplicateGroup } from '../utils/duplicates'
import type { Contact } from '../types/contact'

const props = defineProps<{ groups: DuplicateGroup[] }>()
const emit = defineEmits<{ close: []; merged: [] }>()

const { $gettext, current: locale } = useGettext()
const { updateContact, deleteContactEntry, ContactConflictError } = useCardDAV()

// The base contact changed on the server after it was loaded: merging would
// silently erase those changes, so the user is told to reload instead.
function conflictMessage(err: unknown): string | null {
  return err instanceof ContactConflictError
    ? $gettext(
        'This contact was changed on the server or on another device. Reload the contacts and apply your changes again.'
      )
    : null
}

// Keep a local mutable copy so we can remove merged groups without closing
const localGroups = ref<DuplicateGroup[]>([])

watch(
  () => props.groups,
  (g) => {
    localGroups.value = [...g]
  },
  { immediate: true }
)

// Two cards can share a UID, which is one of the ways a duplicate comes to be,
// so a card is told apart by where it is stored.
const idOf = (c: Contact) => c.href ?? c.uid

// ---- Checkbox state ----
const checkedByGroup = ref(new Map<string, Set<string>>())

function initChecked() {
  const map = new Map<string, Set<string>>()
  for (const group of props.groups) {
    map.set(group.key, new Set(group.contacts.map(idOf)))
  }
  checkedByGroup.value = map
}
// Derived straight from the props, so it runs during setup rather than in
// onMounted: with onMounted the first render had every box unchecked, which
// made "Merge all" render disabled and then enable itself a tick later. The
// primary action of the dialog flashing disabled as it opens is a glitch the
// user sees, and it also means no assertion about the dialog holds on its
// first rendered frame.
initChecked()
watch(() => props.groups, initChecked)

function isChecked(groupKey: string, id: string): boolean {
  return checkedByGroup.value.get(groupKey)?.has(id) ?? false
}

function toggleCheck(groupKey: string, id: string) {
  const set = checkedByGroup.value.get(groupKey)
  if (!set) return
  if (set.has(id)) {
    set.delete(id)
  } else {
    set.add(id)
  }
  checkedByGroup.value = new Map(checkedByGroup.value)
}

function checkedCount(groupKey: string): number {
  return checkedByGroup.value.get(groupKey)?.size ?? 0
}

function checkedContacts(group: DuplicateGroup): Contact[] {
  const checked = checkedByGroup.value.get(group.key)
  if (!checked) return []
  return group.contacts.filter((c) => checked.has(idOf(c)))
}

// ---- State machine ----
type State = 'list' | 'confirm-all' | 'preview'
const state = ref<State>('list')
const previewSelected = ref<Contact[]>([])
const previewMerged = ref<Contact | null>(null)

// A merge deletes the other contacts and Radicale has no trash: hand the user
// a copy of the raw vCards before anything is written (issue #5).
function downloadCopy() {
  const bundle = previewSelected.value
    .filter((c) => c.raw)
    .map((c) => c.raw.replace(/[\r\n]*END:VCARD\s*$/i, '').trim() + '\r\nEND:VCARD\r\n')
    .join('\r\n')
  const blob = new Blob([bundle], { type: 'text/vcard; charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `duplicates-${previewMerged.value?.uid ?? 'merge'}.vcf`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
const merging = ref(false)
const mergingAll = ref(false)
const mergeError = ref<string | null>(null)

const hasAnyMergeable = computed(() => localGroups.value.some((g) => checkedCount(g.key) >= 2))

const modalTitle = computed(() => {
  if (state.value === 'preview') return $gettext('Merge contacts - Preview')
  if (state.value === 'confirm-all') return $gettext('Merge all duplicates')
  return $gettext('Duplicate contacts')
})
const confirmLabel = computed(() =>
  merging.value ? $gettext('Merging…') : $gettext('Confirm merge')
)
const mergeAllLabel = computed(() => {
  if (state.value === 'confirm-all')
    return mergingAll.value ? $gettext('Merging…') : $gettext('Merge all')
  return $gettext('Merge all')
})

function startMerge(group: DuplicateGroup) {
  const selected = checkedContacts(group)
  if (selected.length < 2) return
  previewSelected.value = selected
  previewMerged.value = mergeContacts(selected)
  mergeError.value = null
  state.value = 'preview'
}

function onCancel() {
  if (state.value === 'preview' || state.value === 'confirm-all') {
    state.value = 'list'
  } else {
    emit('close')
  }
}

async function mergeAll() {
  mergingAll.value = true
  mergeError.value = null
  // Whether anything was actually written and deleted, which decides whether
  // the parent has to reload even though the run ended badly.
  let changed = false
  try {
    for (const group of [...localGroups.value]) {
      const selected = checkedContacts(group)
      if (selected.length < 2) continue
      const merged = mergeContacts(selected)
      if (!merged.href) continue
      await updateContact(merged.href, contactToVCard(merged), merged.etag)
      // Here, not after the deletes. This flag answers "has the server stopped
      // matching the list", and the write is the moment it stopped: the card
      // being merged into now holds the union of the group. Setting it after
      // the deletes answered a different question - "did a whole group go
      // through" - and the two differ in the one case where the write landed
      // and a delete did not (#191).
      changed = true
      await Promise.all(
        selected
          .filter((c) => c.href !== merged.href && c.href)
          .map((c) => deleteContactEntry(c.href!, c.etag))
      )
      localGroups.value = localGroups.value.filter((g) => g.key !== group.key)
    }
  } catch (err) {
    mergeError.value = conflictMessage(err) ?? cardDAVMessage(err, $gettext)
  } finally {
    mergingAll.value = false
    // Emitted on the way out, not only on success. A run that merged two
    // groups and then failed on the third has already deleted contacts on the
    // server; without this the parent never reloads, keeps listing contacts
    // that are gone, and the next action on one of them 404s. The error stays
    // on screen either way.
    if (changed) emit('merged')
  }
}

async function onConfirm() {
  if (state.value === 'list') {
    state.value = 'confirm-all'
    return
  }
  if (state.value === 'confirm-all') {
    mergeAll()
    return
  }
  if (state.value !== 'preview' || !previewMerged.value) return
  merging.value = true
  mergeError.value = null
  // Same bookkeeping as mergeAll, for the same reason: the write is what makes
  // the list wrong, so a failure after it still has to reach the parent (#191).
  let changed = false
  try {
    const merged = previewMerged.value
    const toDelete = previewSelected.value.filter((c) => c.href !== merged.href)

    // Update base contact with merged data
    if (!merged.href) throw new Error('Base contact has no href')
    await updateContact(merged.href, contactToVCard(merged), merged.etag)
    changed = true

    // Delete the duplicates
    await Promise.all(
      toDelete.filter((c) => c.href).map((c) => deleteContactEntry(c.href!, c.etag))
    )

    // Remove the merged group from the local list
    const mergedIds = new Set(previewSelected.value.map(idOf))
    localGroups.value = localGroups.value.filter((g) => {
      const overlap = g.contacts.some((c) => mergedIds.has(idOf(c)))
      return !overlap
    })

    state.value = 'list'
  } catch (err) {
    mergeError.value = conflictMessage(err) ?? cardDAVMessage(err, $gettext)
  } finally {
    merging.value = false
    // On the way out rather than only on success, which is what the sibling
    // above already does and documents. A write that landed with a delete that
    // did not leaves the parent showing the card as it was before the merge,
    // with an error beside it that says nothing about that (#191).
    if (changed) emit('merged')
  }
}
</script>

<style scoped>
.no-duplicates {
  color: var(--oc-role-on-surface-variant);
  text-align: center;
  padding: 2rem 0;
}

.duplicates-summary {
  margin-bottom: 1.25rem;
  font-size: 0.9rem;
  color: var(--oc-role-on-surface-variant);
}

.duplicate-group {
  margin-bottom: 1.5rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.5rem;
  overflow: hidden;
}

.group-name {
  margin: 0;
  padding: 0.5rem 1rem;
  font-size: 0.95rem;
  font-weight: 600;
  background: var(--oc-role-surface-container-high);
  border-bottom: 1px solid var(--oc-role-outline-variant);
}

.group-actions {
  padding: 0.6rem 1rem;
  background: var(--oc-role-surface);
  border-top: 1px solid var(--oc-role-outline-variant);
  display: flex;
  justify-content: flex-end;
}

.dup-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
}

.dup-table th {
  padding: 0.45rem 1rem;
  text-align: left;
  font-weight: 600;
  color: var(--oc-role-on-surface-variant);
  border-bottom: 1px solid var(--oc-role-outline-variant);
}

.dup-table td {
  padding: 0.5rem 1rem;
  border-bottom: 1px solid var(--oc-role-outline-variant);
  vertical-align: middle;
}

.dup-table tr:last-child td {
  border-bottom: none;
}

.col-check {
  width: 2.5rem;
  text-align: center;
}

/* ---- Preview ---- */
.preview-intro {
  margin-bottom: 0.5rem;
  font-size: 0.9rem;
}

.preview-sources {
  margin: 0 0 1.25rem 1.25rem;
  font-size: 0.875rem;
  color: var(--oc-role-on-surface-variant);
}

.source-fields {
  margin: 0.25rem 0 0.5rem;
  padding-left: 1rem;
  font-size: 0.8rem;
  word-break: break-word;
}

.export-btn {
  margin-bottom: 1.25rem;
  padding: 0.4rem 0.9rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 6px;
  background: transparent;
  color: var(--oc-role-on-surface);
  font-size: 0.875rem;
  cursor: pointer;
}

.export-btn:hover {
  border-color: var(--oc-role-primary);
  color: var(--oc-role-primary);
}

.preview-result-label {
  font-size: 0.95rem;
  font-weight: 600;
  margin: 0 0 0.5rem;
}

.preview-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.5rem;
  overflow: hidden;
}

.preview-table td {
  padding: 0.5rem 1rem;
  border-bottom: 1px solid var(--oc-role-outline-variant);
  vertical-align: top;
}

.preview-table tr:last-child td {
  border-bottom: none;
}

.field-key {
  width: 8rem;
  font-weight: 600;
  color: var(--oc-role-on-surface-variant);
  white-space: nowrap;
}

.note-cell {
  white-space: pre-wrap;
  max-height: 6rem;
  overflow: auto;
}

.merge-error {
  margin-top: 1rem;
  color: var(--oc-role-error);
  font-size: 0.875rem;
}
</style>
