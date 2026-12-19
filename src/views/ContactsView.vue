<template>
  <div class="contacts-app">
    <!-- Header -->
    <div class="contacts-header">
      <h1 class="contacts-title">
        <oc-icon name="contacts-book" size="large" />
        {{ $gettext('Contacts') }}
        <span v-if="!loading && contacts.length" class="contacts-count">
          {{ contacts.length }}
        </span>
      </h1>

      <div class="contacts-toolbar">
        <!-- Search -->
        <oc-search-bar
          v-model="searchQuery"
          :label="$gettext('Search contacts')"
          :placeholder="$gettext('Search contacts…')"
          :button-hidden="true"
          :type-ahead="true"
          :is-filter="true"
          class="contacts-search"
        />

        <!-- Layout switch: table (list) or cards -->
        <div class="view-switch" role="group" :aria-label="$gettext('Layout')">
          <button
            type="button"
            class="view-switch-button"
            :class="{ 'is-active': viewMode === 'list' }"
            :aria-pressed="viewMode === 'list'"
            :title="$gettext('List')"
            @click="setViewMode('list')"
          >
            {{ $gettext('List') }}
          </button>
          <button
            type="button"
            class="view-switch-button"
            :class="{ 'is-active': viewMode === 'cards' }"
            :aria-pressed="viewMode === 'cards'"
            :title="$gettext('Cards')"
            @click="setViewMode('cards')"
          >
            {{ $gettext('Cards') }}
          </button>
        </div>

        <!-- New contact -->
        <oc-button
          :aria-label="$gettext('New contact')"
          appearance="filled"
          @click="showNew = true"
        >
          <oc-icon name="add" size="small" />
          {{ $gettext('New contact') }}
        </oc-button>

        <!-- Export -->
        <oc-button
          :aria-label="$gettext('Export contacts')"
          appearance="outline"
          :disabled="!people.length"
          @click="exportContacts"
        >
          <oc-icon name="download" size="small" />
          {{ $gettext('Export') }}
        </oc-button>

        <!-- Import -->
        <oc-button
          :aria-label="$gettext('Import contacts')"
          appearance="outline"
          @click="showImport = true"
        >
          <oc-icon name="upload" size="small" />
          {{ $gettext('Import') }}
        </oc-button>

        <!-- Address book picker: new contacts and imports land in the default book -->
        <select
          v-if="addressBooks.length > 1"
          v-model="selectedBookHref"
          class="oc-text-input address-book-select"
          :aria-label="$gettext('Address book for new contacts')"
        >
          <option v-for="book in addressBooks" :key="book.href" :value="book.href">
            {{ book.displayName }}
          </option>
        </select>

        <!-- Manage address books -->
        <oc-button
          :aria-label="$gettext('Manage address books')"
          :title="$gettext('Manage address books')"
          appearance="raw"
          @click="showManager = true"
        >
          <oc-icon name="folder" />
        </oc-button>

        <!-- Set default group -->
        <template v-if="contactsWithoutGroup.length && !settingGroup">
          <datalist id="known-groups-bulk">
            <option v-for="g in knownGroups" :key="g" :value="g" />
          </datalist>
          <input
            v-model="bulkGroup"
            type="text"
            list="known-groups-bulk"
            class="oc-text-input bulk-group-input"
            :placeholder="$gettext('Group name')"
          />
          <oc-button
            :aria-label="$gettext('Set group for contacts without group')"
            appearance="outline"
            :disabled="!bulkGroup.trim()"
            @click="setDefaultGroup"
          >
            <oc-icon name="group" size="small" />
            {{ $gettext('Set group (%{n})', { n: contactsWithoutGroup.length }) }}
          </oc-button>
        </template>
        <span v-if="settingGroup" class="group-progress">
          {{ $gettext('Updating…') }} {{ groupDone }} / {{ groupTotal }}
        </span>
        <span v-if="groupError" class="group-error">
          {{ groupError }}
        </span>

        <!-- Find duplicates -->
        <oc-button
          v-if="people.length"
          :aria-label="$gettext('Find duplicate contacts')"
          :title="$gettext('Find duplicate contacts')"
          appearance="raw"
          @click="openDuplicates"
        >
          <oc-icon name="git-merge" />
        </oc-button>

        <!-- Delete all -->
        <oc-button
          v-if="contacts.length"
          :aria-label="$gettext('Delete all contacts')"
          :title="$gettext('Delete all contacts')"
          appearance="raw"
          class="contacts-delete-all btn-destructive"
          @click="showDeleteAll = true"
        >
          <oc-icon name="delete-bin" />
        </oc-button>

        <!-- Reload -->
        <oc-button
          :aria-label="$gettext('Reload contacts')"
          :title="$gettext('Reload contacts')"
          appearance="raw"
          class="contacts-reload"
          @click="reloadContacts"
        >
          <oc-icon name="restart" />
        </oc-button>
      </div>
    </div>

    <!-- New contact dialog -->
    <new-contact-dialog v-if="showNew" @close="showNew = false" @created="onCreated" />

    <!-- Import dialog -->
    <import-dialog v-if="showImport" @close="showImport = false" @done="onImportDone" />

    <!-- Address book manager -->
    <address-book-manager v-if="showManager" @close="showManager = false" />

    <!-- Duplicates dialog -->
    <duplicates-dialog
      v-if="showDuplicates"
      :groups="duplicateGroups"
      @close="showDuplicates = false"
      @merged="onMerged"
    />

    <!-- Delete all confirmation dialog -->
    <oc-modal
      v-if="showDeleteAll"
      :title="$gettext('Delete all contacts')"
      :button-cancel-text="$gettext('Cancel')"
      show-cancel-action
      :button-confirm-text="deleting ? $gettext('Deleting…') : $gettext('Delete all')"
      :button-confirm-disabled="deleting"
      element-class="modal-destructive"
      @cancel="showDeleteAll = false"
      @confirm="deleteAll"
    >
      <template #content>
        <p>
          {{
            $ngettext(
              'This will permanently delete the only contact. This cannot be undone.',
              'This will permanently delete all %{n} contacts. This cannot be undone.',
              contacts.length,
              { n: contacts.length }
            )
          }}
        </p>
        <div v-if="deleting" class="delete-progress">
          <div class="progress-bar">
            <div
              class="progress-fill"
              :style="{ width: deleteTotal ? (deleteDone / deleteTotal) * 100 + '%' : '0%' }"
            />
          </div>
          <p class="progress-label">{{ deleteDone }} / {{ deleteTotal }}</p>
        </div>
        <p v-if="deleteError" class="delete-error">{{ deleteError }}</p>
      </template>
    </oc-modal>

    <!-- Delete selected confirmation dialog -->
    <oc-modal
      v-if="showDeleteSelected"
      :title="$gettext('Delete selected contacts')"
      :button-confirm-text="deletingSelected ? $gettext('Deleting…') : $gettext('Delete')"
      :button-confirm-disabled="deletingSelected"
      element-class="modal-destructive"
      show-cancel-action
      @cancel="showDeleteSelected = false"
      @confirm="deleteSelected"
    >
      <template #content>
        <p>
          {{
            $gettext('This will permanently delete the selected contacts. This cannot be undone.')
          }}
        </p>
        <div v-if="deletingSelected" class="delete-progress">
          <div class="progress-bar">
            <div
              class="progress-fill"
              :style="{ width: selectedTotal ? (selectedDone / selectedTotal) * 100 + '%' : '0%' }"
            />
          </div>
          <p class="progress-label">{{ selectedDone }} / {{ selectedTotal }}</p>
        </div>
        <p v-if="selectedError" class="delete-error">{{ selectedError }}</p>
      </template>
    </oc-modal>

    <!-- Selection action bar -->
    <div v-if="selectedCount" class="selection-bar">
      <span class="selection-count">
        {{
          $ngettext('1 contact selected', '%{n} contacts selected', selectedCount, {
            n: selectedCount
          })
        }}
      </span>
      <oc-button appearance="outline" size="small" @click="clearSelection">
        <oc-icon name="close" size="small" />
        {{ $gettext('Clear selection') }}
      </oc-button>
      <oc-button
        appearance="filled"
        class="btn-destructive"
        size="small"
        @click="showDeleteSelected = true"
      >
        <oc-icon name="delete-bin" size="small" />
        {{ $gettext('Delete') }}
      </oc-button>
    </div>

    <!-- Error -->
    <oc-info-drop
      v-if="error"
      class="contacts-error"
      :title="$gettext('Could not load contacts')"
      :text="errorMessage"
    />

    <!-- Loading -->
    <div v-if="loading" class="contacts-loading">
      <oc-spinner :aria-label="$gettext('Loading contacts…')" size="medium" />
      <span>{{ $gettext('Loading contacts…') }}</span>
    </div>

    <!-- Empty state -->
    <div
      v-else-if="filteredPeople.length === 0 && filteredGroups.length === 0"
      class="contacts-empty"
    >
      <oc-icon name="contacts-book" size="xxlarge" color="var(--oc-color-text-muted)" />
      <p v-if="searchQuery">
        {{ $gettext('No contacts match your search.') }}
      </p>
      <p v-else>
        {{ $gettext('No contacts found.') }}
      </p>
    </div>

    <!-- Groups + people -->
    <template v-else>
      <!-- Group cards (KIND:group): a container of members, not a person -->
      <section v-if="filteredGroups.length" class="groups-section" :aria-label="$gettext('Groups')">
        <h2 class="groups-title">{{ $gettext('Groups') }}</h2>
        <ul class="groups-list">
          <li v-for="group in filteredGroups" :key="group.uid" class="group-item">
            <button type="button" class="group-name" @click="openContact(group)">
              {{ group.displayName }}
            </button>
            <span class="contact-badge">{{ $gettext('Group') }}</span>
            <span class="group-members">
              <template v-for="({ member, contact }, i) in groupMembers(group)" :key="member">
                <button
                  v-if="contact"
                  type="button"
                  class="group-member-link"
                  @click="openContact(contact)"
                >
                  {{ contact.displayName }}
                </button>
                <span v-else class="group-member-unknown">{{ memberUid(member) }}</span>
                <span v-if="i < (group.members?.length ?? 0) - 1" class="group-member-sep">, </span>
              </template>
            </span>
          </li>
        </ul>
      </section>

      <!-- Card grid -->
      <div
        v-if="viewMode === 'cards' && filteredPeople.length"
        class="contacts-cards"
        role="group"
        :aria-label="$gettext('Contacts')"
      >
        <article
          v-for="contact in filteredPeople"
          :key="contact.uid"
          class="contact-card"
          role="button"
          tabindex="0"
          @click="openContact(contact)"
          @keyup.enter="openContact(contact)"
          @keyup.space.prevent="openContact(contact)"
        >
          <input
            type="checkbox"
            class="card-select"
            :checked="isSelected(contact.uid)"
            :aria-label="$gettext('Select %{name}', { name: contact.displayName })"
            @click.stop="toggleSelect(contact.uid, $event)"
          />
          <div class="card-head">
            <div
              class="avatar avatar-lg"
              :style="avatarStyle(contact)"
              :aria-hidden="!!contact.photoUrl"
            >
              <img
                v-if="contact.photoUrl"
                :src="contact.photoUrl"
                :alt="contact.displayName"
                class="avatar-img"
              />
              <span v-else class="avatar-initials">{{ initials(contact) }}</span>
            </div>
            <div class="card-title-block">
              <span class="contact-name">{{ contact.displayName }}</span>
              <span v-if="contact.title" class="contact-title">{{ contact.title }}</span>
              <span v-if="contact.organization" class="card-org">{{ contact.organization }}</span>
            </div>
          </div>

          <div v-if="contact.emails.length || contact.phones.length" class="card-lines">
            <a
              v-if="contact.emails.length"
              :href="mailtoHref(contact.emails[0].value)"
              class="contact-link card-line"
              @click.stop
            >
              <oc-icon name="mail" size="small" />
              <span class="card-line-text">{{ contact.emails[0].value }}</span>
            </a>
            <a
              v-if="contact.phones.length"
              :href="telHref(contact.phones[0].value)"
              class="contact-link card-line"
              @click.stop
            >
              <oc-icon name="phone" size="small" />
              <span class="card-line-text">{{ contact.phones[0].value }}</span>
            </a>
          </div>

          <div v-if="contact.categories?.length" class="contact-categories card-categories">
            <span v-for="cat in contact.categories" :key="cat" class="contact-category-chip">{{
              cat
            }}</span>
          </div>
        </article>
      </div>

      <!-- Contact table -->
      <div v-else-if="filteredPeople.length" class="contacts-table-wrapper">
        <table class="contacts-table">
          <caption class="sr-only">
            {{
              $gettext('Contacts')
            }}
          </caption>
          <thead>
            <tr>
              <th class="col-select">
                <input
                  type="checkbox"
                  class="select-all-checkbox"
                  :checked="allSelected"
                  :indeterminate="someSelected"
                  :aria-label="$gettext('Select all')"
                  @change="toggleSelectAll"
                />
              </th>
              <th class="col-avatar" aria-hidden="true"></th>
              <th
                v-for="col in columns"
                :key="col.key"
                :class="col.sortable === false ? '' : 'col-sortable'"
                :aria-sort="
                  col.sortable !== false && sortKey === col.key
                    ? sortAsc
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                "
                @click="col.sortable !== false && setSort(col.key as typeof sortKey)"
              >
                <span class="col-label">
                  {{ col.label }}
                  <oc-icon
                    v-if="col.sortable !== false && sortKey === col.key"
                    :name="sortAsc ? 'arrow-up-s' : 'arrow-down-s'"
                    size="small"
                    class="col-sort-icon"
                  />
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="contact in filteredPeople"
              :key="contact.uid"
              class="contact-row"
              @click="openContact(contact)"
            >
              <!-- Select -->
              <td class="col-select">
                <input
                  type="checkbox"
                  :checked="isSelected(contact.uid)"
                  :aria-label="$gettext('Select %{name}', { name: contact.displayName })"
                  @click.stop="toggleSelect(contact.uid, $event)"
                />
              </td>
              <!-- Avatar -->
              <td class="col-avatar">
                <div class="avatar" :style="avatarStyle(contact)" :aria-hidden="!!contact.photoUrl">
                  <img
                    v-if="contact.photoUrl"
                    :src="contact.photoUrl"
                    :alt="contact.displayName"
                    class="avatar-img"
                  />
                  <span v-else class="avatar-initials">{{ initials(contact) }}</span>
                </div>
              </td>

              <!-- Name -->
              <td class="col-name">
                <button type="button" class="contact-name" @click.stop="openContact(contact)">
                  {{ contact.displayName }}
                </button>
                <span v-if="contact.title" class="contact-title">{{ contact.title }}</span>
              </td>

              <!-- Groups -->
              <td class="col-groups">
                <span v-if="contact.categories?.length" class="contact-categories">
                  <span
                    v-for="cat in contact.categories"
                    :key="cat"
                    class="contact-category-chip"
                    >{{ cat }}</span
                  >
                </span>
                <span v-else class="text-muted">–</span>
              </td>

              <!-- Organisation -->
              <td class="col-org">{{ contact.organization ?? '–' }}</td>

              <!-- Primary email -->
              <td class="col-email">
                <a
                  v-if="contact.emails.length"
                  :href="mailtoHref(contact.emails[0].value)"
                  class="contact-link"
                  @click.stop
                >
                  {{ contact.emails[0].value }}
                </a>
                <span v-else class="text-muted">–</span>
              </td>

              <!-- Primary phone -->
              <td class="col-phone">
                <a
                  v-if="contact.phones.length"
                  :href="telHref(contact.phones[0].value)"
                  class="contact-link"
                  @click.stop
                >
                  {{ contact.phones[0].value }}
                </a>
                <span v-else class="text-muted">–</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <footer class="contacts-footer">
      © 2026
      <a href="https://linux-nerds.org" target="_blank" rel="noopener noreferrer"
        >linux-nerds.org</a
      >
      · {{ $gettext('Contacts') }} v{{ appVersion }}
    </footer>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { version as appVersion } from '../../package.json'
