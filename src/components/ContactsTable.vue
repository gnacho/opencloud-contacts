<template>
  <div ref="viewport" class="contacts-table-wrapper">
    <table
      class="contacts-table"
      :class="{ 'rows-fixed': virtualised }"
      :aria-rowcount="virtualised ? contacts.length + 1 : undefined"
    >
      <caption class="sr-only">
        {{
          $gettext('Contacts')
        }}
      </caption>
      <thead>
        <tr :aria-rowindex="virtualised ? 1 : undefined">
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
        <tr v-if="padTop > 0" class="row-spacer" aria-hidden="true">
          <td :colspan="columnCount" :style="{ height: `${padTop}px` }"></td>
        </tr>

        <tr
          v-for="(contact, i) in rows"
          :key="contact.uid"
          class="contact-row"
          :aria-rowindex="virtualised ? start + i + 2 : undefined"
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

        <tr v-if="padBottom > 0" class="row-spacer" aria-hidden="true">
          <td :colspan="columnCount" :style="{ height: `${padBottom}px` }"></td>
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
 *
 * A long book renders a window of rows rather than all of them; see
 * `VIRTUALISE_ABOVE` for where that starts and why.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { Contact } from '../types/contact'
import type { SortKey } from '../utils/contact-list'
import { useVirtualRows } from '../composables/useVirtualRows'
import ContactAvatar from './ContactAvatar.vue'
import ContactCategoryChips from './ContactCategoryChips.vue'
import ContactChannelLink from './ContactChannelLink.vue'

/** A header, which is a sort key except for the one column that is a list. */
type Column = { key: SortKey | 'groups'; label: string; sortable?: false }

/**
 * How many rows it takes before the window is worth its complexity.
 *
 * Measured in Chrome with this table's own markup: 500 rows cost 52 ms of
 * layout and scroll at 15 ms a frame, 2000 cost 215 ms and 19 ms a frame, and
 * both are fine. 5000 cost 454 ms and 39 ms a frame, which is visible jank, and
 * 10000 cost 802 ms and 73 ms. So the threshold sits between the two, low
 * enough that nobody meets the jank and high enough that an ordinary book is
 * still a plain table with rows of whatever height their contents need.
 */
const VIRTUALISE_ABOVE = 1000

/**
 * The row height assumed before the real one can be read off the DOM.
 *
 * Only ever used for the first frame, and in any environment that does not lay
 * out, where every height is zero and this is as good an answer as any.
 */
const ASSUMED_ROW_HEIGHT = 64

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

const columnCount = computed(() => columns.value.length + 2)

// The wrapper is the scrolling element already, so the window is measured
// against the same box the user scrolls.
const viewport = ref<HTMLElement | null>(null)
const total = computed(() => props.contacts.length)
const virtualised = computed(() => total.value > VIRTUALISE_ABOVE)

/**
 * The height of a row, read from a rendered one.
 *
 * Hard-coding it would break the moment someone sets a larger font size, and
 * the spacers would then stand in for rows of the wrong height and the list
 * would drift as it scrolled. In virtualised mode the CSS makes every row the
 * same height, so measuring one answers for all of them.
 */
const rowHeight = ref(ASSUMED_ROW_HEIGHT)

function measureRow(): void {
  const row = viewport.value?.querySelector<HTMLElement>('.contact-row')
  if (row && row.offsetHeight > 0) rowHeight.value = row.offsetHeight
}

async function measureAfterRender(): Promise<void> {
  await nextTick()
  measureRow()
}

onMounted(measureAfterRender)
// Crossing the threshold changes the row height, because that is when the rows
// are clamped to one line.
watch(virtualised, measureAfterRender)

const { start, end, padTop, padBottom } = useVirtualRows({
  total,
  rowHeight,
  viewport,
  enabled: virtualised
})

// Unconditionally a slice: when the window is off it is the whole list, which
// the composable reports as `0` to `length` rather than making every caller ask
// whether it is on.
const rows = computed(() => props.contacts.slice(start.value, end.value))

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
  border: 1px solid var(--oc-role-outline-variant);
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
  background: var(--oc-role-surface-container-high);
  z-index: 1;
}

.contacts-table th {
  padding: 0.6rem 1rem;
  text-align: left;
  font-weight: 600;
  color: var(--oc-role-on-surface-variant);
  border-bottom: 2px solid var(--oc-role-outline-variant);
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
  color: var(--oc-role-primary);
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
  border-bottom: 1px solid var(--oc-role-outline-variant);
  transition: background 0.12s;
}

.contact-row:hover,
.contact-row:focus {
  background: var(--oc-role-surface-container-high);
  outline: none;
}

.contact-row td {
  padding: 0.65rem 1rem;
  vertical-align: middle;
}

/* Virtualised mode only. The rows that are not rendered are stood in for by two
   spacers of `missing rows x row height`, which is only true if every row is
   the same height - so above the threshold a row is one line of each field,
   plus the title under the name, and anything longer is clipped rather than
   wrapped. Below the threshold none of this applies and a row is as tall as it
   needs to be. */
.rows-fixed .contact-row,
.rows-fixed .contact-row td {
  height: 4rem;
}

.rows-fixed .contact-name,
.rows-fixed .contact-title,
.rows-fixed .col-org,
.rows-fixed .col-email,
.rows-fixed .col-phone {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* The chips are a wrapping flex row, which is the one thing in here that can
   make a row arbitrarily tall. */
.rows-fixed .col-groups :deep(.contact-categories) {
  flex-wrap: nowrap;
  overflow: hidden;
}

/* The spacers are layout, not content: no padding, no border, and hidden from
   the accessibility tree, which is told the real row count on the table. */
.row-spacer td {
  padding: 0;
  border: 0;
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
  color: var(--oc-role-on-surface);
  cursor: pointer;
}

.contact-name:focus-visible {
  outline: 2px solid var(--oc-role-primary);
  outline-offset: 2px;
}

.contact-title {
  display: block;
  font-size: 0.78rem;
  color: var(--oc-role-on-surface-variant);
  margin-top: 0.1rem;
}

.text-muted {
  color: var(--oc-role-on-surface-variant);
}
</style>
