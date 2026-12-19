<template>
  <div class="contacts-table-wrapper">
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
              @change="emit('toggle-select-all')"
            />
          </th>
          <th class="col-avatar" aria-hidden="true"></th>
          <th
            v-for="col in columns"
            :key="col.key"
            :class="col.sortable === false ? '' : 'col-sortable'"
            :aria-sort="ariaSort(col)"
            @click="col.sortable !== false && emit('sort', col.key as SortKey)"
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
          v-for="contact in contacts"
          :key="contact.uid"
          class="contact-row"
          @click="emit('open', contact)"
        >
          <td class="col-select">
            <input
              type="checkbox"
              :checked="selected.has(contact.uid)"
              :aria-label="$gettext('Select %{name}', { name: contact.displayName })"
              @click.stop="emit('toggle-select', contact.uid, $event)"
            />
          </td>

          <td class="col-avatar">
            <contact-avatar :contact="contact" />
          </td>

          <td class="col-name">
            <button type="button" class="contact-name" @click.stop="emit('open', contact)">
              {{ contact.displayName }}
            </button>
            <span v-if="contact.title" class="contact-title">{{ contact.title }}</span>
          </td>

          <td class="col-groups">
            <contact-category-chips
              v-if="contact.categories?.length"
              :categories="contact.categories"
            />
            <span v-else class="text-muted">–</span>
          </td>

          <td class="col-org">{{ contact.organization ?? '–' }}</td>

          <td class="col-email">
            <contact-channel-link
              v-if="contact.emails.length"
              kind="email"
              :value="contact.emails[0].value"
            />
            <span v-else class="text-muted">–</span>
          </td>

          <td class="col-phone">
            <contact-channel-link
              v-if="contact.phones.length"
              kind="phone"
              :value="contact.phones[0].value"
            />
            <span v-else class="text-muted">–</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup lang="ts">
/**
 * The contacts as a sortable table.
 *
 * One of the two presentations of the same list; `ContactsCards` is the other.
 * The sort is not applied here: the parent owns it because the selection range
 * of a shift-click and the export both follow the visible order, so there has
 * to be one sorted list and it cannot live inside one of the two views of it.
 * This component reports a click on a header and renders the arrow.
 *
 * Selection is a `Set`, not an array: an array meant an `includes` per row per
 * render, which is the list length squared.
 */
import { computed } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { Contact } from '../types/contact'
import type { SortKey } from '../utils/contact-list'
import ContactAvatar from './ContactAvatar.vue'
import ContactCategoryChips from './ContactCategoryChips.vue'
import ContactChannelLink from './ContactChannelLink.vue'

/** A header, which is a sort key except for the one column that is a list. */
type Column = { key: SortKey | 'groups'; label: string; sortable?: false }

const { $gettext } = useGettext()

const props = defineProps<{
  contacts: Contact[]
  selected: Set<string>
  sortKey: SortKey
  sortAsc: boolean
}>()

const emit = defineEmits<{
  open: [contact: Contact]
  'toggle-select': [uid: string, event: MouseEvent]
  'toggle-select-all': []
  sort: [key: SortKey]
}>()

const columns = computed<Column[]>(() => [
  { key: 'displayName', label: $gettext('Name') },
  { key: 'groups', label: $gettext('Groups'), sortable: false },
  { key: 'organization', label: $gettext('Organisation') },
  { key: 'email', label: $gettext('Email') },
  { key: 'phone', label: $gettext('Phone') }
])

// Derived here rather than passed in: they are a statement about the rows this
// table is showing, and the parent would have to recompute them from the same
// two props to say it.
const allSelected = computed(
  () => props.contacts.length > 0 && props.contacts.every((c) => props.selected.has(c.uid))
)
const someSelected = computed(() => props.selected.size > 0 && !allSelected.value)

function ariaSort(col: Column): 'ascending' | 'descending' | 'none' {
  if (col.sortable === false || props.sortKey !== col.key) return 'none'
  return props.sortAsc ? 'ascending' : 'descending'
}
</script>

<style scoped>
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

/* Sticky, so the headers stay readable while scrolling a long book. */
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

/* Visually hidden, still announced: the caption labels the table for a screen
   reader without adding a visible heading that repeats the page title. */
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

.col-select {
  width: 2.25rem;
  padding-left: 1rem;
}

.select-all-checkbox,
.col-select input {
  width: 1rem;
  height: 1rem;
  cursor: pointer;
  vertical-align: middle;
}

.col-name {
  min-width: 14rem;
}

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

/* The name is a real button, so the keyboard and the screen reader get one
   control per row with the contact's name as its whole accessible name. It is
   styled down to look like the text it replaced, but it keeps a focus ring,
   since it is now the row's tab stop. */
.contact-name {
  display: block;
  padding: 0;
  text-align: left;
  background: none;
  border: none;
  font: inherit;
  font-weight: 600;
  color: var(--oc-color-text-default);
  cursor: pointer;
}

.contact-name:focus-visible {
  outline: 2px solid var(--oc-color-swatch-primary-default);
  outline-offset: 2px;
}

.contact-title {
  display: block;
  font-size: 0.78rem;
  color: var(--oc-color-text-muted);
  margin-top: 0.1rem;
}

.text-muted {
  color: var(--oc-color-text-muted);
}
</style>