import { useRouter, useUserStore, useAuthStore } from '@opencloud-eu/web-pkg'
import { useGettext } from 'vue3-gettext'
import { useCardDAV } from '../composables/useCardDAV'
import { useContactStore } from '../composables/useContactStore'
import { contactToVCard } from '../utils/vcard-builder'
import { mailtoHref, telHref } from '../utils/links'
import { exportContactsToCSV } from '../utils/csv-exporter'
import { cardDAVMessage } from '../utils/carddav-error'
import ImportDialog from '../components/ImportDialog.vue'
import NewContactDialog from '../components/NewContactDialog.vue'
import DuplicatesDialog from '../components/DuplicatesDialog.vue'
import AddressBookManager from '../components/AddressBookManager.vue'
import type { Contact } from '../types/contact'
import { APP_ID } from '../config'
import { findDuplicates } from '../utils/duplicates'
import type { DuplicateGroup } from '../utils/duplicates'

const { $gettext, $ngettext } = useGettext()
const {
  loading,
  error,
  loadContacts,
  updateContactsBatch,
  deleteAllContacts,
  deleteContactsBatch,
  discardAppTokens,
  addressBooks,
  defaultBook,
  setDefaultBook
} = useCardDAV()
const {
  contacts,
  people,
  groups,
  knownGroups,
  memberUid,
  resolveMember,
  setNavigationList,
  setContacts
} = useContactStore()
const router = useRouter()

