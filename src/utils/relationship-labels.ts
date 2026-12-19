/**
 * Human labels for the relationship catalogue served by the prm module.
 *
 * The backend sends slugs; the wording lives here so that the list, the tree
 * and the picker cannot disagree about what a type is called. An unknown slug
 * returns itself rather than a placeholder: a backend newer than this app must
 * show a relationship the user can still read and delete, not an empty row.
 *
 * The labels answer "what is the other person to this contact", which is the
 * direction the backend documents: a row listed on Ana's panel as `parent` is
 * read as "Ana's parent".
 */

/** The narrow part of vue3-gettext this module needs, so it stays testable. */
export type Translate = (msgid: string, params?: Record<string, string>) => string

/** Groups in the order the panel shows them, closest circle first. */
export const RELATIONSHIP_GROUPS = ['family', 'romantic', 'friendship', 'work', 'other'] as const

export function relationshipLabel(slug: string, $gettext: Translate): string {
  switch (slug) {
    // Family.
    case 'parent':
      return $gettext('Parent')
    case 'child':
      return $gettext('Child')
    case 'sibling':
      return $gettext('Sibling')
    case 'grandparent':
      return $gettext('Grandparent')
    case 'grandchild':
      return $gettext('Grandchild')
    case 'uncle_aunt':
      return $gettext('Uncle or aunt')
    case 'nephew_niece':
      return $gettext('Nephew or niece')
    case 'cousin':
      return $gettext('Cousin')
    case 'godparent':
      return $gettext('Godparent')
    case 'godchild':
      return $gettext('Godchild')

    // Romantic.
    case 'spouse':
      return $gettext('Spouse')
    case 'partner':
      return $gettext('Partner')
    case 'ex_spouse':
      return $gettext('Former spouse')

    // Friendship.
    case 'friend':
      return $gettext('Friend')
    case 'best_friend':
      return $gettext('Best friend')

    // Work.
    case 'boss':
      return $gettext('Manager')
    case 'subordinate':
      return $gettext('Reports to them')
    case 'colleague':
      return $gettext('Colleague')
    case 'mentor':
      return $gettext('Mentor')
    case 'mentee':
      return $gettext('Mentee')

    // Other.
    case 'neighbour':
      return $gettext('Neighbour')
    case 'teacher':
      return $gettext('Teacher')
    case 'student':
      return $gettext('Student')

    default:
      return slug
  }
}

export function relationshipGroupLabel(group: string, $gettext: Translate): string {
  switch (group) {
    case 'family':
      return $gettext('Family')
    case 'romantic':
      return $gettext('Partner')
    case 'friendship':
      return $gettext('Friends')
    case 'work':
      return $gettext('Work')
    default:
      return $gettext('Other')
  }
}

/**
 * Order of a group for display. An unknown group sorts last instead of being
 * dropped, for the same reason an unknown slug is shown: it is the user's data.
 */
export function groupOrder(group: string): number {
  const at = (RELATIONSHIP_GROUPS as readonly string[]).indexOf(group)
  return at === -1 ? RELATIONSHIP_GROUPS.length : at
}
