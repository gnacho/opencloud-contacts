export interface ContactEmail {
  value: string
  type?: string // WORK, HOME, INTERNET, …
  /** RFC 6350 §5.3: the preferred entry. A hint rather than a type, which is
   *  why it is a field of its own instead of another word in `type`. */
  pref?: boolean
  /** Parameters this app does not model, kept verbatim so saving does not
   *  erase them (for example LABEL=, MEDIATYPE=, ALTID=, X-SKYPE). */
  extraParams?: string[]
  /** Group prefix ("item1" in `item1.TEL`), which ties other lines to this one. */
  group?: string
}

export interface ContactPhone {
  value: string
  type?: string // CELL, WORK, HOME, FAX, …
  pref?: boolean
  /** Parameters this app does not model, kept verbatim so saving does not
   *  erase them (for example LABEL=, MEDIATYPE=, ALTID=, X-SKYPE). */
  extraParams?: string[]
  /** Group prefix ("item1" in `item1.TEL`), which ties other lines to this one. */
  group?: string
}

export interface ContactAddress {
  poBox?: string // RFC 6350 ADR component 1
  extended?: string // RFC 6350 ADR component 2 (unit, floor, …)
  street?: string
  city?: string
  region?: string
  postalCode?: string
  country?: string
  type?: string // HOME, WORK, …
  pref?: boolean
  /** Parameters this app does not model, kept verbatim so saving does not
   *  erase them (for example LABEL=, MEDIATYPE=, ALTID=, X-SKYPE). */
  extraParams?: string[]
  /** Group prefix ("item1" in `item1.TEL`), which ties other lines to this one. */
  group?: string
}

export interface ContactWebsite {
  value: string
  type?: string // HOME, WORK, …
  pref?: boolean
  /** Parameters this app does not model, kept verbatim so saving does not
   *  erase them (for example MEDIATYPE=, ALTID=, X-SKYPE). */
  extraParams?: string[]
  /** Group prefix ("item1" in `item1.TEL`), which ties other lines to this one. */
  group?: string
}

/** A CardDAV address book collection: its collection URL and display name. */
export interface AddressBook {
  /** Collection URL with a trailing slash, e.g. https://cloud/carddav/u/contacts/ */
  href: string
  /** Human name of the collection (DAV:displayname), for the picker and lists. */
  displayName: string
}

export interface Contact {
  /**
   * Parameters this app does not model, for properties it stores as a single
   * field: `{ NOTE: ['LANGUAGE=es'], TITLE: ['X-ROLE=main'] }`. The same job
   * `extraParams` does for EMAIL, TEL and ADR, which are lists and can hang
   * their own (#240). Keyed by property name, which is unambiguous because the
   * parser keeps one value per card for each of these.
   */
  propParams?: Record<string, string[]>
  /** Group prefixes of those same properties, by property name. */
  propGroups?: Record<string, string>
  /** Unique identifier – the vCard UID or the href path from CardDAV */
  uid: string
  /** Full CardDAV URL – used for PUT/DELETE */
  href?: string
  /** Server ETag of the stored vCard. Sent as If-Match on update so a change
   *  made by another client surfaces as a 412 instead of being overwritten. */
  etag?: string
  /** Formatted / display name (FN field) */
  displayName: string
  /** Structured name parts */
  firstName?: string
  lastName?: string
  middleName?: string
  prefix?: string
  suffix?: string
  /** Nickname */
  nickname?: string
  /** Organisation */
  organization?: string
  /** Department (part of ORG field) */
  department?: string
  /** ORG components from the third on: team, unit, whatever the card carries.
   *  Kept verbatim, including the empty ones in the middle, because collapsing
   *  a blank level moves everything below it up a level. */
  orgUnits?: string[]
  /** Job title */
  title?: string
  /** Custom fields (Thunderbird Benutzerdef. 1–4) */
  custom1?: string
  custom2?: string
  custom3?: string
  custom4?: string
  /** Email addresses */
  emails: ContactEmail[]
  /** Phone numbers */
  phones: ContactPhone[]
  /** Postal addresses */
  addresses: ContactAddress[]
  /** Websites */
  websites?: ContactWebsite[]
  /** Birthday (YYYYMMDD or YYYY-MM-DD) */
  birthday?: string
  /** Raw vCard string (for debugging / future use) */
  raw: string
  /** Data URI or URL for the photo */
  photoUrl?: string
  /**
   * Raw lines of properties the parser does not model (REV, IMPP, X-*, …).
   * They are written back verbatim so saving a contact does not erase them
   * from the server.
   */
  unrecognized?: string[]
  /** Notes */
  note?: string
  /** Contact groups / categories (CATEGORIES field) */
  categories?: string[]
  /**
   * vCard KIND (RFC 6350 §6.1.4), lowercased. Only `group` is modelled: a
   * group card names a set of people, not a person, so it is rendered apart
   * from the contact list. Any other KIND (individual, org, location) is left
   * in `unrecognized` and round-tripped verbatim.
   */
  kind?: string
  /**
   * Member UIDs of a group (RFC 6350 §6.6.5). Values are kept raw as the
   * `MEMBER` property wrote them (`urn:uuid:…` for Apple's vCard 3.0
   * spelling), so saving writes them back exactly; resolution strips the
   * `urn:uuid:` prefix to match against `uid`.
   */
  members?: string[]
}