// The composable reports the error itself, not a sentence: what a 403 or a 507
// should say depends on the language the app is running in, which only a
// component knows.
const errorMessage = computed(() => (error.value ? cardDAVMessage(error.value, $gettext) : ''))

const settingGroup = ref(false)
const groupDone = ref(0)
const groupTotal = ref(0)
const groupError = ref<string | null>(null)
// Empty, for the same reason as the new-contact form: the button next to it
// stays disabled until the user types or picks a group from the datalist.
const bulkGroup = ref('')

const contactsWithoutGroup = computed(() =>
  people.value.filter((c) => !c.categories?.length && c.href)
)

async function setDefaultGroup() {
  settingGroup.value = true
  groupDone.value = 0
  groupTotal.value = contactsWithoutGroup.value.length
  groupError.value = null

  try {
    const updated = contactsWithoutGroup.value.map((c) => ({
      ...c,
      categories: [bulkGroup.value.trim()]
    }))

    const items = updated.map((c) => ({ href: c.href!, vcard: contactToVCard(c), etag: c.etag }))
    const results = await updateContactsBatch(items, (done) => {
      groupDone.value = done
    })

    // Only apply updates that succeeded on the server
    const succeeded = results.filter((r) => !r.error && !r.conflict)
    const failed = results.filter((r) => r.error)
    const conflicts = results.filter((r) => r.conflict)
    const byHref = new Map(
      updated.filter((c) => succeeded.some((r) => r.href === c.href!)).map((c) => [c.href!, c])
    )
    const etagByHref = new Map(succeeded.filter((r) => r.etag).map((r) => [r.href, r.etag!]))
    setContacts(
      contacts.value.map((c) => {
        const u = byHref.get(c.href!)
        if (!u) return c
        // Keep the fresh ETag so the next edit is protected too.
        return { ...u, etag: etagByHref.get(c.href!) ?? u.etag }
      })
    )
    if (conflicts.length) {
      groupError.value = $ngettext(
        '1 contact was changed on the server or on another device. Reload the contacts to get its current version.',
        '%{n} contacts were changed on the server or on another device. Reload the contacts to get their current version.',
        conflicts.length,
        { n: conflicts.length }
      )
    } else if (failed.length) {
      groupError.value = $ngettext(
        '1 contact could not be updated.',
        '%{n} contacts could not be updated.',
        failed.length,
        { n: failed.length }
      )
    }
  } finally {
    settingGroup.value = false
  }
}

