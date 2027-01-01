import type { Contact, ContactEmail, ContactPhone, ContactWebsite } from '../types/contact'

export interface DuplicateGroup {
  key: string
  contacts: Contact[]
}

function normalize(s: string): string {
  return s.toLowerCase().trim().replace(/\s+/g, ' ')
}

export function findDuplicates(contacts: Contact[]): DuplicateGroup[] {
  const groups = new Map<string, Contact[]>()

  for (const contact of contacts) {
    const key = normalize(contact.displayName)
    if (!key) continue
    const group = groups.get(key)
    if (group) {
      group.push(contact)
    } else {
      groups.set(key, [contact])
    }
  }

  return Array.from(groups.entries())
    .filter(([, members]) => members.length > 1)
    .map(([key, members]) => ({ key, contacts: members }))
    .sort((a, b) => a.key.localeCompare(b.key))
}

const GROUP = /^([A-Za-z0-9.-]+)\.(?=[A-Za-z0-9-]+[;:])/

/**
 * The contacts with their group prefixes told apart. Every Apple card numbers
 * its groups from "item1", so put together as they are, the label of one card
 * would land on the phone of another.
 */
function withOwnGroups(selected: Contact[]): Contact[] {
  const taken = new Set<string>()
  return selected.map((c) => {
    const renamed = new Map<string, string>()
    const own = (group: string): string => {
      const key = group.toLowerCase()
      let name = renamed.get(key)
      if (!name) {
        name = group
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${group}-${n}`
        renamed.set(key, name)
      }
      return name
    }
    const regroup = <T extends { group?: string }>(entries: T[]): T[] =>
      entries.map((e) => (e.group ? { ...e, group: own(e.group) } : e))
    const out = {
      ...c,
      emails: regroup(c.emails),
      phones: regroup(c.phones),
      addresses: regroup(c.addresses),
      websites: c.websites && regroup(c.websites),
      unrecognized: c.unrecognized?.map((line) =>
        line.replace(GROUP, (_, group) => `${own(group)}.`)
      )
    }
    for (const name of Object.values(c.propGroups ?? {})) own(name)
    for (const name of renamed.values()) taken.add(name.toLowerCase())
    return out
  })
}

/**
 * Merge selected contacts into one. The first contact in the array is the
 * base: its uid, href and name fields are kept. Multi-value fields are
 * unioned and deduplicated; scalar fields take the first non-empty value.
 */
export function mergeContacts(contacts: Contact[]): Contact {
  const selected = withOwnGroups(contacts)
  const base = selected[0]

  const emailsSeen = new Set<string>()
  const emails: ContactEmail[] = []
  for (const c of selected) {
    for (const e of c.emails) {
      const key = e.value.toLowerCase()
      if (!emailsSeen.has(key)) {
        emailsSeen.add(key)
        emails.push(e)
      }
    }
  }

  const phonesSeen = new Set<string>()
  const phones: ContactPhone[] = []
  for (const c of selected) {
    for (const p of c.phones) {
      // A value with no digits has nothing left to compare by but itself.
      const key = p.value.replace(/\D/g, '') || p.value
      if (!phonesSeen.has(key)) {
        phonesSeen.add(key)
        phones.push(p)
      }
    }
  }

  const categoriesSet = new Set<string>()
  for (const c of selected) for (const cat of c.categories ?? []) categoriesSet.add(cat)

  const websitesSeen = new Set<string>()
  const websites: ContactWebsite[] = []
  for (const c of selected) {
    for (const w of c.websites ?? []) {
      if (!websitesSeen.has(w.value)) {
        websitesSeen.add(w.value)
        websites.push(w)
      }
    }
  }

  // Addresses: keep all (no reliable dedup key)
  const addresses = selected.flatMap((c) => c.addresses)

  // Properties the parser does not model are kept precisely so that saving a
  // card cannot erase them from the server. A merge used to erase them through
  // the back door: only the base's were carried over, and the other cards are
  // deleted a few lines after this result is written.
  //
  // Deduplicated by exact line rather than merged blindly. Two Apple-style
  // cards for the same person each carry `X-ABShowAs:COMPANY`, which would
  // otherwise be written twice. A line in a group is compared as its own card
  // wrote it, and only dropped when the entry it belongs to was dropped too.
  const groupsLeft = new Set(
    [...emails, ...phones, ...addresses, ...websites].map((e) => e.group?.toLowerCase())
  )
  const unrecognizedSeen = new Set<string>()
  const unrecognized: string[] = []
  selected.forEach((c, i) => {
    c.unrecognized?.forEach((line, j) => {
      const original = contacts[i].unrecognized![j]
      const group = GROUP.exec(line)?.[1].toLowerCase()
      if (unrecognizedSeen.has(original) && !(group && groupsLeft.has(group))) return
      unrecognizedSeen.add(original)
      unrecognized.push(line)
    })
  })

  // ORG is one value with components, so it is taken as a block from the first
  // card that carries any part of it. Resolving its three fields apart took the
  // company from one card and the department from another, and wrote back an
  // ORG line that said something true of neither: a person working in the
  // other employer's department, with the third component dropped on the way.
  //
  // `orgUnits` alone is not the reason this is a block: a card can carry a
  // department with no company at all, so the test is "any part of ORG", not
  // "has an organization".
  const orgSource = selected.find(
    (c) => c.organization || c.department || (c.orgUnits?.length ?? 0) > 0
  )

  // Notes hold free-form information a scalar first() silently discarded
  // (issue #5): concatenate the distinct ones instead. Duplicated text is
  // only kept once.
  const notesSeen = new Set<string>()
  const notes: string[] = []
  for (const c of selected) {
    const n = (c.note ?? '').trim()
    if (n && !notesSeen.has(n.toLowerCase())) {
      notesSeen.add(n.toLowerCase())
      notes.push(n)
    }
  }

  function first<K extends keyof Contact>(key: K): Contact[K] | undefined {
    for (const c of selected) {
      const v = c[key]
      if (v !== undefined && v !== null && v !== '') return v as Contact[K]
    }
    return undefined
  }

  return {
    ...base,
    emails,
    phones,
    addresses,
    categories: [...categoriesSet],
    websites,
    unrecognized: unrecognized.length ? unrecognized : undefined,
    organization: orgSource?.organization,
    department: orgSource?.department,
    orgUnits: orgSource?.orgUnits,
    title: first('title'),
    nickname: first('nickname'),
    note: notes.length ? notes.join('\n\n') : undefined,
    birthday: first('birthday'),
    photoUrl: first('photoUrl'),
    custom1: first('custom1'),
    custom2: first('custom2'),
    custom3: first('custom3'),
    custom4: first('custom4')
  }
}
