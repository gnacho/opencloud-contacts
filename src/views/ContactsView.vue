<template>
  <div class="contacts-app">
    <UpdateBanner />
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

        <!-- Everything that is not daily use lives behind one button, so the
             toolbar is search, layout and "new" instead of twelve controls. -->
        <details class="toolbar-more">
          <summary class="toolbar-more-button" :aria-label="$gettext('More actions')">
            <oc-icon name="more-2" />
            <span class="toolbar-more-label">{{ $gettext('More') }}</span>
          </summary>
          <div class="toolbar-more-menu">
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

            <!-- Manage address books -->
            <oc-button
              :aria-label="$gettext('Manage address books')"
              :title="$gettext('Manage address books')"
              appearance="raw"
              @click="showManager = true"
            >
              <oc-icon name="folder" />
              {{ $gettext('Manage address books') }}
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
            <span v-for="note in groupNotices" :key="note" class="group-error">
              {{ note }}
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
              {{ $gettext('Find duplicate contacts') }}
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
              {{ $gettext('Delete all contacts') }}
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
              {{ $gettext('Reload contacts') }}
            </oc-button>
          </div>
        </details>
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

    <!-- Move selected to another address book -->
    <oc-modal
      v-if="showMove"
      :title="$gettext('Move to another address book')"
      :button-confirm-text="moving ? $gettext('Moving…') : $gettext('Move')"
      :button-confirm-disabled="moving || !moveTarget"
      show-cancel-action
      @cancel="showMove = false"
      @confirm="moveSelected"
    >
      <template #content>
        <!-- Said before the move, not after: the destination book looks like a
             fresh start, and somebody moving a contact to get away from its
             history would find out by arriving with it. Only when the CRM is
             on, because promising notes to a user whose server has no `prm`
             module is describing a feature they do not have. -->
        <p v-if="crm.enabled.value" class="move-note">
          {{ $gettext('Notes, reminders, interactions and the rest of the history move with it.') }}
        </p>
        <label class="move-label" for="move-target">
          {{ $gettext('Destination address book') }}
        </label>
        <select id="move-target" v-model="moveTarget" class="oc-text-input move-select">
          <option v-for="book in addressBooks" :key="book.href" :value="book.href">
            {{ book.displayName }}
          </option>
        </select>
        <div v-if="moving" class="delete-progress">
          <div class="progress-bar">
            <div
              class="progress-fill"
              :style="{ width: moveTotal ? (moveDone / moveTotal) * 100 + '%' : '0%' }"
            />
          </div>
          <p class="progress-label">{{ moveDone }} / {{ moveTotal }}</p>
        </div>
        <p v-for="note in moveNotices" :key="note" class="delete-error">{{ note }}</p>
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
      <oc-button v-if="addressBooks.length > 1" appearance="outline" size="small" @click="openMove">
        <oc-icon name="folder-transfer" size="small" />
        {{ $gettext('Move to…') }}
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

    <!-- Which book the list is showing. Above the error and the empty state on
         purpose: filtering down to an empty book must not hide the way back. -->
    <address-book-tabs
      v-if="bookTabs.length > 1"
      :books="bookTabs"
      :total="contacts.length"
      :current="bookFilter"
      @select="selectBook"
    />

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
      <oc-icon name="contacts-book" size="xxlarge" color="var(--oc-role-on-surface-variant)" />
      <p v-if="searchQuery">
        {{ $gettext('No contacts match your search.') }}
      </p>
      <p v-else-if="bookFilter">
        {{ $gettext('This address book is empty.') }}
      </p>
      <p v-else>
        {{ $gettext('No contacts found.') }}
      </p>
    </div>

    <!-- Groups + people -->
    <template v-else>
      <!-- Group cards (KIND:group): a container of members, not a person -->
      <contact-groups-section
        v-if="filteredGroups.length"
        :groups="filteredGroups"
        @open="openContact"
      />

      <!-- The same list, two ways: a grid of cards or a sortable table -->
      <contacts-cards
        v-if="viewMode === 'cards' && filteredPeople.length"
        :contacts="filteredPeople"
        :selected="selectedSet"
        @open="openContact"
        @toggle-select="toggleSelect"
      />

      <contacts-table
        v-else-if="filteredPeople.length"
        :contacts="filteredPeople"
        :selected="selectedSet"
        :sort-key="sortKey"
        :sort-asc="sortAsc"
        @open="openContact"
        @toggle-select="toggleSelect"
        @toggle-select-all="toggleSelectAll"
        @sort="setSort"
      />
    </template>

    <!-- The version and nothing else: it is the first thing anyone needs when
         reporting that something is broken, and this app has no help panel to
         hold it. Attribution for the fork this started from lives in the
         repository, not in the chrome of someone's own installation. -->
    <footer class="contacts-footer">{{ $gettext('Contacts') }} v{{ appVersion }}</footer>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { version as appVersion } from '../../package.json'