const showDuplicates = ref(false)
const duplicateGroups = ref<DuplicateGroup[]>([])

function openDuplicates() {
  duplicateGroups.value = findDuplicates(people.value)
  showDuplicates.value = true
}

async function onMerged() {
  clearSelection()
  await loadContacts()
  duplicateGroups.value = findDuplicates(people.value)
}

const searchQuery = ref('')
const sortKey = ref<'displayName' | 'organization' | 'email' | 'phone'>('displayName')
const sortAsc = ref(true)

// The layout choice is per browser and remembered: the table stays the default,
// cards are opt-in.
const VIEW_MODE_STORAGE_KEY = 'opencloud-contacts.view-mode'
type ViewMode = 'list' | 'cards'

function storedViewMode(): ViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'cards' ? 'cards' : 'list'
  } catch {
    return 'list'
  }
}

const viewMode = ref<ViewMode>(storedViewMode())

function setViewMode(mode: ViewMode) {
  viewMode.value = mode
  try {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
  } catch {
    // Storage unavailable (private mode, quota): the choice simply is not remembered.
  }
}
const showImport = ref(false)
const showNew = ref(false)
const showDeleteAll = ref(false)
const showManager = ref(false)
const deleting = ref(false)
const deleteDone = ref(0)
const deleteTotal = ref(0)
const deleteError = ref<string | null>(null)

