<template>
  <div class="contacts-cards" role="group" :aria-label="$gettext('Contacts')">
    <article
      v-for="contact in contacts"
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
 */
import { useGettext } from 'vue3-gettext'
import type { Contact } from '../types/contact'
import ContactAvatar from './ContactAvatar.vue'
import ContactCategoryChips from './ContactCategoryChips.vue'
import ContactChannelLink from './ContactChannelLink.vue'

const { $gettext } = useGettext()

defineProps<{
  contacts: Contact[]
  selected: Set<string>
}>()

const emit = defineEmits<{
  open: [contact: Contact]
  'toggle-select': [uid: string, event: MouseEvent]
}>()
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