import { useRoute, useRouter, useUserStore, useAuthStore } from '@opencloud-eu/web-pkg'
import type { LocationQuery } from 'vue-router'
import { useGettext } from 'vue3-gettext'
import { useCardDAV } from '../composables/useCardDAV'
import { useContactStore } from '../composables/useContactStore'
import { contactToVCard } from '../utils/vcard-builder'
import { exportContactsToCSV } from '../utils/csv-exporter'
import { cardDAVMessage } from '../utils/carddav-error'
import { contactsInBook, visibleContacts, visibleGroups, type SortKey } from '../utils/contact-list'
import { bookFromHref, collectionPathOf } from '../utils/prm-client'
import { usePRMMove } from '../composables/usePRM'
import { useCRM } from '../composables/useCRM'
import { bookLabel } from '../utils/book-label'
import { downloadText, todayStamp } from '../utils/download'
import UpdateBanner from '../components/UpdateBanner.vue'
import ContactsCards from '../components/ContactsCards.vue'
import ContactsTable from '../components/ContactsTable.vue'
import ContactGroupsSection from '../components/ContactGroupsSection.vue'
import ImportDialog from '../components/ImportDialog.vue'
import NewContactDialog from '../components/NewContactDialog.vue'
import DuplicatesDialog from '../components/DuplicatesDialog.vue'
import AddressBookManager from '../components/AddressBookManager.vue'
import AddressBookTabs from '../components/AddressBookTabs.vue'
import type { Contact } from '../types/contact'
import { APP_ID } from '../config'
import { findDuplicates } from '../utils/duplicates'
import type { DuplicateGroup } from '../utils/duplicates'

const { $gettext, $ngettext } = useGettext()
const {
  loading,
  error,
  bookNames,
  loadContacts,
  updateContactsBatch,
  deleteAllContacts,
  deleteContactsBatch,
  moveContactsBatch,
  discardAppTokens,
  addressBooks,
  defaultBook,
  setDefaultBook
} = useCardDAV()
const { contacts, people, groups, knownGroups, setNavigationList, setContacts } = useContactStore()
const router = useRouter()
const route = useRoute()

// The composable reports the error itself, not a sentence: what a 403 or a 507
// should say depends on the language the app is running in, which only a
// component knows.
const errorMessage = computed(() => (error.value ? cardDAVMessage(error.value, $gettext) : ''))

