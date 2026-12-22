<template>
  <main class="jr-view">
    <UpdateBanner />
    <header class="jr-head">
      <h1 class="jr-title">
        <oc-icon name="book-2" size="large" />
        {{ $gettext('Journal') }}
      </h1>
      <oc-spinner v-if="journal.loading.value" size="small" />
    </header>

    <!-- The module ships disabled, so "not here" is a normal answer. Saying it
         plainly beats an empty journal that looks like lost writing. -->
    <p v-if="journal.available.value === false" class="jr-off">
      {{ $gettext('The journal needs the relationship module, which this instance does not run.') }}
    </p>

    <!-- `error` is in the condition because a first read that failed without
         answering whether the module is there leaves `available` unknown, and
         the page used to draw nothing at all: no entries, no composer, not
         even the failure it was holding (#230). -->
    <template
      v-else-if="journal.available.value !== null || journal.loading.value || journal.error.value"
    >
      <p v-if="journal.error.value" class="jr-error" role="alert">
        {{ errorMessage }}
        <oc-button appearance="raw" @click="journal.reload">{{ $gettext('Retry') }}</oc-button>
      </p>

      <div class="jr-body">
        <aside class="jr-side">
          <!-- Several address books means several journals: they are separate
               collections on the server, and merging them on screen would make
               a new entry land in whichever one happened to be first. -->
          <label v-if="books.length > 1" class="jr-field">
            <span class="jr-field-label">{{ $gettext('Address book') }}</span>
            <select
              v-model="book"
              class="oc-text-input"
              :aria-label="$gettext('Address book')"
              @change="journal.open(book)"
            >
              <option v-for="b in books" :key="b.path" :value="b.path">{{ b.label }}</option>
            </select>
          </label>

          <input
            v-model="search"
            type="search"
            class="oc-text-input"
            :placeholder="$gettext('Search the journal')"
            :aria-label="$gettext('Search the journal')"
            @keydown.enter.prevent="applySearch"
          />
          <oc-button appearance="raw" @click="applySearch">{{ $gettext('Search') }}</oc-button>

          <nav class="jr-periods" :aria-label="$gettext('Years')">
            <button
              type="button"
              class="jr-period"
              :class="{ 'jr-period--on': !year }"
              @click="pickYear(null)"
            >
              {{ $gettext('Everything') }}
            </button>
            <button
              v-for="p in journal.periods.value"
              :key="p.year"
              type="button"
              class="jr-period"
              :class="{ 'jr-period--on': year === p.year }"
              @click="pickYear(p.year)"
            >
              {{ p.year }}
              <span class="jr-period-count">{{ p.entries }}</span>
            </button>
          </nav>
        </aside>

        <div class="jr-main">
          <JournalEntries
            :entries="journal.entries.value"
            :contacts="contactOptions"
            :busy="journal.loading.value"
            :save="journal.addEntry"
            :update="journal.editEntry"
            @remove="journal.removeEntry"
            @navigate="goToContact"
          />

          <!-- A listing reports no total, so this is the only honest way to
               offer the rest: the year index already says where entries are. -->
          <oc-button
            v-if="journal.hasMore.value"
            appearance="raw"
            :disabled="journal.loading.value"
            @click="journal.loadMore"
          >
            {{ $gettext('Load more') }}
          </oc-button>
        </div>
      </div>
    </template>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from '@opencloud-eu/web-pkg'
import { useGettext } from 'vue3-gettext'
import { prmMessage } from '../utils/prm-error'

import UpdateBanner from '../components/UpdateBanner.vue'
import JournalEntries from '../components/JournalEntries.vue'
import { useContactStore } from '../composables/useContactStore'
import { useCardDAV } from '../composables/useCardDAV'
import { useJournal } from '../composables/useJournal'
import { bookFromHref } from '../utils/prm-client'
import { bookLabel } from '../utils/book-label'
import { APP_ID } from '../config'

const { $gettext } = useGettext()

const errorMessage = computed(() => prmMessage(journal.error.value, $gettext))
const router = useRouter()
const { contacts } = useContactStore()
const { loadContacts, bookNames } = useCardDAV()
const journal = useJournal()

const book = ref('')
const search = ref('')
const year = ref<number | null>(null)

/**
 * The address books, derived from the contacts already loaded.
 *
 * The journal is a collection of a book, and the only thing on hand that knows
 * which books exist is the contact list: each vCard carries its CardDAV href,
 * and the collection is its parent. A book with no contacts in it has no
 * journal to show here yet, which is a limit worth taking over a second
 * discovery request on every visit.
 */
const books = computed(() => {
  const paths = new Set<string>()
  for (const c of contacts.value) {
    const path = bookFromHref(c.href)
    if (path) paths.add(path)
  }
  return [...paths].sort().map((path) => ({ path, label: labelOf(path) }))
})

function labelOf(path: string): string {
  return bookLabel(path, bookNames.value)
}

/** Only the contacts of the book in view: a mention is scoped to it. */
const contactOptions = computed(() =>
  contacts.value
    .filter((c) => bookFromHref(c.href) === book.value)
    .map((c) => ({ uid: c.uid, displayName: c.displayName }))
)

function applySearch() {
  void journal.applyFilter({ q: search.value.trim() || undefined, year: year.value ?? undefined })
}

function pickYear(next: number | null) {
  year.value = next
  applySearch()
}

function goToContact(uid: string) {
  void router.push({ path: `/${APP_ID}/contact/${encodeURIComponent(uid)}` })
}

onMounted(async () => {
  if (!contacts.value.length) {
    try {
      await loadContacts()
    } catch {
      // The composable keeps its own error; an empty book list below says
      // enough on its own.
    }
  }
  book.value = books.value[0]?.path ?? ''
  await journal.open(book.value)
})
</script>

<style scoped>
.jr-view {
  padding: var(--oc-space-medium);
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-medium);
}

.jr-head {
  display: flex;
  align-items: center;
  gap: var(--oc-space-small);
}

.jr-title {
  display: flex;
  align-items: center;
  gap: var(--oc-space-xsmall);
  margin: 0;
  font-size: var(--oc-font-size-large);
}

.jr-off,
.jr-error {
  margin: 0;
  font-size: var(--oc-font-size-small);
  color: var(--oc-role-on-surface-variant);
}

.jr-error {
  color: var(--oc-role-error);
}

.jr-body {
  display: flex;
  gap: var(--oc-space-medium);
  align-items: flex-start;
  flex-wrap: wrap;
}

.jr-side {
  flex: 0 1 14rem;
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-xsmall);
}

.jr-main {
  flex: 1 1 24rem;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-small);
}

.jr-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.jr-field-label {
  font-size: var(--oc-font-size-xsmall);
  color: var(--oc-role-on-surface-variant);
}

.jr-periods {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: var(--oc-space-small);
}

.jr-period {
  background: none;
  border: none;
  border-left: 2px solid transparent;
  cursor: pointer;
  text-align: left;
  padding: 2px var(--oc-space-xsmall);
  color: inherit;
  display: flex;
  gap: var(--oc-space-xsmall);
}

.jr-period--on {
  border-left-color: var(--oc-role-primary);
  font-weight: 600;
}

.jr-period-count {
  color: var(--oc-role-on-surface-variant);
  font-size: var(--oc-font-size-xsmall);
}
</style>
