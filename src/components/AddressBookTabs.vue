<template>
  <nav class="book-tabs" :aria-label="$gettext('Address books')">
    <button
      type="button"
      class="book-tab"
      :class="{ 'is-active': current === '' }"
      :aria-current="current === '' ? 'true' : undefined"
      @click="emit('select', '')"
    >
      {{ $gettext('All contacts') }}
      <span class="book-tab-count">{{ total }}</span>
    </button>
    <button
      v-for="book in books"
      :key="book.path"
      type="button"
      class="book-tab"
      :class="{ 'is-active': current === book.path }"
      :aria-current="current === book.path ? 'true' : undefined"
      @click="emit('select', book.path)"
    >
      {{ book.label }}
      <span class="book-tab-count">{{ book.count }}</span>
    </button>
  </nav>
</template>

<script setup lang="ts">
/**
 * Which address book the list is showing.
 *
 * Tabs rather than a second `<select>` next to the one in the toolbar: that one
 * picks where a new contact is written, and two dropdowns listing the same
 * books would be the same control with two meanings. This answers "where am I
 * looking", which is a place, so it reads like one.
 *
 * `aria-current` and not `aria-selected`: these are links to a filtered view of
 * the same page, not the tabs of a tablist widget, and claiming to be one would
 * promise arrow-key navigation between them that is not implemented.
 *
 * A count per book, because "which book is this contact in" is the question
 * that brings a user here, and an empty book is worth seeing: the alternative
 * is clicking through them one at a time.
 */
import { useGettext } from 'vue3-gettext'

const { $gettext } = useGettext()

defineProps<{
  /** The books, already labelled and counted by the parent. */
  books: { path: string; label: string; count: number }[]
  /** Contacts in every book, which is what the first tab counts. */
  total: number
  /** The collection path being shown, or '' for all of them. */
  current: string
}>()

const emit = defineEmits<{ (e: 'select', path: string): void }>()
</script>

<style scoped>
.book-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin: 0 0 1rem;
}

.book-tab {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  border: 1px solid var(--oc-color-border);
  border-radius: 999px;
  background: var(--oc-color-background-default);
  padding: 0.3rem 0.75rem;
  color: var(--oc-color-text-default);
  font-size: 0.85rem;
  cursor: pointer;
}

.book-tab:hover {
  background: var(--oc-color-background-hover);
}

.book-tab.is-active {
  border-color: var(--oc-color-swatch-brand-default);
  background: var(--oc-color-swatch-brand-default);
  color: var(--oc-color-swatch-brand-contrast);
}

.book-tab-count {
  opacity: 0.7;
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
}
</style>