const settingGroup = ref(false)
const groupDone = ref(0)
const groupTotal = ref(0)
// One notice per outcome, not one notice for the batch. A conflict used to be
// reported with `else if (failed.length)` behind it, so a mixed batch said
// "1 contact was changed on the server" while a second card had come back
// unwritten for an unrelated reason and went unmentioned (#197).
const groupNotices = ref<string[]>([])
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
  groupNotices.value = []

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
        // The fresh ETag, so the next edit is protected too - and nothing at
        // all when the server gave none, never the one read before the write.
        // That stale validator no longer identifies the card the server now
        // holds, so the next save would fail with 412 and be reported as a
        // conflict with the user's own previous action (#171).
        return { ...u, etag: etagByHref.get(c.href!) }
      })
    )
    if (conflicts.length) {
      groupNotices.value.push(
        $ngettext(
          '1 contact was changed on the server or on another device. Reload the contacts to get its current version.',
          '%{n} contacts were changed on the server or on another device. Reload the contacts to get their current version.',
          conflicts.length,
          { n: conflicts.length }
        )
      )
    }
    if (failed.length) {
      groupNotices.value.push(
        $ngettext(
          '1 contact could not be updated.',
          '%{n} contacts could not be updated.',
          failed.length,
          { n: failed.length }
        )
      )
    }
  } catch (err) {
    // A batch refused before it produced any result - a revoked token, no
    // network - used to stop the spinner, re-enable the button and say
    // nothing, with an unhandled rejection as the only trace. Silence on
    // total failure is the outcome a user cannot recover from alone (#197).
    groupNotices.value.push(cardDAVMessage(err, $gettext))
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

/**
 * The address book being shown, as a collection path, or '' for all of them.
 *
 * Kept in the route rather than in a ref so that the view is a place: a
 * reload, a bookmark or the back button all land on the same book. A contact's
 * detail page is already a route of its own, so coming back from one has to
 * restore the list it was opened from.
 */
const bookFilter = computed(() => {
  const value = route.value.query.book
  return typeof value === 'string' ? value : ''
})

function selectBook(path: string) {
  // `replace` and not `push`: the tabs are a filter on one page, and a user who
  // clicked through four books expects Back to leave the list, not to walk
  // through the four of them again.
  router.replace({
    query: path ? { ...route.value.query, book: path } : omitBook(route.value.query)
  })
}

/** The current query without `book`, which is how "all contacts" is spelled. */
function omitBook(query: LocationQuery): LocationQuery {
  // Deleting the key rather than setting it to '' keeps the URL clean and
  // keeps the two spellings of "all books" from both existing.
  const rest = { ...query }
  delete rest.book
  return rest
}

/**
 * One tab per book, labelled and counted.
 *
 * The count is over the whole store, not over the filtered list: it is what
 * tells the user where the contact they are looking for lives, so it cannot
 * change as they move between books.
 */
const bookTabs = computed(() => {
  const counts = new Map<string, number>()
  for (const contact of contacts.value) {
    const path = bookFromHref(contact.href)
    if (path) counts.set(path, (counts.get(path) ?? 0) + 1)
  }

  return addressBooks.value.map((book) => {
    const path = collectionPathOf(book.href)
    return {
      path,
      // The discovered display name when there is one, which is also what the
      // picker shows; the path segment is the fallback for a book that has no
      // displayname set at all.
      label: book.displayName || bookLabel(path, bookNames.value),
      count: counts.get(path) ?? 0
    }
  })
})

const searchQuery = ref(typeof route.value.query.q === 'string' ? route.value.query.q : '')
const sortKey = ref<SortKey>('displayName')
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
  // The BOM is what makes Excel read the file as UTF-8 instead of as the
  // local codepage, which otherwise mangles every accented name in the book.
  const csv = '\uFEFF' + exportContactsToCSV(people.value)
  downloadText(`contacts-${todayStamp()}.csv`, 'text/csv;charset=utf-8', csv)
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
    const { failed } = await deleteAllContacts((done, total) => {
      deleteDone.value = done
      deleteTotal.value = total
    })

    if (failed.length) {
      // Some went and some did not, so the list on screen is now wrong in the
      // worst direction: it still shows contacts the server no longer has.
      // Ask what is really there rather than guess, and keep the dialog open,
      // since it holds the only account of what happened (#180).
      await loadContacts()
      deleteError.value = $ngettext(
        '1 contact could not be deleted.',
        '%{n} contacts could not be deleted.',
        failed.length,
        { n: failed.length }
      )
    } else {
      // Emptying the store without a reload is only honest when the server
      // confirmed every single delete.
      setContacts([])
      showDeleteAll.value = false
    }
  } catch (err) {
    // A failure before the run got going - no token, a book that would not
    // list - says nothing about what is on the server, so the store is left
    // alone. Per-contact refusals no longer come through here.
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

/**
 * The selection as a set, which is what the two presentations are handed.
 *
 * They used to call an `isSelected` that did an `includes` on an array, once
 * per row per render: the length of the list squared, and the list is the
 * whole address book.
 */
const selectedSet = computed(() => new Set(selectedUids.value))

function isSelected(uid: string): boolean {
  return selectedSet.value.has(uid)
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
  const allSelected =
    filteredPeople.value.length > 0 && filteredPeople.value.every((c) => isSelected(c.uid))
  if (allSelected) {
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
// Changing book hides every row the selection was made against, which is the
// same hazard as a search: a checkbox the user can no longer see is how they
// delete the wrong people.
watch(bookFilter, () => clearSelection())

const showDeleteSelected = ref(false)
const deletingSelected = ref(false)
const selectedDone = ref(0)
const selectedTotal = ref(0)
const selectedError = ref<string | null>(null)

const { moveState } = usePRMMove()

const showMove = ref(false)
const moveTarget = ref('')
const moving = ref(false)
const moveDone = ref(0)
const moveTotal = ref(0)
/**
 * What to tell the user afterwards, as a list.
 *
 * A list and not one message because a batch can end in three different states
 * at once, and they are not degrees of the same thing: some cards were already
 * there, some could not be written, and some were written but would not leave
 * the book they came from. Collapsing them into "n contacts could not be
 * moved" would hide the only one that leaves work to do.
 */
const moveNotices = ref<string[]>([])

function openMove() {
  // Defaulting to the book new contacts go to, which is the one the user has
  // already chosen once. Never to the book being looked at: that would offer a
  // move to where the cards already are as the pre-selected action.
  const current = bookFilter.value
  const elsewhere = addressBooks.value.find((b) => collectionPathOf(b.href) !== current)
  moveTarget.value = (current ? elsewhere?.href : defaultBook.value?.href) ?? ''
  moveNotices.value = []
  showMove.value = true
}

async function moveSelected() {
  const toBook = moveTarget.value
  const items = selectedContacts.value
    // A card with no raw vCard was never loaded from the server and there is
    // nothing to write at the destination.
    .filter((c) => c.raw)
    .map((c) => ({ href: c.href!, uid: c.uid, vcard: c.raw, etag: c.etag }))
  if (!toBook || !items.length) return

  moving.value = true
  moveDone.value = 0
  moveTotal.value = items.length
  moveNotices.value = []

  try {
    const results = await moveContactsBatch(items, toBook, (done) => {
      moveDone.value = done
    })

    const movedHrefs = new Map<string, string>()
    const exists: string[] = []
    const inBoth: string[] = []
    const copied: string[] = []
    const failed: string[] = []

    for (const r of results) {
      if (r.exists) exists.push(r.href)
      else if (r.inBoth) inBoth.push(r.href)
      else if (r.copied) copied.push(r.href)
      else if (r.error) failed.push(r.href)
      else movedHrefs.set(r.href, r.toHref!)
    }

    // Only the clean moves get a new href. A card that was copied but would not
    // leave its old book really is in two places now, and saying so is the
    // point: keeping the old href is the honest half of the truth, and the
    // notice below tells the user the other half.
    if (movedHrefs.size) {
      setContacts(
        contacts.value.map((c) =>
          c.href && movedHrefs.has(c.href)
            ? { ...c, href: movedHrefs.get(c.href)!, etag: undefined }
            : c
        )
      )
    }

    // The personal-CRM state is keyed by (book, contact), so a contact that
    // changed book changed scope: without this its notes, dates and debts stay
    // behind. Sequential and after the fact on purpose - it is bookkeeping for
    // a move that already happened, so it must not compete with it, and a
    // failure here is logged rather than shown.
    //
    // The uid comes from the batch that was sent, not from looking the new
    // href up in the store: the store has just been rewritten, and a lookup
    // that misses would silently skip the contact instead of failing.
    const to = collectionPathOf(toBook)
    const uidByHref = new Map(items.map((i) => [i.href, i.uid]))
    const historyLeftBehind: string[] = []
    for (const oldHref of movedHrefs.keys()) {
      const uid = uidByHref.get(oldHref)!
      const outcome = await moveState(
        { book: bookFromHref(oldHref), contact: uid },
        { book: to, contact: uid }
      )
      if (outcome === 'failed') historyLeftBehind.push(oldHref)
    }

    // The card moved and its history did not follow. Worth a notice rather
    // than a console line only, because the dialog said it would follow and
    // because it is recoverable: moving the contact back, or moving it across
    // again once the module answers, puts the two halves together.
    if (historyLeftBehind.length) {
      moveNotices.value.push(
        $ngettext(
          '1 contact moved, but its notes and history stayed in the old address book. Moving it again should bring them across.',
          '%{n} contacts moved, but their notes and history stayed in the old address book. Moving them again should bring them across.',
          historyLeftBehind.length,
          { n: historyLeftBehind.length }
        )
      )
    }
    if (exists.length) {
      moveNotices.value.push(
        $ngettext(
          '1 contact was already in that address book.',
          '%{n} contacts were already in that address book.',
          exists.length,
          { n: exists.length }
        )
      )
    }
    // Grouped with `copied` rather than with `exists`, which is the point of
    // telling them apart: the destination refused the write because it already
    // holds that uid, so the card is over there and still here. Nothing in the
    // app can safely resolve that - the two cards may not be the same card -
    // so it says which way round it is and leaves the user able to look.
    if (inBoth.length) {
      moveNotices.value.push(
        $ngettext(
          '1 contact is in both address books. Check which copy to keep and remove the other.',
          '%{n} contacts are in both address books. Check which copies to keep and remove the others.',
          inBoth.length,
          { n: inBoth.length }
        )
      )
    }
    if (copied.length) {
      moveNotices.value.push(
        $ngettext(
          '1 contact was copied but could not be removed from its old address book.',
          '%{n} contacts were copied but could not be removed from their old address book.',
          copied.length,
          { n: copied.length }
        )
      )
    }
    if (failed.length) {
      moveNotices.value.push(
        $ngettext(
          '1 contact could not be moved.',
          '%{n} contacts could not be moved.',
          failed.length,
          { n: failed.length }
        )
      )
    }

    // Keep the ones that need attention selected, and only those: a clean move
    // is done with, a card that was already in that book needs nothing, and the
    // rest are what a retry, a reload or a look by hand is for.
    const unresolved = new Set([...inBoth, ...copied, ...failed])
    selectedUids.value = selectedUids.value.filter((uid) => {
      const c = contacts.value.find((cc) => cc.uid === uid)
      return c && c.href && unresolved.has(c.href)
    })
    lastSelectedUid.value = null

    if (!moveNotices.value.length) showMove.value = false
  } catch (err) {
    moveNotices.value = [cardDAVMessage(err, $gettext)]
  } finally {
    moving.value = false
  }
}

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
function onCreated(contact: Contact) {
  showNew.value = false
  openContact(contact)
}

function openContact(contact: Contact) {
  setNavigationList(filteredPeople.value)
  router.push(`/${APP_ID}/contact/${encodeURIComponent(contact.uid)}`)
}

function setSort(key: SortKey) {
  if (sortKey.value === key) {
    sortAsc.value = !sortAsc.value
  } else {
    sortKey.value = key
    sortAsc.value = true
  }
}

// The contact list shows people only; group cards are rendered in their own
// section so a group is never mistaken for a person.
const filteredPeople = computed(() =>
  visibleContacts(contactsInBook(people.value, bookFilter.value), {
    query: searchQuery.value,
    sortKey: sortKey.value,
    sortAsc: sortAsc.value
  })
)

const filteredGroups = computed(() =>
  visibleGroups(contactsInBook(groups.value, bookFilter.value), searchQuery.value)
)

const userStore = useUserStore()
const authStore = useAuthStore()

// Ask the relationship module once whether it is there, as soon as there is a
// book to ask about, so the navigation can show or hide its pages.
const crm = useCRM()
watch(
  () => contacts.value.find((c) => c.href)?.href,
  (href) => {
    const book = bookFromHref(href)
    if (book) void crm.probe(book, () => authStore.accessToken)
  },
  { immediate: true }
)

// Track which user's contacts are currently loaded so we can detect switches
// reliably regardless of whether userId or accessToken changes first.
const lastLoadedUserId = ref<string | null>(null)

watch(
  () => [userStore.user?.id, authStore.accessToken] as const,
  ([userId, token]) => {
    if (!userId) {
      // Logged out - clear contacts and drop/revoke the app token
      clearSelection()
      setContacts([])
      discardAppTokens()
      lastLoadedUserId.value = null
      return
    }
    if (!token) return // access token not yet available - wait for next tick
    if (userId !== lastLoadedUserId.value) {
      if (lastLoadedUserId.value) {
        // Different user - clear stale contacts and the previous user's app token
        clearSelection()
        setContacts([])
        discardAppTokens()
        lastLoadedUserId.value = userId
        loadContacts()
      } else {
        // Fresh mount or re-login - only reload if store is empty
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
  color: var(--oc-role-on-surface);
}

.contacts-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.75rem;
  height: 1.5rem;
  padding: 0 0.5rem;
  border-radius: 999px;
  background: var(--oc-role-primary);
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
  color: var(--oc-role-on-surface-variant);
  padding: 4rem 0;
}

.contacts-error {
  margin-bottom: 1rem;
}

.group-progress {
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
  white-space: nowrap;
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
  border: 1px solid var(--oc-role-outline);
  background: var(--oc-role-surface-container-high);
  color: var(--oc-role-on-surface);
}

.delete-progress {
  margin-top: 1rem;
}

.move-note {
  margin: 0 0 0.75rem;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.move-label {
  display: block;
  margin-bottom: 0.35rem;
  font-size: 0.9rem;
}

.move-select {
  width: 100%;
}

.delete-error {
  margin-top: 0.75rem;
  color: var(--oc-role-error);
  font-size: 0.875rem;
}

.progress-bar {
  height: 6px;
  background: var(--oc-role-outline-variant);
  border-radius: 3px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: var(--oc-role-error);
  transition: width 0.2s;
}

.progress-label {
  text-align: center;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0.5rem 0 0;
}

.contacts-footer {
  margin-top: auto;
  padding: 0.75rem 1rem;
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
  text-align: center;
}

/* --- Layout switch --- */
.view-switch {
  display: inline-flex;
  border: 1px solid var(--oc-role-outline-variant);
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
  color: var(--oc-role-on-surface-variant);
  transition:
    background 0.12s,
    color 0.12s;
}

.view-switch-button:hover {
  color: var(--oc-role-on-surface);
}

.view-switch-button.is-active {
  background: var(--oc-role-primary);
  color: #fff;
}

.view-switch-button:focus-visible {
  outline: 2px solid var(--oc-role-primary);
  outline-offset: -2px;
}

/* --- Selection --- */
.selection-bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  margin-bottom: 0.75rem;
  border-radius: 0.375rem;
  background: var(--oc-role-surface-container-high);
  border: 1px solid var(--oc-role-outline-variant);
}

.selection-count {
  flex: 1;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--oc-role-on-surface);
}

.toolbar-more {
  position: relative;
}

.toolbar-more-button {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  height: 2.25rem;
  padding: 0 0.75rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.4rem;
  cursor: pointer;
  list-style: none;
  font-size: 0.875rem;
  user-select: none;
}

.toolbar-more-button::-webkit-details-marker {
  display: none;
}

.toolbar-more[open] .toolbar-more-button {
  background: var(--oc-role-surface-container-high);
}

.toolbar-more-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 0.35rem);
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0.4rem;
  min-width: 16rem;
  padding: 0.6rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.6rem;
  background: var(--oc-role-surface);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}

.toolbar-more-menu > * {
  justify-content: flex-start;
}
</style>
