># OpenCloud Contacts

A CardDAV contacts web application for [OpenCloud](https://opencloud.eu) 8.x, built as a native web extension using the OpenCloud Extension SDK.

[![AI Assisted](https://img.shields.io/badge/AI%20assisted-Claude%20Code-orange?logo=anthropic)](https://claude.ai) [![License: GPL v3](https://img.shields.io/badge/License-GPL%20v3-blue.svg)](LICENSE)

> [!IMPORTANT]
> This project is an independent, community-built tool and is not affiliated with, endorsed by, or associated with the [OpenCloud project](https://opencloud.eu) in any way.

## Features

- Browse and search contacts loaded from CardDAV
- Sort by name, organisation, email or phone
- Contact detail view with prev/next navigation
- Create, edit and delete contacts
- Find and merge duplicate contacts (single group or all at once)
- Import contacts from Thunderbird CSV export
- Fully integrated into the OpenCloud UI (left sidebar, app menu)
- Pair the [phone app](https://github.com/gnacho/ocrm-mobile) by scanning a code, and cut it off again from the same screen
- Optional relationship features: notes, important dates, reminders, logged interactions, tasks, relationships with a family tree, gifts, debts, pets, life events, a journal of the address book and a per-contact timeline (see below)

## Tech Stack

- Vue 3 + TypeScript
- Vite 7 + `@opencloud-eu/extension-sdk` (Module Federation)
- CardDAV via Radicale (OpenCloud built-in)
- pnpm

## Installation

### The easy way (`ocapps-ext`)

Our mirror publishes a build per tag (`contacts-X.Y.Z.zip`), so the app can be
installed and updated from the server with
[`ocapps-ext`](https://github.com/gnacho/ocapps/blob/main/deploy/README.md):

```bash
ocapps-ext install opencloud-contacts   # first install: download, apps.yaml entry, restart, verify
ocapps-ext update                       # update every app that came from a release
ocapps-ext rollback opencloud-contacts  # restore the previous directory
```

It needs a running Radicale behind the OpenCloud proxy (`/carddav/`).

### Option 1: Zip download (manual)

1. Download `contacts-vX.Y.Z.zip` from the [latest release](https://forgejo.linux-nerds.org/frank/opencloud-contacts/releases)
2. Extract the zip — it contains an `opencloud-contacts/` folder
3. Copy that folder into your OpenCloud apps directory:
   ```
   config/opencloud/apps/opencloud-contacts/
   ```
4. Restart the OpenCloud container

OpenCloud will pick up the new app automatically on the next start. No changes to `docker-compose.yml` or `csp.yaml` are required.

### Option 2: Build from source

```bash
# Clone the repository
git clone https://forgejo.linux-nerds.org/frank/opencloud-contacts.git
cd opencloud-contacts

# Install dependencies
pnpm install

# Build
pnpm build
```

Copy the contents of `dist/` into your OpenCloud apps directory:

```
config/opencloud/apps/opencloud-contacts/
```

Then restart the OpenCloud container.

## Authentication

OpenCloud uses Bearer tokens (OAuth2/OIDC via Keycloak). Radicale only accepts HTTP Basic Auth. The app handles this transparently:

1. Obtains a Bearer token from the OpenCloud auth store
2. Exchanges it for an App Token via `POST /auth-app/tokens`
3. Uses `Basic base64(username:app-token)` for all CardDAV requests

An app token is an account-wide app password, so it is **never persisted**. It
is held in memory for the lifetime of the page, expires after an hour (renewed
five minutes early so a long batch does not run into the expiry), and is dropped
and replaced when a request comes back `401` or `403`. Closing the tab revokes
it. A page reload simply obtains a new one, which is the point: nothing readable
by another script on the origin is left behind. Tokens written to `localStorage`
by older versions are revoked and removed on first use.

## Relationship features (optional)

A contact card answers "how do I reach this person". It says nothing about the
relationship: when you last spoke, what you talked about, whose anniversary is
next week, what you promised to do for them. The detail view grows a
**Relationship** panel that keeps all of that, in the spirit of a personal CRM
such as [Monica](https://www.monicahq.com/).

That state does not fit in a vCard, so it is not stored in one. It lives in the
`prm` module of [ocapps](https://github.com/gnacho/ocapps), which keys every row
by the address book and the vCard UID the contact already has. CardDAV stays the
only owner of the contact's identity: nothing here rewrites a vCard, and the
contacts keep syncing with every other client untouched.

The panel shows three facts at the top (last interaction, next reminder, open
tasks) and six tabs:

| Tab | What it holds |
| --- | --- |
| Activity | One composer for an interaction, a note, a task or a reminder, and the merged timeline, filterable to notes, interactions or tasks |
| Dates and reminders | Birthdays and anniversaries, with the year optional, plus their reminders |
| Relationships | Family, partner, friends and colleagues, plus a family tree drawn from them |
| Life events | What happened to them and who else was there |
| Pets | Their animals, with species, breed and dates |
| Gifts and debts | Gifts and ideas, and debts in either direction |

Address-book-wide pages sit in the app's navigation next to the list:
**Dashboard** (history by year, what needs attention, what is coming up),
**Reminders**, **Pets**, **Groups** and **Settings**, where each user can
switch the relationship features off for themselves and hide sections of the
contact page.

Beside the panel there is a **Journal** in the app's navigation, because an
entry is about a day rather than about a person: most of them mention nobody,
and the ones that mention somebody also show up on that contact's timeline.

Two things about life events and the journal are worth knowing first:

- **A life event is one shared row, not a copy per person.** Two people who were
  at the same wedding read the same event, so editing it from either contact
  edits it for both and deleting it removes it from both. The app says who else
  it affects before it does either, naming them.
- **An event's date needs the year and nothing else; a journal entry needs the
  whole day.** The inversion is deliberate: a history is read by year, and
  "they moved in 2011" is worth keeping when the month is gone, while an entry
  about an unknown day is not an entry about a day. A journal entry can also
  carry one of five moods, or none, and none is not "ok".

Three things about gifts, debts and pets are worth knowing before you rely on them:

- **Money is never mixed between currencies.** Amounts are held as whole units
  of the currency's smallest denomination, with the currency beside them, and
  there are no exchange rates anywhere in the app. A contact who owes you in
  euros and whom you owe in pounds gets two balances, not one total that would
  look authoritative and be wrong.
- **A gift's direction is its status.** An idea and a present given are the same
  row at different stages; something you received from them is the third state.
  A debt is the other way round: who owes whom is a field of its own, because it
  does not change when the debt is settled.
- **A pet's dates have no timezone and an optional year.** An adopted animal
  often has no known birth year, and a birthday pushed through a timezone is how
  it ends up a day early.

Addresses are deliberately not in that tab: an address belongs to the vCard, where
every other CardDAV client can already read it.

### Enabling it

The module ships **disabled**. Until an administrator turns it on, the whole API
namespace answers `404`, the panel renders nothing and the app is a plain
address book. On the ocapps side:

```bash
OCAPPS_PRM_ENABLED=true
```

and the reverse proxy has to forward `/index.php/apps/prm/` to ocapps, the same
way the other modules are forwarded (see the ocapps `deploy/` directory).

Nothing else is needed on this side: the app talks to the module with the
OpenCloud Bearer token of the session, so there is no second login and no
separate app token.

## The phone app

[ocrm-mobile](https://github.com/gnacho/ocrm-mobile) is an Android client for
the same contacts and the same relationship state, built to work offline. It
needs a server, a login, a credential and the address books to read, and typing
four of those into a phone by hand is how one of them ends up wrong, so
**Settings → Phone app** hands it all over at once, as a QR to scan or as text
to paste:

```
ocrm1:<base64url of {"v":1,"server","user","token","books","expires"}>
```

The reader is `ConnectionCode.decode` in that client and the writer is
[`src/utils/mobile-link.ts`](src/utils/mobile-link.ts) here. It refuses to build
a code with a field missing, because the phone answers an incomplete one with
"invalid code" and its user has no way to tell which part was dropped.

Three things about it are worth knowing before handing one out:

- **It is an account-wide app password.** Anybody who photographs the screen has
  the account until the token is revoked, which is why the code is never
  persisted here, is shown only while the screen is open, and can be revoked
  from the same place it was created.
- **The phone's token is its own.** A separate label (`ocrm-mobile`) and a one
  year expiry, not the hourly `contacts-app` ones this app mints for CardDAV and
  revokes when the tab closes: a background sync that stops at the hour is an
  app that silently does nothing. Revoking a phone therefore cuts off that phone
  and nothing else.
- **The books travel as collection paths**, which is exactly the key the
  relationship module stores state by. A code carrying a full URL, or a path
  without its trailing slash, produces a phone whose every lookup misses in
  silence rather than failing.

Over plain `http://` the screen refuses to create one and says so. The phone
rejects such a code anyway unless it is a debug build, and the only thing a
silent one would achieve is sending the password in clear text first.

## CSV Import

Supports Thunderbird address book exports (CSV, German column headers). To import:

1. In Thunderbird: **Tools → Export → CSV**
2. In the Contacts app: click **Import**
3. Optionally check **Delete all existing contacts before import**
4. Select the CSV file and click **Import**

## Project Structure

```
src/
├── config.ts                   # App-ID constant (APP_ID)
├── index.ts                    # App entry point (defineWebApplication)
├── types/
│   ├── contact.ts              # TypeScript interfaces
│   └── prm.ts                  # Relationship state (ocapps prm module)
├── views/
│   ├── ContactsView.vue        # List view
│   ├── ContactDetailView.vue   # Detail view
│   ├── JournalView.vue         # Journal of the address book
│   ├── HomeView.vue            # Dashboard of the address book
│   ├── RemindersView.vue       # Every pending reminder
│   ├── PetsView.vue            # Every pet
│   ├── GroupsView.vue          # Groups from the vCard
│   └── SettingsView.vue        # Per-user switches
├── components/
│   ├── ImportDialog.vue        # CSV import dialog
│   ├── NewContactDialog.vue    # Create contact dialog
│   ├── EditContactDialog.vue   # Edit contact dialog
│   ├── PRMPanel.vue            # Relationship panel (tabs)
│   ├── PRMNotes.vue            # Notes tab
│   ├── PRMActivities.vue       # Logged interactions tab
│   ├── PRMDates.vue            # Important dates
│   ├── PRMReminders.vue        # Reminders of those dates
│   ├── PRMTasks.vue            # Tasks tab
│   ├── PRMTimeline.vue         # Merged timeline
│   ├── PRMRelationships.vue    # Relationships tab
│   ├── PRMFamilyTree.vue       # Family tree, laid out by distance
│   ├── PRMLifeEvents.vue       # Life events tab, with shared participants
│   ├── JournalEntries.vue      # Journal entries, editor and list
│   ├── PRMComposer.vue         # One line to add an interaction, note, task or reminder
│   ├── ContactListPane.vue     # The address book beside a contact page
│   ├── CRMPage.vue             # Frame of the address-book-wide pages
│   ├── PRMGifts.vue            # Gifts and ideas
│   ├── PRMDebts.vue            # Debts, with a balance per currency
│   ├── PRMPets.vue             # Pets
│   └── MobileLink.vue          # Pairing the phone app (QR, code, revoking)
├── test-utils/
│   └── mount.ts                # Mounts a component with the host's globals
├── composables/
│   ├── useCardDAV.ts           # CardDAV communication
│   ├── useContactStore.ts      # Shared reactive state
│   ├── usePRM.ts               # Relationship state of one contact
│   ├── useCRM.ts               # Whether the CRM is on: server answer + user switch
│   ├── useCRMBook.ts           # Book in view and client for the book-wide pages
│   ├── useJournal.ts           # Journal of an address book
│   └── useMobileLink.ts        # App tokens handed to the phone app
└── utils/
    ├── vcard-parser.ts         # vCard 3/4 → Contact, keeping what it cannot model
    ├── vcard-builder.ts        # Contact → vCard 3.0, writing all of it back
    ├── csv-importer.ts         # Thunderbird CSV → vCard
    ├── prm-client.ts           # prm API client (degrades when absent)
    ├── prm-format.ts           # Civil dates vs instants, countdowns
    ├── event-labels.ts         # Life event catalogue and moods, as wording
    ├── money.ts                # Minor units in, locale text out, no floats
    ├── relationship-labels.ts  # Wording for the relationship catalogue
    ├── relationship-tree.ts    # Deterministic layout of the family tree
    ├── species-labels.ts       # Wording for the pet species catalogue
    └── mobile-link.ts          # The `ocrm1:` connection code the phone reads
```

## What a save is allowed to change

A save writes the whole card back, so anything the parser does not keep is
anything the app deletes from somebody's address book. The rule is that what
gets uploaded contains everything that was read, and it is checked by a
round-trip test over real exports from iOS, DAVx5, Google and Thunderbird:
parsing what the builder wrote has to give the same contact back.

Properties the app does not model ride along verbatim, photos included. A
photo given as a URL is deliberately not fetched, because reading a card
should not tell a third party about it, and one whose payload this build
cannot decode cannot be shown either: neither is a reason to erase it, so both
are kept and written back untouched.

The output is vCard 3.0 whatever came in, which is a real downgrade of a 4.0
card and is on purpose: the body is 3.0 syntax throughout, and declaring 4.0
over it would be a header that lies to everything that reads the card next.

## Tests

```bash
pnpm test          # the whole suite
pnpm lint          # eslint, no warnings allowed
pnpm type-check    # vue-tsc
```

Most tests run without a DOM, because most of what is worth asserting is pure:
the vCard round trip, the civil dates, the money, the client's routes. The
tests under `src/components` mount the component instead, and declare that with
a `// @vitest-environment jsdom` line of their own, so a change to a template
fails here rather than in production.

Two things about that are worth knowing before adding one:

- **`src/test-utils/mount.ts` is the only way in.** It supplies the two things
  the host application normally provides, the gettext instance behind every
  `$gettext` and the `oc-*` components of the design system, and it mounts
  against the real translation file, so a test can assert the Spanish wording
  the user sees. The `oc-*` stubs are render functions rather than templates
  because the `vue` the test run resolves is the runtime-only build.
- **Wrappers are attached to the document, and that is not cosmetic.** jsdom
  only computes styles for elements that are in the document, so `isVisible()`
  on a detached tree answers `true` for an element `v-show` has set to
  `display: none`: an assertion that something is hidden fails for the wrong
  reason, and an assertion that something is visible passes for a panel showing
  nothing at all.

Two tests read the sources as text rather than running them, for failures no
rendering can reach: `component-resolution.spec.ts` checks every tag against
the name it was imported under, which is a mistake the bundler hides by
removing the component, and `l10n-parity.spec.ts` checks that every string the
app can show has a Spanish translation, and that no translation outlives the
string it was written for.

## Documentation

Detailed developer documentation (also available in DokuWiki format):

- [`docs/opencloud-extension-development.md`](docs/opencloud-extension-development.md)
- [`docs/opencloud-extension-development.dokuwiki`](docs/opencloud-extension-development.dokuwiki)

Covers: authentication flow, CardDAV API, routing quirks, known pitfalls, server configuration and a checklist for building new extensions.

## License

GPL-3.0-only
