<template>
  <section class="groups-section" :aria-label="$gettext('Groups')">
    <h2 class="groups-title">{{ $gettext('Groups') }}</h2>
    <ul class="groups-list">
      <li v-for="group in groups" :key="group.uid" class="group-item">
        <button type="button" class="group-name" @click="emit('open', group)">
          {{ group.displayName }}
        </button>
        <span class="contact-badge">{{ $gettext('Group') }}</span>
        <!--
          The members read as one sentence, so the comma has to touch the name
          in front of it: that is why the separator below opens against the
          closing tag of the name with no space between them. Measured rather
          than assumed - with a newline there the list renders as
          "Ada Lovelace , Charles Babbage". Vue drops a newline between two
          plain elements, but not this one, between the branch of a
          v-if/v-else and the element after it.
        -->
        <span class="group-members">
          <template v-for="({ member, contact }, i) in membersOf(group)" :key="member">
            <button
              v-if="contact"
              type="button"
              class="group-member-link"
              @click="emit('open', contact)"
            >
              {{ contact.displayName }}
            </button>
            <span v-else class="group-member-unknown">{{ memberUid(member) }}</span><span
              v-if="i < (group.members?.length ?? 0) - 1"
              class="group-member-sep"
              >,
            </span>
          </template>
        </span>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
/**
 * The `KIND:group` cards above the list.
 *
 * A group card is a container of members, not a person, which is why it is not
 * a row or a card in the list proper. Each member is shown by name when it
 * resolves to a card in the book, and by its bare uid when it does not - a
 * member can point at a contact in another address book, or at one that has
 * been deleted, and showing the uid is how that stays visible instead of
 * silently shrinking the group.
 */
import { useGettext } from 'vue3-gettext'
import type { Contact } from '../types/contact'
import { useContactStore } from '../composables/useContactStore'

const { $gettext } = useGettext()
const { resolveMember, memberUid } = useContactStore()

defineProps<{ groups: Contact[] }>()

const emit = defineEmits<{ open: [contact: Contact] }>()

function membersOf(group: Contact): { member: string; contact?: Contact }[] {
  return (group.members ?? []).map((member) => ({ member, contact: resolveMember(member) }))
}
</script>

<style scoped>
.groups-section {
  margin-bottom: 1.5rem;
}

.groups-title {
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--oc-role-on-surface-variant);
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
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.5rem;
  background: var(--oc-role-surface-container-high);
  max-width: 100%;
}

.group-name {
  border: 0;
  background: transparent;
  padding: 0;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--oc-role-on-surface);
  cursor: pointer;
}

.group-name:hover {
  color: var(--oc-role-primary);
  text-decoration: underline;
}

.contact-badge {
  display: inline-block;
  margin-left: 0.4rem;
  padding: 0 0.4rem;
  border-radius: 4px;
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  background: var(--oc-role-surface-container-high);
  color: var(--oc-role-on-surface-variant);
  vertical-align: middle;
}

.group-members {
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.group-member-link {
  border: 0;
  background: transparent;
  padding: 0;
  font-size: inherit;
  color: var(--oc-role-primary);
  cursor: pointer;
  text-decoration: none;
}

.group-member-link:hover {
  text-decoration: underline;
}

.group-member-unknown,
.group-member-sep {
  color: var(--oc-role-on-surface-variant);
}
</style>
