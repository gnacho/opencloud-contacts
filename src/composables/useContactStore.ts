import { ref, computed } from 'vue'
import type { Contact } from '../types/contact'

// Shared state between list and detail view
const contacts = ref<Contact[]>([])

// The sorted/filtered list at the time a contact was opened - used for prev/next navigation
const navigationList = ref<Contact[]>([])

// All unique group names across all contacts, sorted alphabetically
const knownGroups = computed<string[]>(() => {
  const groups = new Set<string>()
  for (const c of contacts.value) {
    for (const g of c.categories ?? []) {
      if (g.trim()) groups.add(g.trim())
    }
  }
  return [...groups].sort()
})

// A KIND:group card names a set of people, not a person, so the two are split
// here and rendered in different places: `people` in the contact list, `groups`
// in their own section.
const people = computed(() => contacts.value.filter((c) => c.kind !== 'group'))
const groups = computed(() => contacts.value.filter((c) => c.kind === 'group'))

export function useContactStore() {
  function findByUid(uid: string): Contact | undefined {
    return contacts.value.find((c) => c.uid === uid)
  }

  /** The bare UID a MEMBER value names: Apple writes urn:uuid:<uid>. */
  function memberUid(member: string): string {
    return member.replace(/^urn:uuid:/i, '')
  }

  /** Resolve a MEMBER value to the loaded contact it names, if any. */
  function resolveMember(member: string): Contact | undefined {
    return findByUid(memberUid(member))
  }

  function setContacts(list: Contact[]) {
    contacts.value = list
  }

  function setNavigationList(list: Contact[]) {
    navigationList.value = list
  }

  return {
    contacts,
    navigationList,
    knownGroups,
    people,
    groups,
    findByUid,
    memberUid,
    resolveMember,
    setContacts,
    setNavigationList
  }
}
