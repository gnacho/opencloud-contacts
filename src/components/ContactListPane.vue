<template>
  <aside class="list-pane" :aria-label="$gettext('Contacts')">
    <div class="list-pane-head">
      <input
        v-model="query"
        type="search"
        class="oc-text-input list-pane-search"
        :aria-label="$gettext('Search contacts')"
        :placeholder="$gettext('Search contacts…')"
      />
    </div>
    <ul class="list-pane-items">
      <li v-for="c in shown" :key="c.uid">
        <button
          type="button"
          class="list-pane-item"
          :class="{ 'list-pane-item--active': c.uid === activeUid }"
          :aria-current="c.uid === activeUid ? 'true' : undefined"
          @click="emit('open', c.uid)"
        >
          <span class="list-pane-avatar" :style="avatarStyle(c)">
            <img v-if="c.photoUrl" :src="c.photoUrl" alt="" class="list-pane-img" />
            <template v-else>{{ initials(c) }}</template>
          </span>
          <span class="list-pane-text">
            <span class="list-pane-name">{{ c.displayName }}</span>
            <span class="list-pane-sub">{{ subtitle(c) }}</span>
          </span>
        </button>
      </li>
    </ul>
    <p v-if="!shown.length" class="list-pane-empty">
      {{ $gettext('No contacts match your search.') }}
    </p>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { Contact } from '../types/contact'
import { avatarColor, contactInitials } from '../utils/avatar'
import { matchesQuery } from '../utils/contact-list'

/**
 * The address book down the side of a contact page, so the next person is
 * one click away instead of "back, scroll, find, click". It reads the list in
 * the order the main list was showing, which is also the order the prev/next
 * arrows walk, and it filters on its own without touching that order.
 *
 * The active row is marked by its background alone: a second accent line on
 * the edge was one signal too many on a list this dense.
 */

const props = defineProps<{ contacts: Contact[]; activeUid: string }>()
const emit = defineEmits<{ open: [uid: string] }>()

useGettext()

const query = ref('')

const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  const people = props.contacts.filter((c) => c.kind !== 'group')
  if (!q) return people
  // Same matcher as the main list: two search boxes in one app answering the
  // same question differently is how the pane came to ignore phones and
  // groups (#275).
  return people.filter((c) => matchesQuery(c, q))
})

function subtitle(c: Contact): string {
  return [c.title, c.organization].filter(Boolean).join(' · ') || c.emails[0]?.value || ''
}

function initials(c: Contact): string {
  return contactInitials(c)
}

function avatarStyle(c: Contact): Record<string, string> {
  return c.photoUrl ? {} : { backgroundColor: avatarColor(c.displayName) }
}
</script>

<style scoped>
.list-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--oc-role-outline-variant);
  background: var(--oc-role-surface);
}

.list-pane-head {
  position: sticky;
  top: 0;
  padding: 0.75rem;
  background: var(--oc-role-surface);
  border-bottom: 1px solid var(--oc-role-outline-variant);
}

.list-pane-search {
  width: 100%;
  box-sizing: border-box;
}

.list-pane-items {
  list-style: none;
  margin: 0;
  padding: 0.4rem;
  overflow-y: auto;
  flex: 1;
}

.list-pane-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.7rem;
  padding: 0.5rem 0.6rem;
  border: 0;
  border-radius: 0.6rem;
  background: transparent;
  text-align: left;
  cursor: pointer;
  color: inherit;
}

.list-pane-item:hover {
  background: var(--oc-role-surface-container-high);
}

.list-pane-item--active,
.list-pane-item--active:hover {
  background: color-mix(in srgb, var(--oc-role-primary) 12%, transparent);
}

.list-pane-avatar {
  width: 2.25rem;
  height: 2.25rem;
  flex: none;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  font-size: 0.8rem;
  font-weight: 700;
  color: #fff;
}

.list-pane-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.list-pane-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.list-pane-name {
  font-size: 0.9rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.list-pane-sub {
  font-size: 0.78rem;
  color: var(--oc-role-on-surface-variant);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.list-pane-empty {
  padding: 1rem;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
  text-align: center;
}
</style>