// The book new contacts and imports land in. Read/write through the default:
// the select shows the current default and changing it persists the choice.
const selectedBookHref = computed<string>({
  get: () => defaultBook.value?.href ?? '',
  set: (href) => {
    const book = addressBooks.value.find((b) => b.href === href)
    if (book) setDefaultBook(book)
  }
})

function exportContacts() {
  const csv = exportContactsToCSV(people.value)
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `contacts-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

async function onImportDone() {
  showImport.value = false
  clearSelection()
  await loadContacts()
}

/** Reload from the server: the rows may change, so the selection goes first. */
function reloadContacts() {
  clearSelection()
  loadContacts()
}

async function deleteAll() {
  deleting.value = true
  deleteDone.value = 0
  deleteTotal.value = 0
  deleteError.value = null
  try {
    await deleteAllContacts((done, total) => {
      deleteDone.value = done
      deleteTotal.value = total
    })
    // Only clear the store if the server operation completed without throwing
    setContacts([])
    showDeleteAll.value = false
  } catch (err) {
    // Do not clear local store — server state is uncertain
    deleteError.value = cardDAVMessage(err, $gettext)
  } finally {
    deleting.value = false
  }
}

// --- Multi-select (#56) ---------------------------------------------------
// Selection is a view concern: it records which rows are checked right now,
// not anything about the contacts themselves, so it lives here rather than in
// the store. It is cleared whenever the visible set changes (reload, filter),
// because a checkbox the user can no longer see is how they delete the wrong
// people.

const selectedUids = ref<string[]>([])
const lastSelectedUid = ref<string | null>(null)

const selectedCount = computed(() => selectedUids.value.length)

const selectedContacts = computed(() =>
  selectedUids.value
    .map((uid) => contacts.value.find((c) => c.uid === uid))
    .filter((c): c is Contact => !!c && !!c.href)
)

const allSelected = computed(
  () => filteredPeople.value.length > 0 && filteredPeople.value.every((c) => isSelected(c.uid))
)
const someSelected = computed(() => selectedCount.value > 0 && !allSelected.value)

function isSelected(uid: string): boolean {
  return selectedUids.value.includes(uid)
}

function clearSelection() {
  selectedUids.value = []
  lastSelectedUid.value = null
}

function toggleSelect(uid: string, event?: MouseEvent) {
  // Shift+click selects the range between the last toggled row and this one,
  // over the visible (filtered) list only, so a hidden row is never added.
  if (event?.shiftKey && lastSelectedUid.value) {
    const uids = filteredPeople.value.map((c) => c.uid)
    const from = uids.indexOf(lastSelectedUid.value)
    const to = uids.indexOf(uid)
    if (from !== -1 && to !== -1) {
      const [start, end] = from < to ? [from, to] : [to, from]
      const next = new Set(selectedUids.value)
      for (let i = start; i <= end; i++) next.add(uids[i])
      selectedUids.value = [...next]
      lastSelectedUid.value = uid
      return
    }
  }
  if (isSelected(uid)) {
    selectedUids.value = selectedUids.value.filter((u) => u !== uid)
  } else {
    selectedUids.value = [...selectedUids.value, uid]
  }
  lastSelectedUid.value = uid
}

function toggleSelectAll() {
  if (allSelected.value) {
    clearSelection()
  } else {
    selectedUids.value = filteredPeople.value.map((c) => c.uid)
    lastSelectedUid.value = null
  }
}

// The selection must not outlive the list it was made against: a filter
// change hides rows. Reloads and user switches clear it where they replace the
// contacts (see the user-store watcher and reloadContacts below), because a
// blanket watcher on the contacts reference would also wipe the failures a bulk
// delete deliberately leaves selected.
watch(searchQuery, () => clearSelection())

const showDeleteSelected = ref(false)
const deletingSelected = ref(false)
const selectedDone = ref(0)
const selectedTotal = ref(0)
const selectedError = ref<string | null>(null)

async function deleteSelected() {
  const items = selectedContacts.value.map((c) => ({ href: c.href!, etag: c.etag }))
  if (!items.length) return

  deletingSelected.value = true
  selectedDone.value = 0
  selectedTotal.value = items.length
  selectedError.value = null

  try {
    const results = await deleteContactsBatch(items, (done) => {
      selectedDone.value = done
    })

    const failed = results.filter((r) => r.error || r.conflict)
    const failedHrefs = new Set(failed.map((r) => r.href))
    const succeededHrefs = new Set(
      results.filter((r) => !r.error && !r.conflict).map((r) => r.href)
    )

    // Remove only what the server actually deleted; a failed href stays in the
    // store so a reload can tell the user what is really there.
    if (succeededHrefs.size) {
      setContacts(contacts.value.filter((c) => !succeededHrefs.has(c.href!)))
    }

    // Keep only the failures selected: the ones that went are gone, the ones
    // that did not stay checked so the user can retry or reload.
    selectedUids.value = selectedUids.value.filter((uid) => {
      const c = contacts.value.find((cc) => cc.uid === uid)
      return c && failedHrefs.has(c.href!)
    })
    lastSelectedUid.value = null

    if (failed.length) {
      selectedError.value = $ngettext(
        '1 contact could not be deleted.',
        '%{n} contacts could not be deleted.',
        failed.length,
        { n: failed.length }
      )
    } else {
      showDeleteSelected.value = false
    }
  } catch (err) {
    selectedError.value = cardDAVMessage(err, $gettext)
  } finally {
    deletingSelected.value = false
  }
}

/** A group's members resolved to their loaded contacts, in card order. */
function groupMembers(group: Contact): { member: string; contact?: Contact }[] {
  return (group.members ?? []).map((member) => ({ member, contact: resolveMember(member) }))
}

function onCreated(contact: Contact) {
  showNew.value = false
  openContact(contact)
}

function openContact(contact: Contact) {
  setNavigationList(filteredPeople.value)
  router.push(`/${APP_ID}/contact/${encodeURIComponent(contact.uid)}`)
}

const columns = computed(() => [
  { key: 'displayName' as const, label: $gettext('Name') },
  { key: 'groups' as const, label: $gettext('Groups'), sortable: false },
  { key: 'organization' as const, label: $gettext('Organisation') },
  { key: 'email' as const, label: $gettext('Email') },
  { key: 'phone' as const, label: $gettext('Phone') }
])

function setSort(key: typeof sortKey.value) {
  if (sortKey.value === key) {
    sortAsc.value = !sortAsc.value
  } else {
    sortKey.value = key
    sortAsc.value = true
  }
}

function contactSortValue(c: Contact): string {
  switch (sortKey.value) {
    case 'displayName':
      return c.displayName.toLowerCase()
    case 'organization':
      return (c.organization ?? '').toLowerCase()
    case 'email':
      return (c.emails[0]?.value ?? '').toLowerCase()
    case 'phone':
      return (c.phones[0]?.value ?? '').toLowerCase()
    default:
      return ''
  }
}

function matchesQuery(c: Contact, q: string): boolean {
  return (
    c.displayName.toLowerCase().includes(q) ||
    c.organization?.toLowerCase().includes(q) ||
    c.emails.some((e) => e.value.toLowerCase().includes(q)) ||
    c.phones.some((p) => p.value.toLowerCase().includes(q)) ||
    c.categories?.some((g) => g.toLowerCase().includes(q))
  )
}

// The contact list shows people only; group cards are rendered in their own
// section so a group is never mistaken for a person.
const filteredPeople = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const list = q ? people.value.filter((c) => matchesQuery(c, q)) : [...people.value]

  list.sort((a, b) => {
    const av = contactSortValue(a)
    const bv = contactSortValue(b)
    const cmp = av.localeCompare(bv, undefined, { sensitivity: 'base' })
    return sortAsc.value ? cmp : -cmp
  })

  return list
})

const filteredGroups = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return groups.value
  return groups.value.filter((g) => g.displayName.toLowerCase().includes(q))
})

/** Consistent color from string */
function stringToColor(str: string): string {
  const palette = [
    '#0063BE',
    '#006F67',
    '#9B4D00',
    '#7B2D8B',
    '#C31F39',
    '#00647A',
    '#4A6741',
    '#7A4700',
    '#2B5EA7',
    '#8A3B6B'
  ]
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash)
  }
  return palette[Math.abs(hash) % palette.length]
}

function initials(contact: Contact): string {
  const first = contact.firstName?.charAt(0) ?? contact.displayName.charAt(0)
  const last = contact.lastName?.charAt(0) ?? contact.displayName.charAt(1) ?? ''
  return (first + last).toUpperCase()
}

function avatarStyle(contact: Contact): Record<string, string> {
  if (contact.photoUrl) return {}
  return { backgroundColor: stringToColor(contact.displayName) }
}

const userStore = useUserStore()
const authStore = useAuthStore()

// Track which user's contacts are currently loaded so we can detect switches
// reliably regardless of whether userId or accessToken changes first.
const lastLoadedUserId = ref<string | null>(null)

watch(
  () => [userStore.user?.id, authStore.accessToken] as const,
  ([userId, token]) => {
    if (!userId) {
      // Logged out — clear contacts and drop/revoke the app token
      clearSelection()
      setContacts([])
      discardAppTokens()
      lastLoadedUserId.value = null
      return
    }
    if (!token) return // access token not yet available — wait for next tick
    if (userId !== lastLoadedUserId.value) {
      if (lastLoadedUserId.value) {
        // Different user — clear stale contacts and the previous user's app token
        clearSelection()
        setContacts([])
        discardAppTokens()
        lastLoadedUserId.value = userId
        loadContacts()
      } else {
        // Fresh mount or re-login — only reload if store is empty
        lastLoadedUserId.value = userId
        if (contacts.value.length === 0) loadContacts()
      }
    }
  },
  { immediate: true }
)
</script>

<style scoped>
.contacts-app {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 1.5rem 2rem;
  position: relative;
  overflow: hidden;
}

/* --- Header --- */
.contacts-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-bottom: 1.5rem;
}

.contacts-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 1.5rem;
  font-weight: 600;
  margin: 0;
  color: var(--oc-color-text-default);
}

.contacts-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.75rem;
  height: 1.5rem;
  padding: 0 0.5rem;
  border-radius: 999px;
  background: var(--oc-color-swatch-brand-default);
  color: #fff;
  font-size: 0.8rem;
  font-weight: 700;
}

.contacts-toolbar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.contacts-search {
  width: 22rem;
}

/* --- States --- */
.contacts-loading,
.contacts-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  flex: 1;
  color: var(--oc-color-text-muted);
  padding: 4rem 0;
}

.contacts-error {
  margin-bottom: 1rem;
}

/* Visually hidden, still announced: the table caption labels the table for a
   screen reader without adding a visible heading that repeats the page title. */
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

/* --- Table --- */
.contacts-table-wrapper {
  overflow: auto;
  flex: 1;
  border-radius: 0.5rem;
  border: 1px solid var(--oc-color-border);
}

.contacts-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}

.contacts-table thead {
  position: sticky;
  top: 0;
  background: var(--oc-color-background-highlight);
  z-index: 1;
}

.contacts-table th {
  padding: 0.6rem 1rem;
  text-align: left;
  font-weight: 600;
  color: var(--oc-color-text-muted);
  border-bottom: 2px solid var(--oc-color-border);
  white-space: nowrap;
}

.col-sortable {
  cursor: pointer;
  user-select: none;
}

.col-sortable:hover .col-label {
  color: var(--oc-color-swatch-brand-default);
}

.col-label {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

.col-avatar {
  width: 3rem;
  padding-left: 1rem;
}

/* --- Rows --- */
.contact-row {
  cursor: pointer;
  border-bottom: 1px solid var(--oc-color-border);
  transition: background 0.12s;
}

.contact-row:hover,
.contact-row:focus {
  background: var(--oc-color-background-highlight);
  outline: none;
}

.contact-row td {
  padding: 0.65rem 1rem;
  vertical-align: middle;
}

/* --- Avatar --- */
.avatar {
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
}

.avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.avatar-initials {
  font-size: 0.85rem;
  font-weight: 700;
  color: #fff;
  line-height: 1;
}

/* --- Name column --- */
.col-name {
  min-width: 14rem;
}

.contact-name {
  display: block;
  font-weight: 600;
  color: var(--oc-color-text-default);
}

/* In the table the name is a real button, so the keyboard and the screen
   reader get one control per row with the contact's name as its whole
   accessible name. It is styled down to look like the text it replaced, but
   it keeps a focus ring, since it is now the row's tab stop. */
button.contact-name {
  padding: 0;
  text-align: left;
  background: none;
  border: none;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
button.contact-name:focus-visible {
  outline: 2px solid var(--oc-color-swatch-primary-default);
  outline-offset: 2px;
}

.contact-title {
  display: block;
  font-size: 0.78rem;
  color: var(--oc-color-text-muted);
  margin-top: 0.1rem;
}

.contact-categories {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin-top: 0.2rem;
}

.contact-category-chip {
  display: inline-block;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 600;
  background: var(--oc-color-swatch-brand-default) !important;
  color: #fff !important;
  line-height: 1.6;
}

.contact-link {
  color: var(--oc-color-swatch-brand-default);
  text-decoration: none;
}

.contact-link:hover {
  text-decoration: underline;
}

.group-progress {
  font-size: 0.85rem;
  color: var(--oc-color-text-muted);
  white-space: nowrap;
}

.text-muted {
  color: var(--oc-color-text-muted);
}

.contact-badge {
  display: inline-block;
  margin-left: 0.4rem;
  padding: 0 0.4rem;
  border-radius: 4px;
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  background: var(--oc-color-background-highlight);
  color: var(--oc-color-text-muted);
  vertical-align: middle;
}

.bulk-group-input {
  width: 10rem;
  height: 2rem;
  font-size: 0.875rem;
}

.address-book-select {
  max-width: 12rem;
  height: 2rem;
  font-size: 0.875rem;
  border-radius: 0.25rem;
  padding: 0 0.4rem;
  border: 1px solid #999;
  background: #f5f5f5;
  color: #1a1a1a;
}

@media (prefers-color-scheme: dark) {
  .address-book-select {
    background: #2a2a2a;
    color: #e8e8e8;
    border-color: #666;
  }
}

.delete-progress {
  margin-top: 1rem;
}

.delete-error {
  margin-top: 0.75rem;
  color: var(--oc-color-swatch-danger-default);
  font-size: 0.875rem;
}

.progress-bar {
  height: 6px;
  background: var(--oc-color-border);
  border-radius: 3px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: var(--oc-color-swatch-danger-default);
  transition: width 0.2s;
}

.progress-label {
  text-align: center;
  font-size: 0.85rem;
  color: var(--oc-color-text-muted);
  margin: 0.5rem 0 0;
}

.contacts-footer {
  margin-top: auto;
  padding: 0.75rem 1rem;
  font-size: 0.75rem;
  color: var(--oc-color-text-muted);
  text-align: center;
}

.contacts-footer a {
  color: var(--oc-color-text-muted);
  text-decoration: none;
}

.contacts-footer a:hover {
  text-decoration: underline;
}

/* --- Layout switch --- */
.view-switch {
  display: inline-flex;
  border: 1px solid var(--oc-color-border);
  border-radius: 0.375rem;
  overflow: hidden;
}

.view-switch-button {
  border: 0;
  padding: 0.35rem 0.7rem;
  font-size: 0.8rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  background: transparent;
  color: var(--oc-color-text-muted);
  transition:
    background 0.12s,
    color 0.12s;
}

.view-switch-button:hover {
  color: var(--oc-color-text-default);
}

.view-switch-button.is-active {
  background: var(--oc-color-swatch-brand-default);
  color: #fff;
}

.view-switch-button:focus-visible {
  outline: 2px solid var(--oc-color-swatch-brand-default);
  outline-offset: -2px;
}

/* --- Card grid --- */
.contacts-cards {
  flex: 1;
  overflow: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: 0.75rem;
  align-content: start;
  padding-bottom: 0.5rem;
}

.contact-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  padding: 0.9rem;
  border: 1px solid var(--oc-color-border);
  border-radius: 0.5rem;
  cursor: pointer;
  transition:
    background 0.12s,
    border-color 0.12s;
}

.contact-card:hover,
.contact-card:focus {
  background: var(--oc-color-background-highlight);
  border-color: var(--oc-color-swatch-brand-default);
  outline: none;
}

.card-head {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
}

.avatar-lg {
  width: 3rem;
  height: 3rem;
}

.avatar-lg .avatar-initials {
  font-size: 1.05rem;
}

.card-title-block {
  min-width: 0;
}

.card-title-block .contact-name,
.card-title-block .contact-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-org {
  display: block;
  margin-top: 0.1rem;
  font-size: 0.78rem;
  color: var(--oc-color-text-default);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-lines {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.card-line {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.8rem;
  min-width: 0;
}

.card-line-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-categories {
  margin-top: auto;
}

/* --- Selection --- */
.selection-bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  margin-bottom: 0.75rem;
  border-radius: 0.375rem;
  background: var(--oc-color-background-highlight);
  border: 1px solid var(--oc-color-border);
}

.selection-count {
  flex: 1;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--oc-color-text-default);
}

.col-select {
  width: 2.25rem;
  padding-left: 1rem;
}

.select-all-checkbox,
.card-select {
  width: 1rem;
  height: 1rem;
  cursor: pointer;
  vertical-align: middle;
}

.card-select {
  position: absolute;
  top: 0.75rem;
  right: 0.75rem;
  z-index: 1;
}

/* --- Groups section --- */
.groups-section {
  margin-bottom: 1.5rem;
}

.groups-title {
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--oc-color-text-muted);
  margin: 0 0 0.75rem;
}

.groups-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.group-item {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.4rem 0.75rem;
  border: 1px solid var(--oc-color-border);
  border-radius: 0.5rem;
  background: var(--oc-color-background-highlight);
  max-width: 100%;
}

.group-name {
  border: 0;
  background: transparent;
  padding: 0;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--oc-color-text-default);
  cursor: pointer;
}

.group-name:hover {
  color: var(--oc-color-swatch-brand-default);
  text-decoration: underline;
}

.group-members {
  font-size: 0.85rem;
  color: var(--oc-color-text-muted);
}

.group-member-link {
  border: 0;
  background: transparent;
  padding: 0;
  font-size: inherit;
  color: var(--oc-color-swatch-brand-default);
  cursor: pointer;
  text-decoration: none;
}

.group-member-link:hover {
  text-decoration: underline;
}

.group-member-unknown {
  color: var(--oc-color-text-muted);
}

.group-member-sep {
  color: var(--oc-color-text-muted);
}
</style>
