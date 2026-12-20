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
              :key="m.uid"
              class="groups-face"
              :style="{ backgroundColor: avatarColor(m.displayName) }"
              >{{ contactInitials(m) }}</span
            >
          </span>
          <span class="groups-names">{{ card.members.map((m) => m.displayName).join(', ') }}</span>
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
const { contacts, people, groups, knownGroups, resolveMember } = useContactStore()
const { loadContacts } = useCardDAV()

const loading = ref(false)

interface GroupCard {
  key: string
  name: string
  members: Contact[]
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
  }))
  const byCard = groups.value.map((g) => ({
    key: `g:${g.uid}`,
    name: g.displayName,
    isCard: true,
    uid: g.uid,
    members: (g.members ?? []).map((m) => resolveMember(m)).filter((c): c is Contact => !!c)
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
  color: var(--oc-color-text-muted);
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
  border: 1px solid var(--oc-color-border);
  border-radius: 0.75rem;
  background: var(--oc-color-background-default);
  text-align: left;
  cursor: pointer;
  color: inherit;
}

.groups-card:hover {
  border-color: var(--oc-color-swatch-brand-default);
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
  color: var(--oc-color-text-muted);
}

.groups-faces {
  display: flex;
}

.groups-face {
  width: 2rem;
  height: 2rem;
  margin-right: -0.5rem;
  border-radius: 50%;
  border: 2px solid var(--oc-color-background-default);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 0.65rem;
  font-weight: 700;
}
</style>
