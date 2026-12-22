<template>
  <oc-modal
    :title="$gettext('Import contacts')"
    show-cancel-action
    :button-confirm-text="importing ? $gettext('Importing…') : $gettext('Import')"
    :button-confirm-disabled="!total || importing || done"
    @cancel="onClose"
    @confirm="startImport"
  >
    <template #content>
      <!-- Import options (always visible before import) -->
      <div v-if="!importing" class="import-options">
        <label class="import-option-label">{{
          $gettext('Default group for contacts without a group')
        }}</label>
        <datalist id="known-groups-import">
          <option v-for="g in knownGroups" :key="g" :value="g" />
        </datalist>
        <input
          v-model="defaultGroup"
          type="text"
          list="known-groups-import"
          class="oc-text-input"
          :placeholder="$gettext('Group name (leave empty to skip)')"
        />

        <label v-if="addressBooks.length > 1" class="import-option-label">{{
          $gettext('Save to address book')
        }}</label>
        <select v-if="addressBooks.length > 1" v-model="destination" class="oc-text-input">
          <option v-for="book in addressBooks" :key="book.href" :value="book.href">
            {{ book.displayName }}
          </option>
        </select>
      </div>

      <!-- Errors. Outside the preview on purpose: a file that could not be
           read or parsed leaves nothing to preview, so an error rendered only
           beside a preview is an error nobody ever sees. -->
      <div v-if="errors.length" class="import-errors">
        <p class="import-errors-title">{{ $gettext('Errors:') }}</p>
        <ul>
          <li v-for="(e, i) in errors" :key="i">{{ e }}</li>
        </ul>
      </div>

      <!-- File picker -->
      <div v-if="!total" class="import-drop" @dragover.prevent @drop.prevent="onDrop">
        <oc-icon name="upload" size="xlarge" color="var(--oc-role-on-surface-variant)" />
        <p>{{ $gettext('Drag a vCard (.vcf) or Thunderbird CSV file here or') }}</p>
        <oc-button @click="fileInput?.click()">{{ $gettext('Select file') }}</oc-button>
        <input
          ref="fileInput"
          type="file"
          accept=".vcf,.vcard,.csv,text/vcard,text/csv"
          class="hidden-input"
          @change="onFileChange"
        />
      </div>

      <!-- Preview -->
      <div v-else class="import-preview">
        <p class="import-summary">
          {{
            $ngettext('1 contact found in file', '%{n} contacts found in file', total, { n: total })
          }}
        </p>
        <p v-if="skippedCount" class="import-summary import-skipped-summary">
          {{ $ngettext('1 card skipped', '%{n} cards skipped', skippedCount, { n: skippedCount }) }}
        </p>
        <ul v-if="skipped.length" class="import-skipped-list">
          <li v-for="(s, i) in skipped" :key="i">
            {{ $gettext('Card %{n}: %{reason}', { n: s.index + 1, reason: s.reason }) }}
          </li>
        </ul>

        <!-- Progress during import -->
        <div v-if="importing" class="import-progress">
          <div class="progress-bar">
            <div class="progress-fill" :style="{ width: progressPercent + '%' }" />
          </div>
          <p class="progress-label">{{ doneCount }} / {{ total }}</p>
        </div>

        <!-- Preview table -->
        <div v-if="!importing" class="import-table-wrap">
          <table class="import-table">
            <thead>
              <tr>
                <th>{{ $gettext('Name') }}</th>
                <th>{{ $gettext('Email') }}</th>
                <th>{{ $gettext('Organisation') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, i) in previewRows.slice(0, 10)" :key="i">
                <td>{{ row.name }}</td>
                <td>{{ row.email || '–' }}</td>
                <td>{{ row.org || '–' }}</td>
              </tr>
              <tr v-if="total > 10">
                <td colspan="3" class="import-more">
                  {{ $gettext('… and %{n} more', { n: total - 10 }) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Done state. "Finished" and "worked" are not the same thing: a run
           that never got off the ground - no address book, no token - lists its
           reason just above, and a tick under that has the dialog contradicting
           itself on one screen (#177). -->
      <div v-if="done" class="import-done">
        <oc-icon
          v-if="importedCount"
          name="checkbox-circle"
          size="xlarge"
          color="var(--oc-role-tertiary)"
        />
        <!-- No icon on the failure side. Every icon this app renders is a name
             it has used before and seen work; `oc-icon` resolves names inside
             the federated web-pkg, which is not installed here, so a name
             picked for this one case could not be verified and an unknown name
             renders as an empty hole. The text and the error list above say
             it. -->
        <p v-if="importedCount || errors.length">
          {{
            importedCount
              ? $gettext('Import completed: %{ok} imported, %{err} errors', {
                  ok: importedCount,
                  err: errors.length
                })
              : $gettext('Nothing was imported. %{err} errors', { err: errors.length })
          }}
        </p>
        <!-- Its own line, and the string is the one the move path already uses
             for the same server answer (#185). A run where everything was
             already present is not a failed import, so it does not get the
             "nothing was imported, N errors" sentence above (#200). -->
        <p v-if="alreadyCount" class="import-already">
          {{
            $ngettext(
              '1 contact was already in that address book.',
              '%{n} contacts were already in that address book.',
              alreadyCount,
              { n: alreadyCount }
            )
          }}
        </p>
        <p v-if="skippedCount">
          {{ $ngettext('1 card skipped', '%{n} cards skipped', skippedCount, { n: skippedCount }) }}
        </p>
      </div>
    </template>
  </oc-modal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { parseThunderbirdCSV, csvContactToVCard, type CsvContact } from '../utils/csv-importer'
import { parseVCardFile } from '../utils/vcard-file'
import { contactToVCard } from '../utils/vcard-builder'
import { cardDAVMessage } from '../utils/carddav-error'
import { useCardDAV } from '../composables/useCardDAV'
import { useContactStore } from '../composables/useContactStore'
import type { Contact } from '../types/contact'

const emit = defineEmits<{ (e: 'close'): void; (e: 'done'): void }>()

const { $gettext } = useGettext()
const { putContactsBatch, addressBooks, defaultBook } = useCardDAV()
const { knownGroups } = useContactStore()

type Parsed =
  | { kind: 'csv'; contacts: CsvContact[] }
  | { kind: 'vcard'; contacts: Contact[]; skipped: { index: number; reason: string }[] }

const fileInput = ref<HTMLInputElement | null>(null)
const parsed = ref<Parsed | null>(null)
const importing = ref(false)
const done = ref(false)
const doneCount = ref(0)
/**
 * How many contacts the server took, counted from its own answer.
 *
 * Not `doneCount - errors.length`: that subtracts two numbers which do not
 * always describe the same run - a failure before the first request adds an
 * error without adding progress, and the `Math.max(0, …)` this replaces was
 * there to hide the negative that came out of it. The results carry the answer
 * item by item, so nothing has to be inferred (#177).
 */
const importedCount = ref(0)
// Cards the server already held: a 412 from a PUT that carries
// `If-None-Match: *`. Counted apart from both the writes and the errors,
// because re-importing a backup is the normal way to produce a batch of
// them and none of it went wrong (#200).
const alreadyCount = ref(0)
const errors = ref<string[]>([])
const defaultGroup = ref('')
const destination = ref<string>(defaultBook.value?.href ?? '')

// A reload can populate the default book after the dialog opened; follow it.
watch(
  () => defaultBook.value?.href,
  (href) => {
    if (href && !destination.value) destination.value = href
  }
)

const total = computed(() => (parsed.value ? parsed.value.contacts.length : 0))
const skipped = computed(() => (parsed.value?.kind === 'vcard' ? parsed.value.skipped : []))
const skippedCount = computed(() => skipped.value.length)

const progressPercent = computed(() =>
  total.value ? Math.round((doneCount.value / total.value) * 100) : 0
)

interface PreviewRow {
  name: string
  email: string
  org: string
}

const previewRows = computed<PreviewRow[]>(() => {
  if (!parsed.value) return []
  if (parsed.value.kind === 'csv') {
    return parsed.value.contacts.map((c) => ({
      name: displayName(c),
      email: c.email1,
      org: c.organization
    }))
  }
  return parsed.value.contacts.map((c) => ({
    name: c.displayName,
    email: c.emails[0]?.value ?? '',
    org: c.organization ?? ''
  }))
})

function displayName(c: CsvContact): string {
  return c.displayName || [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email1 || '?'
}

function loadFile(file: File) {
  const reader = new FileReader()
  reader.onerror = () => {
    errors.value = [$gettext('Could not read file.')]
    parsed.value = null
  }
  reader.onload = (e) => {
    const text = e.target?.result as string
    try {
      if (/BEGIN:VCARD/i.test(text)) {
        const vcard = parseVCardFile(text)
        parsed.value = { kind: 'vcard', contacts: vcard.imported, skipped: vcard.skipped }
      } else {
        parsed.value = { kind: 'csv', contacts: parseThunderbirdCSV(text) }
      }
    } catch (err) {
      errors.value = [err instanceof Error ? err.message : $gettext('Could not parse the file.')]
      parsed.value = null
      return
    }
    // A file the parser understood but found nobody in is not a success: it
    // is usually the wrong file, or a CSV export without its header row.
    // Saying nothing leaves the dialog looking as if the click never landed.
    errors.value = parsed.value?.contacts.length
      ? []
      : [$gettext('No contacts found in that file.')]
    done.value = false
    doneCount.value = 0
  }
  reader.readAsText(file, 'utf-8')
}

function onFileChange(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) loadFile(file)
}

function onDrop(event: DragEvent) {
  const file = event.dataTransfer?.files?.[0]
  if (file) loadFile(file)
}

function onClose() {
  if (done.value) {
    emit('done')
  } else {
    emit('close')
  }
}

async function startImport() {
  importing.value = true
  done.value = false
  doneCount.value = 0
  // Reset for symmetry with the others, not because a stale value can be
  // observed: the confirm button is disabled once `done` is set and there is no
  // way back to the picker from the done state, so this function runs at most
  // once per mount - measured, dropping either line leaves the whole suite
  // green, and a test that pretended otherwise would be testing nothing.
  importedCount.value = 0
  alreadyCount.value = 0
  errors.value = []

  const bookUrl = destination.value || undefined

  try {
    if (!parsed.value) return

    // The two kinds differ in how a card is built and how it is named, and in
    // nothing else. They used to carry a copy each of the upload and the
    // report, and only the CSV copy was ever tested - measured: counting every
    // result as imported in the vCard branch left the whole suite green (#200).
    let items: { uid: string; vcard: string }[]
    let names: string[]
    if (parsed.value.kind === 'csv') {
      const group = defaultGroup.value.trim() || undefined
      items = parsed.value.contacts.map((csvContact) =>
        csvContactToVCard(csvContact, group, $gettext)
      )
      names = parsed.value.contacts.map((csvContact) => displayName(csvContact))
    } else {
      // vCard 4.0 is normalised to the 3.0 this app writes by rebuilding each
      // parsed card through the shared builder, so the stored format is uniform.
      items = parsed.value.contacts.map((c) => ({ uid: c.uid, vcard: contactToVCard(c) }))
      names = parsed.value.contacts.map((c) => c.displayName)
    }

    const results = await putContactsBatch(items, (done) => (doneCount.value = done), bookUrl)
    importedCount.value = results.filter((r) => !r.error && !r.exists).length
    alreadyCount.value = results.filter((r) => r.exists).length
    for (let i = 0; i < results.length; i++) {
      if (results[i].error) {
        errors.value.push(`${names[i]}: ${cardDAVMessage(results[i].error, $gettext)}`)
      }
    }
  } catch (err) {
    errors.value.push(cardDAVMessage(err, $gettext))
  } finally {
    importing.value = false
    done.value = true
  }
}
</script>

<style scoped>
.hidden-input {
  display: none;
}

.import-drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1rem;
  padding: 2.5rem;
  border: 2px dashed var(--oc-role-outline-variant);
  border-radius: 0.5rem;
  color: var(--oc-role-on-surface-variant);
  text-align: center;
}

.import-summary {
  font-weight: 600;
  margin: 0 0 1rem;
}

.import-skipped-summary {
  color: var(--oc-role-secondary);
  margin: 0 0 0.25rem;
}

.import-skipped-list {
  margin: 0 0 1rem;
  padding-left: 1.25rem;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.import-table-wrap {
  max-height: 300px;
  overflow-y: auto;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.375rem;
}

.import-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
}

.import-table th {
  padding: 0.5rem 0.75rem;
  text-align: left;
  font-weight: 600;
  background: var(--oc-role-surface-container-high);
  border-bottom: 1px solid var(--oc-role-outline-variant);
  position: sticky;
  top: 0;
}

.import-table td {
  padding: 0.4rem 0.75rem;
  border-bottom: 1px solid var(--oc-role-outline-variant);
}

.import-more {
  color: var(--oc-role-on-surface-variant);
  font-style: italic;
  text-align: center;
}

.import-options {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin: 0.75rem 0;
}

.import-option-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.9rem;
  cursor: pointer;
  user-select: none;
}

.import-progress {
  margin: 1rem 0;
}

.progress-bar {
  height: 6px;
  background: var(--oc-role-outline-variant);
  border-radius: 3px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: var(--oc-role-primary);
  transition: width 0.2s;
}

.progress-label {
  text-align: center;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0.5rem 0 0;
}

.import-errors {
  margin: 1rem 0;
  padding: 0.75rem;
  background: var(--oc-role-error-container);
  border-radius: 0.375rem;
  font-size: 0.85rem;
}

.import-errors-title {
  font-weight: 600;
  margin: 0 0 0.5rem;
}

.import-errors ul {
  margin: 0;
  padding-left: 1.25rem;
}

.import-done {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem 0;
  text-align: center;
}
</style>
