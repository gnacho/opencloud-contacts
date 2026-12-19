<template>
  <oc-modal
    :title="$gettext('Address books')"
    :button-confirm-text="$gettext('Close')"
    @cancel="onClose"
    @confirm="onClose"
  >
    <template #content>
      <div class="abm">
        <!-- Create -->
        <div class="abm-create">
          <input
            v-model="newName"
            type="text"
            class="oc-text-input"
            :placeholder="$gettext('New address book name')"
            @keyup.enter="create"
          />
          <oc-button
            :aria-label="$gettext('Add address book')"
            :disabled="!newName.trim() || busy"
            @click="create"
          >
            <oc-icon name="add" size="small" />
            {{ $gettext('Add') }}
          </oc-button>
        </div>

        <!-- List -->
        <ul class="abm-list">
          <li v-for="book in addressBooks" :key="book.href" class="abm-row">
            <div class="abm-row-main">
              <span class="abm-name">{{ book.displayName }}</span>
              <span v-if="book.href === defaultBook?.href" class="abm-default">{{
                $gettext('Default')
              }}</span>
              <span class="abm-count">{{ countLabel(book) }}</span>
            </div>

            <div v-if="renaming?.href === book.href" class="abm-rename">
              <input v-model="renameValue" type="text" class="oc-text-input" />
              <oc-button :disabled="busy || !renameValue.trim()" @click="rename(book)">
                {{ $gettext('Save') }}
              </oc-button>
              <oc-button @click="renaming = null">{{ $gettext('Cancel') }}</oc-button>
            </div>

            <div v-else class="abm-actions">
              <oc-button
                v-if="book.href !== defaultBook?.href"
                :disabled="busy"
                @click="setDefault(book)"
              >
                {{ $gettext('Set as default') }}
              </oc-button>
              <oc-button :disabled="busy" @click="startRename(book)">
                {{ $gettext('Rename') }}
              </oc-button>
              <oc-button :disabled="busy" @click="exportBook(book)">
                {{ $gettext('Export') }}
              </oc-button>
              <oc-button
                class="abm-delete"
                :disabled="busy || addressBooks.length === 1"
                @click="remove(book)"
              >
                {{ $gettext('Delete') }}
              </oc-button>
            </div>
          </li>
        </ul>

        <p v-if="error" class="abm-error">{{ error }}</p>
      </div>
    </template>
  </oc-modal>

  <confirm-dialog
    v-if="confirmation"
    :confirmation="confirmation"
    @confirm="acceptConfirm"
    @cancel="declineConfirm"
  />
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useConfirm } from '../composables/useConfirm'
import ConfirmDialog from './ConfirmDialog.vue'
import { useCardDAV } from '../composables/useCardDAV'
import { useContactStore } from '../composables/useContactStore'
import { collectionHrefOf } from '../utils/carddav-url'
import { contactsToVCardFile } from '../utils/vcard-file'
import { cardDAVMessage } from '../utils/carddav-error'
import type { AddressBook } from '../types/contact'

const emit = defineEmits<{ (e: 'close'): void }>()

const { $gettext, $ngettext } = useGettext()
const {
  pending: confirmation,
  ask: askConfirm,
  accept: acceptConfirm,
  decline: declineConfirm
} = useConfirm()
const {
  addressBooks,
  defaultBook,
  setDefaultBook,
  createAddressBook,
  renameAddressBook,
  deleteAddressBook,
  loadContacts
} = useCardDAV()
const { contacts } = useContactStore()

const newName = ref('')
const busy = ref(false)
const error = ref('')
const renaming = ref<AddressBook | null>(null)
const renameValue = ref('')

function countIn(book: AddressBook): number {
  return contacts.value.filter((c) => c.href && collectionHrefOf(c.href) === book.href).length
}

/** How many cards the book holds. An empty book is normal here, and gettext
 *  answers zero with the plural form, which is what both languages want. */
function countLabel(book: AddressBook): string {
  const n = countIn(book)
  return $ngettext('1 contact', '%{n} contacts', n, { n })
}

function onClose() {
  emit('close')
}

async function create() {
  const name = newName.value.trim()
  if (!name) return
  busy.value = true
  error.value = ''
  try {
    await createAddressBook(name)
    newName.value = ''
    await loadContacts()
  } catch (err) {
    error.value = cardDAVMessage(err, $gettext)
  } finally {
    busy.value = false
  }
}

function startRename(book: AddressBook) {
  renaming.value = book
  renameValue.value = book.displayName
}

async function rename(book: AddressBook) {
  const name = renameValue.value.trim()
  if (!name) return
  busy.value = true
  error.value = ''
  try {
    await renameAddressBook(book.href, name)
    renaming.value = null
    await loadContacts()
  } catch (err) {
    error.value = cardDAVMessage(err, $gettext)
  } finally {
    busy.value = false
  }
}

async function remove(book: AddressBook) {
  const n = countIn(book)
  // The guard in deleteAddressBook refuses the home/out-of-scope books; the
  // confirmation here is about the data loss, not the scope.
  // The question is the same either way; what changes is how much goes with it.
  // `window.confirm` had one string to say both in, which is how "and its 1
  // contacts" got written: a count crammed into a sentence with no plural.
  const confirmed = await askConfirm({
    question: $gettext('Delete the address book "%{name}"?', { name: book.displayName }),
    detail:
      n > 0
        ? $ngettext(
            '%{n} contact will be deleted with it. This cannot be undone.',
            '%{n} contacts will be deleted with it. This cannot be undone.',
            n,
            { n }
          )
        : undefined
  })
  if (!confirmed) return

  busy.value = true
  error.value = ''
  try {
    await deleteAddressBook(book.href)
    await loadContacts()
  } catch (err) {
    error.value = cardDAVMessage(err, $gettext)
  } finally {
    busy.value = false
  }
}

function setDefault(book: AddressBook) {
  setDefaultBook(book)
}

function exportBook(book: AddressBook) {
  const inBook = contacts.value.filter((c) => c.href && collectionHrefOf(c.href) === book.href)
  const vcf = contactsToVCardFile(inBook)
  const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${book.displayName.replace(/[/\\?%*:|"<>]/g, '_')}.vcf`
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<style scoped>
.abm {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-width: 24rem;
}

.abm-create {
  display: flex;
  gap: 0.5rem;
}

.abm-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.abm-row {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--oc-color-border);
  border-radius: 0.375rem;
}

.abm-row-main {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.abm-name {
  font-weight: 600;
}

.abm-default {
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  padding: 0.1rem 0.4rem;
  border-radius: 999px;
  background: var(--oc-color-swatch-brand-default);
  color: #fff;
}

.abm-count {
  font-size: 0.8rem;
  color: var(--oc-color-text-muted);
}

.abm-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.abm-rename {
  display: flex;
  gap: 0.4rem;
}

.abm-delete {
  color: var(--oc-color-swatch-danger-default);
}

.abm-error {
  color: var(--oc-color-swatch-danger-default);
  font-size: 0.9rem;
  margin: 0;
}
</style>
