<template>
  <div class="groups-page">
    <div class="groups-inner">
      <header>
        <h1 class="groups-title">{{ $gettext('Groups') }}</h1>
        <p class="groups-subtitle">
          {{
            $gettext(
              'Groups come from the vCard (categories and group cards), so every other CardDAV client sees them too.'
            )
          }}
        </p>
      </header>

      <div v-if="loading" class="groups-loading">
        <oc-spinner size="medium" :aria-label="$gettext('Loading contacts…')" />
      </div>
      <p v-else-if="!cards.length" class="groups-empty">{{ $gettext('No groups yet.') }}</p>

      <div class="groups-grid">
        <button
          v-for="card in cards"
          :key="card.key"
          type="button"
          class="groups-card"
          @click="open(card)"
        >
          <span class="groups-card-head">
            <span class="groups-name">{{ card.name }}</span>
            <span class="groups-count">{{
              $ngettext('%{n} person', '%{n} people', card.members.length, {
                n: String(card.members.length)
              })
            }}</span>
          </span>
          <span class="groups-faces" aria-hidden="true">
            <span
              v-for="m in card.members.slice(0, 7)"
              :key="m.key"
              class="groups-face"
              :class="{ 'groups-face-unknown': !m.contact }"
              :style="{ backgroundColor: avatarColor(m.name) }"
              >{{ m.contact ? contactInitials(m.contact) : '?' }}</span
            >
          </span>
          <span class="groups-names">{{ card.members.map((m) => m.name).join(', ') }}</span>
          <span v-if="card.isCard" class="groups-kind">{{ $gettext('Group card') }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from '@opencloud-eu/web-pkg'
import { useGettext } from 'vue3-gettext'
import { useCardDAV } from '../composables/useCardDAV'
import { useContactStore } from '../composables/useContactStore'
import { avatarColor, contactInitials } from '../utils/avatar'
import type { Contact } from '../types/contact'
import { APP_ID } from '../config'

/**
 * Groups, as the vCard knows them. Two shapes exist in the wild: a CATEGORIES
 * value on each member (Thunderbird, Google) and a KIND:group card listing its
 * MEMBERs (Apple). Both are shown, side by side, without converting one into
 * the other: either conversion would rewrite cards other clients own.
 *
 * This page needs no relationship module, so it is there with the CRM off.
 */

useGettext()
const router = useRouter()
const { contacts, people, groups, knownGroups, resolveMember, memberUid } = useContactStore()
const { loadContacts } = useCardDAV()

const loading = ref(false)

/**
 * One member of a group, resolved or not. A member can name a contact in a
 * book this page has not loaded, or one that has been deleted, and this page
 * used to drop those: it filtered the unresolved ones out and then printed
 * `members.length` as the number of people, so a card with four members read
 * "1 person" with nothing saying where the others went. Every other place that
 * lists members shows the bare uid instead, on purpose (#223).
 */
interface GroupMember {
  /** Unique within the card: the contact's uid, or the raw MEMBER value. */
  key: string
  /** The member's name, or the bare uid when there is no card to name it. */
  name: string
  /** The card it names, when the book has one. */
  contact?: Contact
}

interface GroupCard {
  key: string
  name: string
  members: GroupMember[]
  isCard: boolean
  uid?: string
}

const cards = computed<GroupCard[]>(() => {
  const byCategory = knownGroups.value.map((name) => ({
    key: `c:${name}`,
    name,
    isCard: false,
    members: people.value
      .filter((c) => c.categories?.some((g) => g.trim() === name))
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .map((c) => ({ key: c.uid, name: c.displayName, contact: c }))
  }))
  const byCard = groups.value.map((g) => ({
    key: `g:${g.uid}`,
    name: g.displayName,
    isCard: true,
    uid: g.uid,
    members: (g.members ?? []).map((m) => {
      const contact = resolveMember(m)
      return contact
        ? { key: contact.uid, name: contact.displayName, contact }
        : { key: m, name: memberUid(m) }
    })
  }))
  return [...byCategory, ...byCard].sort((a, b) => a.name.localeCompare(b.name))
})

function open(card: GroupCard) {
  if (card.uid) {
    void router.push({ path: `/${APP_ID}/contact/${encodeURIComponent(card.uid)}` })
    return
  }
  // The list's search already matches categories, so a group is a search.
  void router.push({ path: `/${APP_ID}/list`, query: { q: card.name } })
}

onMounted(async () => {
  if (contacts.value.length) return
  loading.value = true
  try {
    await loadContacts()
  } catch {
    // The empty state below says the rest.
  } finally {
    loading.value = false
  }
})
</script>

<style scoped>
.groups-page {
  height: 100%;
  overflow-y: auto;
  padding: 1.75rem 2rem 3rem;
  box-sizing: border-box;
}

.groups-inner {
  max-width: 76rem;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.groups-title {
  margin: 0;
  font-size: 1.7rem;
  font-weight: 700;
}

.groups-subtitle,
.groups-empty {
  margin: 0.25rem 0 0;
  color: var(--oc-role-on-surface-variant);
}

.groups-loading {
  display: flex;
  justify-content: center;
  padding: 3rem 0;
}

.groups-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
  gap: 0.75rem;
}

.groups-card {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem 1.1rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.75rem;
  background: var(--oc-role-surface);
  text-align: left;
  cursor: pointer;
  color: inherit;
}

.groups-card:hover {
  border-color: var(--oc-role-primary);
}

.groups-card-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.5rem;
}

.groups-name {
  font-size: 1.05rem;
  font-weight: 700;
}

.groups-count,
.groups-names,
.groups-kind {
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.groups-faces {
  display: flex;
}

.groups-face {
  width: 2rem;
  height: 2rem;
  margin-right: -0.5rem;
  border-radius: 50%;
  border: 2px solid var(--oc-role-surface);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 0.65rem;
  font-weight: 700;
}

/* A member with no card in the book: present and counted, but there is no
   name to take initials from, so it reads as a gap rather than a person. */
.groups-face-unknown {
  background-color: var(--oc-role-surface-container-high) !important;
  color: var(--oc-role-on-surface-variant);
}
</style>
