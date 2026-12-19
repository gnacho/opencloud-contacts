<template>
  <div ref="viewport" class="contacts-cards" role="group" :aria-label="$gettext('Contacts')">
    <div
      v-if="padTop > 0"
      class="grid-spacer"
      aria-hidden="true"
      :style="{ height: `${padTop}px` }"
    />

    <article
      v-for="contact in cards"
      :key="contact.uid"
      class="contact-card"
      role="button"
      tabindex="0"
      @click="emit('open', contact)"
      @keyup.enter="emit('open', contact)"
      @keyup.space.prevent="emit('open', contact)"
    >
      <input
        type="checkbox"
        class="card-select"
        :checked="selected.has(contact.uid)"
        :aria-label="$gettext('Select %{name}', { name: contact.displayName })"
        @click.stop="emit('toggle-select', contact.uid, $event)"
      />
      <div class="card-head">
        <contact-avatar :contact="contact" size="lg" />
        <div class="card-title-block">
          <span class="contact-name">{{ contact.displayName }}</span>
          <span v-if="contact.title" class="contact-title">{{ contact.title }}</span>
          <span v-if="contact.organization" class="card-org">{{ contact.organization }}</span>
        </div>
      </div>

      <div v-if="contact.emails.length || contact.phones.length" class="card-lines">
        <contact-channel-link
          v-if="contact.emails.length"
          kind="email"
          :value="contact.emails[0].value"
          with-icon
        />
        <contact-channel-link
          v-if="contact.phones.length"
          kind="phone"
          :value="contact.phones[0].value"
          with-icon
        />
      </div>

      <contact-category-chips :categories="contact.categories" class="card-categories" />
    </article>

    <div
      v-if="padBottom > 0"
      class="grid-spacer"
      aria-hidden="true"
      :style="{ height: `${padBottom}px` }"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * The contacts as a grid of cards.
 *
 * One of the two presentations of the same list; `ContactsTable` is the other.
 * They are two components rather than one with a branch because they have
 * nothing in common beyond the data: a card is a box with a few lines, a row is
 * cells under sortable headers. What they did share - the avatar, the group
 * chips and the mail and phone links - are now the three components they both
 * use, which is what makes splitting them something other than moving lines
 * around.
 *
 * Selection is passed in as a `Set` rather than an array: an array meant an
 * `includes` per card per render, which is the list length squared.
 *
 * A long book renders a window of cards rather than all of them, the same way
 * the table does; see `VIRTUALISE_ABOVE`.
 */
import { computed, ref } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { Contact } from '../types/contact'
import { useVirtualRows } from '../composables/useVirtualRows'
import ContactAvatar from './ContactAvatar.vue'
import ContactCategoryChips from './ContactCategoryChips.vue'
import ContactChannelLink from './ContactChannelLink.vue'

/**
 * How many cards it takes before the window is worth its complexity.
 *
 * Measured in Chrome with this grid's own markup: 10000 cards cost 738 ms of
 * layout before the first paint and 25 ms a frame to scroll, and a window of 50
 * costs 4 ms and 16 ms a frame, which is the frame itself. `content-visibility:
 * auto` was measured too, since a card is a grid item and can take `contain:
 * size` where a table row cannot: it fixes the first layout (61 ms) and makes
 * scrolling worse than doing nothing at all (43 ms a frame), because every jump
 * then lays out the cards it just revealed. The same threshold as the table,
 * for the same reason: below it there is nothing to fix.
 */
const VIRTUALISE_ABOVE = 1000

/** Assumed until a rendered card can be measured, and in anything without layout. */
const ASSUMED_ROW_PITCH = 160

const { $gettext } = useGettext()

const props = defineProps<{
  contacts: Contact[]
  selected: Set<string>
}>()

const emit = defineEmits<{
  open: [contact: Contact]
  'toggle-select': [uid: string, event: MouseEvent]
}>()

// The grid is the scrolling element already, and the spacers are grid items of
// its own, which is why they have to span every column.
const viewport = ref<HTMLElement | null>(null)
const virtualised = computed(() => props.contacts.length > VIRTUALISE_ABOVE)

/**
 * How many cards the grid put on a row, and how far apart the rows are.
 *
 * Both are read off the rendered cards rather than worked out from the CSS,
 * because `repeat(auto-fill, minmax(15rem, 1fr))` is answered by the browser and
 * the answer changes with the width of the window, the font size and the zoom.
 * The unit of the window is a row of cards, not a card: a spacer standing in for
 * part of a row would push the rest of the grid out of its columns.
 */
const columns = ref(1)
const rowPitch = ref(ASSUMED_ROW_PITCH)

function measureGrid(): void {
  const el = viewport.value
  if (!el) return
  const cards = el.querySelectorAll<HTMLElement>('.contact-card')
  if (cards.length < 2) return

  const top = cards[0].offsetTop
  let perRow = 1
  while (perRow < cards.length && cards[perRow].offsetTop === top) perRow++
  // A single row of cards says nothing about where the next one starts, and
  // nothing in jsdom has a position at all.
  if (perRow >= cards.length) return

  columns.value = perRow
  const pitch = cards[perRow].offsetTop - top
  if (pitch > 0) rowPitch.value = pitch
}

// Rows, not cards: that is what the spacers are measured in.
const rowCount = computed(() => Math.ceil(props.contacts.length / columns.value))

// Measured through the composable's hook rather than on mount: the hook runs
// whenever the viewport is read, which includes the moment it is attached to,
// so a separate measurement after the first render would be the same call twice.
const { start, end, padTop, padBottom } = useVirtualRows({
  total: rowCount,
  rowHeight: rowPitch,
  viewport,
  enabled: virtualised,
  // The number of columns changes with the width of the viewport, and so does
  // the height of a row, so both are re-read whenever it is.
  onRead: measureGrid
})

const cards = computed(() =>
  props.contacts.slice(start.value * columns.value, end.value * columns.value)
)
</script>

<style scoped>
.contacts-cards {
  flex: 1;
  overflow: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: 0.75rem;
  align-content: start;
  padding-bottom: 0.5rem;
}

/* Virtualised mode only, and they are grid items like the cards, so they have
   to span every column: a spacer sitting in one column would leave the rest of
   that row to be filled by cards that belong elsewhere. */
.grid-spacer {
  grid-column: 1 / -1;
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

.card-select {
  position: absolute;
  top: 0.75rem;
  right: 0.75rem;
  z-index: 1;
  width: 1rem;
  height: 1rem;
  cursor: pointer;
  vertical-align: middle;
}

.card-head {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
}

.card-title-block {
  min-width: 0;
}

.contact-name {
  display: block;
  font-weight: 600;
  color: var(--oc-color-text-default);
}

.contact-title {
  display: block;
  font-size: 0.78rem;
  color: var(--oc-color-text-muted);
  margin-top: 0.1rem;
}

/* A card has a fixed width, so every line in it has to be able to be cut
   short; the table lets the column grow instead. */
.card-title-block .contact-name,
.card-title-block .contact-title,
.card-org {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-org {
  display: block;
  margin-top: 0.1rem;
  font-size: 0.78rem;
  color: var(--oc-color-text-default);
}

.card-lines {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

/* Pinned to the bottom so the chips line up across a row of cards of
   different heights. */
.card-categories {
  margin-top: auto;
}
</style>
