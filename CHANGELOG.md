# Changelog

All notable changes to this project will be documented in this file.

## [0.18.26] - 2026-12-29

### Fixed

- Parameters on `URL` entries survive a save. `URL;TYPE=HOME:https://…` came
  back as a bare `URL:`, and it was the last modelled property losing them:
  it is repeatable, so the property-keyed map from #240 could not carry them,
  and its `TYPE` had no model. `websites` is now a list of objects like
  `EMAIL`, `TEL` and `ADR`, each keeping its type, preference and parameters
  the app does not model, and the editor offers the type (#268).
- The contact sheet shows the websites a card stores, and no longer calls a
  contact whose only data is one "no details yet". Only `http:` and `https:`
  become links: a `URL:javascript:…` from another client is printed as text
  (#272).
- The contact sheet shows the nickname the editors ask for, and counts it as
  a detail (#277).
- The list pane beside the contact sheet uses the same matcher as the main
  list: it finds a contact by phone or group too, and both find a contact by
  its title or website (#275).

### Changed

- vite 8.4.6 and vue-router 5.7.7.

## [0.18.25] - 2026-12-27

### Fixed

- Parameters on the properties the app stores as a single field are no longer
  dropped when a contact is saved. A card arriving as `NOTE;LANGUAGE=es:Una nota`
  went back to the server as a bare `NOTE:`, and the same happened to `FN`, `N`,
  `ORG`, `TITLE`, `NICKNAME` and `CATEGORIES`. `EMAIL`, `TEL` and `ADR` were never
  affected: they are lists of objects and each entry carries its own parameters.
  Nor were the properties this app does not model, which are written back
  verbatim. The loss landed on exactly the properties it understands (#240).
  `URL` is still affected and tracked separately (#268): it is repeatable and
  modelled as a plain string, so it needs a model change rather than a map.

### Changed

- The test suite no longer fails on a loaded machine. The three heaviest specs
  state the timeout their work needs instead of relying on the 5 s default (#263).

## [0.18.24] - 2026-12-27

### Build

- The six dependency pins are declared where pnpm 11 still reads them. pnpm 11 no
  longer reads the `pnpm` field in `package.json`: it ignores it with a warning
  and exits 0, so every pin disappeared from the lockfile and five packages
  resolved back to the versions they were pinned away from, axios among them.
  They now live in `pnpm-workspace.yaml`, which pnpm 10 and 11 both read.
  Nothing here reaches a browser: the three scoped pins hang off
  `@module-federation/dts-plugin`, which generates type declarations at build
  time, `happy-dom` only runs tests, and no chunk of the published bundle
  mentions axios at all. It keeps the build tree clean, not the product.

### Changed

- The `@opencloud-eu` packages are on 9.0.0, taken as one upgrade rather than
  four, since `web-pkg` re-exports from `web-client` and the SDK expects both.
- vite 8.4.5 and vue-tsc 3.4.4.
- CI builds on Node 24, which is supported until 2028. Node 22 reaches end of
  life in April 2027.
- Dependabot watches this repository and groups coupled families, so a major
  that spans several packages arrives as one pull request instead of four.

## [0.18.23] - 2026-12-23

### Fixed
- A reminder can now keep a date whose year nobody knows. The date field has to
  show some year, so one was always filled in and saving recorded it: asking to
  be reminded of a birthday you only know the day of stored it as this year, and
  reopening such a reminder and saving it untouched did the same. The year is
  also the anchor of the recurrence, so a frozen one pinned an every-two-years
  reminder to even years (#237)
- A birthday imported from an iPhone or iCloud no longer shows the contact as
  born in 1604. vCard has no way to write a date without a year, so Apple writes
  that year and marks it as not real; the app read the year and deleted the
  marker on save, passing the invented year on to every other client (#242)
- The contact sheet shows the birthday as a date instead of as an eight digit
  block. It printed the stored value, and the app itself stores every birthday
  in that form, so `19850504` is what any card it had touched showed (#239)
- The editor no longer presents an empty birthday field for a contact who has
  one. A birthday with no year could not be shown, kept or created there, and
  touching the blank field deleted it on save; there is now a "year unknown"
  box, the same one the important dates already had (#244)
- Opening a contact whose birthday is written as free text and saving no longer
  rewrites it. Any eight character value was cut into thirds, so `san juan` came
  back as `san -ju-an` from a save that never touched the field (#245)

## [0.18.22] - 2026-12-23

### Fixed
- Ticking a task off now actually finishes it. The app was sending the server a
  field it does not read, so every completion was accepted and thrown away: the
  task came back open, from the panel and from the home page alike (#233)
- Editing a debt that had already been paid no longer reopens it. Correcting the
  amount reset it to outstanding, erased the day it was paid and put the money
  back into what the contact owes, because the form rewrote the record without
  the part it does not show (#234)
- Editing a task, a pet or a gift no longer deletes the description or the note
  attached to it. These forms have no field for that text, and saving them used
  to wipe whatever had been written from another client (#234)

## [0.18.21] - 2026-12-23

### Fixed
- The journal no longer tells you this instance does not run it when the server
  simply did not answer that request. A 503, or a moment without network, while
  reading - clicking a year, for instance - printed that sentence over the
  composer and whatever had been typed into it. Only a module that really is
  absent says so now; the rest is reported as the failed request it is, with a
  retry, and nothing on screen is cleared (#230)
- The relationship panel and the Pets, Reminders and Home pages stay up for the
  same reason, instead of announcing that the features are off (#230)
- A journal whose very first read failed now shows that failure. It used to draw
  an empty page: no entries, no composer, no error (#230)

## [0.18.20] - 2026-12-23

### Fixed
- A save that does not go through no longer takes the screen with it. A 503
  from the server, or a moment without network, was read as "the module is not
  installed": the relationship panel and the Pets, Reminders and Home pages are
  rendered on that answer, so they vanished along with whatever had just been
  typed into them, and no message was left behind. Such a failure now shows an
  error and leaves everything else where it was (#227)

## [0.18.19] - 2026-12-23

### Fixed
- The groups page no longer reports fewer people than a group card lists. It
  dropped every member it could not match to a contact and then printed the
  length of what was left, so a card with four members read "1 person" with
  nothing on screen saying where the others went. Such a member now keeps its
  place and shows its bare uid, which is what the group's own page and the
  contact's groups section already did (#223)
- A group member addressed by email (`MEMBER:mailto:...`, one of RFC 6350's own
  examples) is now shown by name when a contact in the book has that address,
  instead of as a bare URI (#223)

## [0.18.18] - 2026-12-22

### Fixed
- Editing a contact no longer deletes its addresses that consist of a post
  office box or a flat number. The save kept an address only if it had a
  street, a city, a postal code, a country or a region, and this dialog shows
  no address fields at all, so changing a phone number erased addresses the
  user could not see and was never warned about (#218)
- An address with only a post office box, a unit or a region is now shown in
  the contact's details instead of appearing as an empty row (#218)
- Exporting to CSV no longer drops the post office box, the unit, and every
  address past the first home and the first work one. They travel in an
  extension column, as the categories and the extra phone numbers already did,
  and importing the file back restores them (#220)

## [0.18.17] - 2026-12-22

### Fixed
- A note, an interaction or a life event the server never took no longer loses
  what was written in it. The three forms of the relationship panel that hold
  free text cleared themselves on submit without waiting to hear whether the
  write got through, so a refused write left the message on screen and nothing
  to retry with (#215)

## [0.18.16] - 2026-12-22

### Fixed
- A journal entry the server never took is no longer thrown away. The form
  cleared itself on submit without waiting to hear whether the entry was
  written, and with the backend unreachable the app answered that it had been
  saved, so the title, the body, the mood and the mentions were wiped and the
  view said nothing about it. What was typed now stays exactly as it was, and
  the journal is no longer hidden because one entry could not be written
  (#212)
- A change made in the relationship panel or the journal that the server
  accepted is no longer reported as a failure when the refresh after it fails.
  It claimed the server had not answered and advised a retry, which wrote the
  same note, task or entry twice; with only the overview failing, the new row
  was visible in the list while the panel above it said the write had failed.
  It now says the change was saved and what is shown may be out of date
  (#210, #212)
- A change the server never took is no longer reported as saved. A write sent
  with the module unreachable, the connection dropped or the session expired
  answered as if it had worked (#210, #212)

## [0.18.15] - 2026-12-22

### Fixed
- Renaming an address book no longer reports a refusal as a rename that worked.
  A failed PROPPATCH comes back as 207 Multi-Status with the real status inside,
  which the app trusted as success: the rename field closed, the list reloaded
  and the old name came back with no message at all (#203)

## [0.18.14] - 2026-12-22

### Fixed
- Importing a file whose contacts are already on the server now says they were
  already in that address book, instead of reporting them as errors that claim
  the contacts changed elsewhere and advising a reload and retry that answers
  the same way (#200)

## [0.18.13] - 2026-12-22

### Fixed
- Setting a group on every contact without one now reports each outcome of the
  batch instead of hiding the plain failures behind a conflict, and says so
  when the batch is refused outright rather than stopping the spinner in
  silence (#197)

## [0.18.12] - 2026-12-22

### Fixed
- The address book manager no longer reports every book as empty when the
  contact list failed to load. Deleting a book in that state asked a question
  with no warning that data would be lost, and exporting one handed back an
  empty file (#194)

## [0.18.11] - 2026-12-22

### Fixed
- Merging duplicates now reloads the list when the merged card was written and a
  duplicate could not be deleted. Both merge paths used to report that nothing
  had happened in that case, so the list went on showing the card as it was
  before the merge while the server already held the merged one (#191)

## [0.18.10] - 2026-12-22

### Fixed
- Moving a contact to a book that already holds a card with the same identifier
  no longer reports it as "already in that address book". The contact is in both
  books in that case, with the original still where it was, and the app now says
  so and keeps it selected instead of treating it as finished. Retrying a move
  that had half-succeeded landed here every time, which made the duplicate
  permanent and reported it as nothing to do (#185)

### Changed
- The two counts of every plural message are now pinned to each other by a check
  over the sources, so a message cannot pick one form and show a different number
  (#182)

## [0.18.9] - 2026-12-22

### Fixed
- Deleting all contacts no longer stops at the first card the server refuses. It
  now deletes the rest, says how many were refused, and reloads the list, which
  until now kept showing contacts that were already gone from the server while
  an error sat next to them (#180)
- The run also used to carry on in the background after reporting that it had
  failed: the first refusal rejected the batch while the other workers kept
  deleting. Measured at five further contacts deleted after the error appeared
  (#180)

## [0.18.8] - 2026-12-22

### Fixed
- An import that failed outright no longer reports itself as completed with a
  green tick, directly under the error that stopped it. A fresh account with no
  address book is the usual way to meet this. When nothing was written the
  summary says so; when something was, it reads as before (#177)
- The number of imported contacts is taken from the server's own answer instead
  of being inferred by subtracting the errors from the progress counter, which
  could go negative when a run failed before its first request (#177)

## [0.18.7] - 2026-12-22

### Fixed
- The relationship pages - home, reminders and pets - now open on the address
  book set as default instead of on whichever one sorts first by its collection
  URL. That URL is an identifier nobody chooses and on many servers it is a
  UUID, so the pick was effectively arbitrary and the same wrong book came up on
  every visit. The default is already honoured when a contact is created and
  when contacts are imported; these pages honour it too (#174)

### Internal
- `useCRMBook`, which those four views share, had no tests at all: 12 of its 15
  functions were never executed by the suite. It now has a spec covering the
  book pick, the book list, the people of the book and the availability state
  (#174)

## [0.18.6] - 2026-12-22

### Fixed
- A contact edit is no longer left unprotected after a save whose reply carried
  no ETag. That validator is what makes the next save conditional, and without
  it no `If-Match` went out at all, so a change made meanwhile on a phone or in
  another tab was overwritten with no warning - the very message the app shows
  for that case could no longer appear. RFC 6352 §6.3.2.1 only has the server
  send an ETag when the stored card is byte-for-byte what was sent, so the app
  now asks for it when the reply does not provide one. A weak validator counts
  as none, since RFC 9110 §13.1.1 requires `If-Match` to be compared with the
  strong function and so can never match (#171)
- Setting a group on many contacts at once no longer leaves them reporting a
  conflict on the next edit. When the server returned no new ETag the old one
  was kept, and that one no longer identifies the card the server holds, so the
  following save failed with 412 and was shown as a conflict with the user's own
  previous action (#171)
- `deleteAllContacts` reports how many contacts it deleted. Called without a
  progress callback it answered 0 after deleting everything: the counter was
  incremented inside an optional call, and a call that short-circuits never
  evaluates its arguments (#171)

## [0.18.5] - 2026-12-22

### Fixed
- The type dropdown no longer goes blank when editing a phone, email or address
  whose type was written in lower case. `TEL;type=cell:` is what plenty of
  clients write, and the parser upper-cased property names but not parameter
  values, so the type did not match any of the options the dialog offers and the
  dialog reported no type at all for an entry that had one. Only the type is
  normalised: parameters the app does not model still go back out exactly as
  they came in (#167)

## [0.18.4] - 2026-12-22

### Fixed
- A phone, email or address no longer shows `PREF` as part of its type. Two
  functions reading the same parameter disagreed about trimming, so a space
  after the comma was enough to undo the rule that `PREF` is a preference and
  not a type: `TYPE=CELL, PREF` was labelled "CELL, PREF" and `TYPE=PREF, CELL`
  came out as " CELL", with a leading space that matches nothing comparing type
  strings. Saving never persisted it, because the builder normalises the type
  on the way out, so this was only ever the label on screen (#165)

## [0.18.3] - 2026-12-22

### Fixed
- The CRM panel no longer shows the previous contact's data, errors or
  emptiness. The detail view keeps the panel alive while navigating, so every
  read started for one contact could come back after another was on screen, and
  nothing checked which contact had asked. Five losses were measured: a late
  first page overwrote the contact in view with the previous one; a late "load
  more" page was appended to the wrong timeline and replaced its cursor, so the
  contact on screen could no longer page; a late failure was reported on the
  panel of a healthy contact; a late 404, which means "no module", wiped a
  panel that had answered fine and announced the feature does not exist on a
  server that has it; and the refresh closing an edit landed on whatever
  contact had been opened meanwhile. Every load now takes a number and a reply
  carrying an old one is dropped instead of written. Leaving a contact also
  releases the paging lock, which a page nobody wants any more would otherwise
  keep held (#160)

## [0.18.2] - 2026-12-22

### Fixed
- A birthday whose year is unknown was lost on CSV export. The app stores and
  shows one - `--MMDD` is what its own vCard builder writes and its parser
  reads back - but the exporter only accepted a full eight-digit date, so all
  three birthday columns went out empty and the date came back as nothing. A
  CSV export is a backup or a move to another address book, so this was a loss
  on the way out. Both ends take it now: an empty year beside a filled month
  and day, which is the shape the three columns already allowed. A year that
  is present but malformed still yields no date at all, because a wrong row is
  not the same as an unknown year (#155)
- Dates that cannot exist are no longer imported. The check was "day between 1
  and 31" with no regard for the month, so a CSV claiming the 31st of February
  produced `BDAY:20250231`. Leap years are handled, and a yearless 29th of
  February is kept: somebody born on one has that birthday every year, and a
  row naming no year cannot be told it was not a leap one (#155)
- Moving a contact while the connection drops no longer claims its history
  travelled with it. A dead network and a module that is not installed arrived
  as the same error, which is the right reading for a panel that has to decide
  whether to draw itself, and the wrong one for a dialog reporting whether the
  history followed the card: a request that never left says nothing about there
  being history to carry. Every panel keeps hiding itself on either, as before
  (#135)

### Changed
- Ten lines in the CSV importer that no test was holding down, two of them the
  guards that stop a crafted cell from adding a property to the card: the
  phone `TYPE` sanitiser and the CR/LF escaping. Both could be deleted with
  the suite staying green, and a CSV field is allowed to span lines when
  quoted, so the input really can carry a newline. Also the separator tie, the
  unclosed-quote error, the column-name trimming, the type filter on the
  categories column and the 75-octet fold. No behaviour change: they have a
  test each now (#156)

## [0.18.1] - 2026-12-22

### Fixed
- Merging duplicates dropped the properties the parser keeps so that a save
  cannot drop them. Everything OpenCloud's own clients write and this app does
  not model - Apple's `X-ABShowAs`, a label, whatever else is on the card -
  survived a save, survived a round trip, and was erased by a merge: only the
  first card's were carried over, and the cards holding the others are deleted
  from the server moments later. They are now kept from every merged card,
  deduplicated by exact line so a property both cards carry is not written
  twice (#151)
- A merge took the company from one card and the department from another. Two
  cards for the same person with different employers were written back as one
  ORG line naming the first employer and the second's department, with any
  further component dropped - a card that said something true of neither. ORG
  is one value with components and is now taken whole, from the first card
  carrying any part of it (#151)

### Changed
- Four lines in `useCardDAV` that no test was holding down: the two halves of
  the stale-load guard, the `loading` flag's own version of it, and the token
  eviction on a move's PUT. A mutation sweep removed each of them in turn and
  all 1,098 tests passed, which means a refactor could have taken any of them
  out in silence. They now have a test each (#149)

## [0.18.0] - 2026-12-21

### Fixed
- Every colour in the app. 346 of them were written against `--oc-color-*`
  variables, and the stylesheet OpenCloud 9.1.0 serves defines none of those -
  it defines 45 `--oc-role-*`. A `var()` that resolves to nothing makes the
  whole declaration invalid, so these were not slightly-off colours, they were
  absent: muted labels inherited the black of the text beside them, and
  `border: 1px solid var(...)` drew no border, which is why cards and rows had
  no edges (#143)
- Inputs and selects in the contact dialogs and the address book picker
  followed the desktop's light or dark preference rather than the theme chosen
  inside OpenCloud, so a dark desktop with a light OpenCloud gave dark fields
  on a light page. They read the theme now, and the hardcoded greys they were
  painted with are gone (#143)
- Success and warning - a finished import, a settled debt, a link that cannot
  be opened here - are on colours that change with the theme. The theme has no
  role for either, so they take `tertiary` and `secondary`: the meaning the
  colour carried is weaker, every one of the nine sits beside text saying the
  same thing, and before this they were drawn with a variable that did not
  exist (#145)

### Changed
- Nothing under `src/` can name a colour variable the theme does not publish,
  or reach for `prefers-color-scheme`. None of the 1,097 tests noticed every
  colour in the app changing, so this one reads the sources off disk and
  reports the file and line (#143)
- Test fixtures address a fixture account rather than the one this project was
  originally developed against (#142)

## [0.17.1] - 2026-12-21

### Changed
- The credit to the project this was forked from is out of the interface, and
  the README no longer points at that repository for a download whose filename
  it had wrong. The machinery that came with the fork and never ran here - a
  CI configuration for a forge this repository is not on, a deploy script for
  a server layout it does not use - is gone with it (#137, #139)

## [0.17.0] - 2026-12-21

### Added
- An interaction can name everybody who was there, so a lunch with three
  people is one interaction naming three rather than three interactions
  nothing afterwards ties together. Needs ocapps v0.1.30 or newer; on an older
  server the activity panel behaves exactly as it did (#132)
- The move dialog says that a contact's notes, reminders, interactions and the
  rest of its history travel with it, which the destination address book does
  not look like it would. Only on a server that keeps that history (#130)

### Fixed
- An interaction that shows up on a contact's page because they were at it,
  rather than because it was logged there, now says who else was there. The
  server answers by who was there, so without that line the same lunch read as
  a duplicate across three pages (#132)
- An initial is read as a character rather than as the first half of one: a
  name starting with an emoji drew a replacement box next to a letter.
  A separate accent is kept on its letter too - `élodie` written as `e` plus a
  combining acute initialled as `E` (#131)
- Two initials fit in a circle drawn for two. `ß` uppercases to `SS`, so
  `ßeta` initialled as `SSE` and `ßarbara Smith` would have been `SSS` (#131)
- A contact whose history could not follow it to the new address book says so,
  instead of reporting the failure to the browser console only. Moving the
  contact again brings the history across (#130)

## [0.16.0] - 2026-12-20

### Added
- A dashboard for the address book, after Monica's: the book's history by year
  (life events and journal entries), a "Needs your attention" list (reminders
  due this week, tasks due within two days, people not heard from in a while)
  and, on the side, what is coming up and who was opened last
- A reminders page with every pending reminder of the book, grouped as
  overdue, next 7 days, next 30 days and later, a form to create one for any
  contact, and "done" that moves a repeating reminder to its next date
- A pets page with every pet of the book, filters by species and in memoriam,
  and a form to add one to any contact. The module lists pets per contact, so
  the page reads them a few contacts at a time until a book-wide endpoint exists
- A groups page built from the vCard (categories and group cards); it works
  without the relationship module
- A settings page: switch the relationship features off for yourself on a
  server that has them, hide sections of the contact page, and choose after
  how many days the dashboard suggests getting back in touch. All of it is a
  preference of the browser; nothing on the server changes
- The contact page shows the address book down the side, so the next contact
  is one click away

### Changed
- The relationship panel has six tabs instead of nine. Overview, timeline,
  notes, interactions and tasks are one "Activity" tab with a single composer
  (interaction, note, task or reminder) and a filter; the overview's three
  facts sit above every tab. Pets have their own tab; gifts and debts share one
- The contact page uses the width: header across the top, the relationship in
  the main column and the card's fields beside it, or the fields alone when
  the relationship features are off
- The list toolbar keeps search, layout and "New contact"; export, import,
  address books, duplicates, bulk group and delete all moved to a "More" menu
- The navigation follows Monica's order and only shows the dashboard,
  reminders, pets and journal when the relationship module answers and the
  user has not switched it off

### Fixed
- `$gettext('Call')` was shared by the action button (the verb, "Llamar") and
  the activity-type selector (a noun, next to "Quedada", "Mensaje", "Correo",
  "Carta"). The type now uses its own string, "Phone call", matching the
  wording the Android client already settled on ("Llamada")

## [0.15.1] - 2026-12-20

### Fixed
- The banner that offers a reload after a deploy, added in 0.14.0, could never
  appear. `new URL('../manifest.json', import.meta.url)` is resolved by Vite at
  build time as an asset import, so the shipped bundle carried a frozen copy of
  `src/manifest.json` as a `data:` URI instead of asking the server. That file
  holds only the app id, so every check compared `undefined|undefined` against
  itself and always agreed. The reload-on-failure and the fallback view were
  never affected
- CI never built this app on a pull request - the only build ran on a tag, as
  part of publishing - so anything that only breaks under the bundler reached a
  release with nothing having looked at it. Every run now builds and checks the
  output, including for an inlined manifest, and the release job checks the
  build it is about to publish

## [0.15.0] - 2026-12-20

### Added
- Settings hands the phone app ([ocrm-mobile](https://github.com/gnacho/ocrm-mobile))
  a connection, as a QR to scan or as text to paste. That client needs a server,
  a login, a credential and the address books to read, and typing four values
  into a phone by hand is how one of them ends up wrong and the failure looks
  like a wrong password
- The phone gets a token of its own: its own label and a one year expiry, not
  the hourly ones this app mints for CardDAV and revokes when the tab closes.
  A background sync that dies at the hour is an app that silently does nothing,
  and revoking a phone must not log this app out
- Connected phones are listed and can be cut off from the same screen that
  handed them out, including the one whose code is still on screen. The
  creation endpoint answers with the token and not with its id, so without
  matching it back the one credential its owner can see would be the only one
  they could not revoke

### Security
- The code is an account-wide app password, and the screen says so before
  offering to create one. It is never persisted: it lives in memory for as long
  as the screen is open, and leaving the page forgets it while the token stays
  valid and stays listed
- Over plain `http://` no code is produced at all. The phone refuses such a
  code unless it is a debug build, so the only thing a silent one would achieve
  is sending the password in clear text first
- The pairing list is filtered by the phone's label. `GET /auth-app/tokens`
  returns every app token of the account, and offering to revoke the rest would
  be offering to break credentials this screen knows nothing about

## [0.14.0] - 2026-12-20

### Fixed
- A deploy no longer breaks a tab that was already open. Every chunk is renamed
  on a build, so a tab held the old entrypoint and asked for a file that was no
  longer there the moment the user navigated: `ContactsView-BiwV7XIj.mjs`
  answered 200 under 0.12.0 and 404 once 0.13.0 was in place. Nothing caught
  the failed import, so the view simply did not mount and the click looked
  ignored. A failed view now reloads the page once, which fetches the current
  entrypoint, and says so with a button if it still cannot load afterwards.

### Added
- A banner when a new version has been deployed, offering to reload. It is
  noticed before anything breaks, by asking the server what it is serving every
  ten minutes and whenever the tab comes back to the front. It never reloads on
  its own: reloading this app reloads the whole of OpenCloud, and a contact
  form that was half filled in would go with it.

## [0.13.0] - 2026-12-19

### Fixed
- Reminders arrive in the language of the app instead of always in English. The
  server words them on a timer, with no request behind it and therefore no
  `Accept-Language` to negotiate from, so the language now travels with the
  per-user settings this app already writes. It is derived from the language
  the app is running in rather than asked for a second time: the user chose
  once, and two answers to the same question end up disagreeing on the one the
  user never sees, because it only shows up on a notification days later
- Saving the ntfy topic no longer clears the stored language. That endpoint
  replaces the settings rather than patching them, so omitting the field was
  enough to undo the setting - this screen would have broken the feature it is
  the on switch for

### Added
- The settings screen says which language reminders will arrive in, read back
  from the server rather than assumed from the app. The two can disagree, since
  the language only travels on a save: somebody who switches the app to English
  and never reopens this screen keeps receiving Spanish reminders. That case is
  named, with the Save button as the fix, instead of claiming a language the
  next notification will not be in

## [0.12.0] - 2026-12-19

### Added
- Show one address book at a time. Somebody with a shared book of colleagues
  and a private one of family was being shown a single merged list with no way
  to tell which card lived where, and no way to work on one book alone
- Move contacts to another address book. CardDAV has no move: the card is
  written to the destination and only then deleted from the source, so an
  interrupted move leaves a copy rather than nothing, and what actually moved
  is reported per contact instead of claiming success for the batch

### Changed
- A long address book no longer stalls the browser. Measured in Chrome with
  this app's own markup, 10000 contacts cost 730 ms of layout before the first
  paint and 58 ms a frame to scroll, which is visible jank on every drag of the
  scrollbar. Above a thousand contacts the table and the card grid now render
  the screenful being looked at plus a little either side, and stand in for the
  rest with spacers of the right height, so the scrollbar still measures the
  whole book: 2 ms of layout and 16 ms a frame, one frame at 60 Hz, at any
  length. Below a thousand nothing changed - that costs a tenth of a second
  once, and a plain table lets a row be as tall as its contents need
- Sorting a long book is 33 times faster at 10000 contacts, by comparing with
  one collator and one precomputed key per card instead of building both for
  every comparison

### Fixed
- Phone links are built to the grammar RFC 3966 actually defines, so a number
  written with spaces, dashes or parentheses still dials
- A failure from the relationship panel is worded when it is shown rather than
  when it happens, so it is translated into the language being read
- Counted strings in the label editor ask gettext for the plural form

## [0.11.0] - 2026-12-19

### Added
- Reminder delivery can be switched on from the app, in a Settings page of its
  own. The server has been delivering due reminders over ntfy since ocapps
  v0.1.24 - the part a browser tab cannot do, because a reminder falls due on a
  day nobody has the app open - but it publishes to a topic stored per user,
  with no instance-wide fallback, and nothing here ever set one. The feature
  was deployed, working, and off for everybody
- The topic field says what it is: on ntfy, knowing a topic is all it takes to
  subscribe to it *and* to publish to it, so it is a password rather than a
  name. There is a Generate button, its output avoids vowels and the 0/o and
  1/l pairs because the string is copied into a phone by hand, and it does not
  save on its own - a topic nobody has subscribed to yet delivers nowhere
- A note, where delivery is turned on, that a notification carries only the
  text written for the reminder. The server stores a vCard UID and holds no
  credential to read the card, so there is no contact name to include

### Fixed
- Deleting a group asks first, and declining either dialog means the group and
  its contacts stay
- A CardDAV failure says what it means instead of showing the request that
  failed
- Counted strings ask gettext for the plural rather than printing "(s)"
- Destructive actions look destructive, without relying on a prop the design
  system does not have

## [0.10.0] - 2026-12-19

### Added
- Select several contacts at once, in the table and in the grid: a checkbox
  per row, a header checkbox for everyone currently visible, and shift+click
  for a range over the filtered list. The selection is cleared whenever the
  visible set changes - a search, a reload, a user switch - because a ticked
  checkbox the user can no longer see is how the wrong people get deleted
- Delete the selected contacts in one run. What the server actually deleted is
  what leaves the list: a run where some fail removes the ones that went,
  keeps the rest, and leaves exactly those still ticked to be retried
- Group cards (`KIND:group` with `MEMBER`) are read and shown as groups rather
  than as people
- Address books can be managed from the app, and a contact no longer has to go
  to whichever book happened to be discovered first
- Import a `.vcf` holding several cards, which is the normal case rather than
  the exception. Every card the importer could not use is reported with its
  position and a reason instead of being dropped
- Tests for the avatar picker, the last dialog component without any: what it
  puts in the card, which is a resized re-encode of the file and not the file
- Mount tests for every dialog. They had none, because the test harness did
  not stub `oc-modal`, the root element of all of them, so mounting a dialog
  rendered nothing and a test could pass while the screen was empty

### Fixed
- Opening a contact whose photo the app cannot display and pressing Save
  deleted the photo. The empty picture field was read as the user having
  removed it, but a photo kept as a URL, a second photo or base64 the parser
  could not read never reaches that field, so it was empty from the start. It
  is a removal only when there was a picture on screen to remove
- The import dialog could not show the errors it produced. The error list was
  rendered inside the preview, and a file that fails to parse leaves no
  preview, so the dialog went back to the drop zone saying nothing at all
- A file the parser read but found no contacts in was accepted in silence,
  which on screen is indistinguishable from the click not registering
- An address book is labelled by its display name. The name was asked for in
  the PROPFIND and then thrown away, so a book was labelled by the last
  segment of its path: a renamed book kept showing the name the user had
  replaced, and a default book showed `def-addressbook`
- XML entities are decoded from the most specific down to the ampersand. The
  ampersand went first, so a note whose literal text is `&lt;b&gt;` came back
  as `<b>`: not what the user typed, and markup smuggled into a field that had
  none. Collection paths are decoded too, since an undecoded one was sent
  back on the next request, where it does not resolve
- Contact rows and PRM tabs can be operated from the keyboard, and the delete
  flow asks in the app's own dialog rather than through `window.confirm`
- A table row is a row again. It had been given `role="button"`, which is not
  allowed on `tr` and made the row's accessible name the whole row read out
  before the user learned what the control did, with operable links inside a
  control whose children were meant to be presentational
- Three dialog props that do not exist in design system v8 and silently did
  nothing: the cancel label, the dialog size, and the textual cancel button
  that never appeared because it has to be asked for
- A new contact is filed under no group, and the bulk group input starts
  empty. The default used to be a hardcoded `Alle`, then a translated `All`,
  which is worse: `CATEGORIES` is vCard data, so the group a contact landed in
  depended on the interface language, and switching language started a second
  group alongside the first instead of renaming it

### Changed
- Dependencies updated, and the translation parity check now scans the call
  shapes it was missing, so a string cannot ship untranslated unnoticed

## [0.9.0] - 2026-12-19

### Added
- Life events: a tab listing what happened to a contact, with the type picked
  from the catalogue the backend serves, the year required and the month and
  day optional, and the people who were there. An event is one shared row, so
  the editor says who else a save changes and the confirmation names who a
  delete removes it from, using the participant list the server answers with
  rather than the copy on screen
- A journal of the address book, as a second entry in the app's navigation
  rather than a tab: an entry is about a day, and most entries mention nobody.
  It has a year index, a text search, five moods or none, and mentions that
  link to contacts and reach their timelines
- `useJournal`, a composable of its own, because `usePRM` is keyed by one
  contact and a journal entry has no contact to key it by
- The components are tested by mounting them, which nothing in the suite did
  before: every test covered the logic around them, so a template could only
  fail in production. 71 tests over the relationship panel and its six most
  interesting children, with `jsdom` and `@vue/test-utils`, declared per file
  so the pure tests keep running without a DOM
- `src/test-utils/mount.ts`, the one way in: it supplies the gettext instance
  behind every `$gettext` and the `oc-*` components of the design system, and
  mounts against the real translation file, so a test can assert the Spanish
  wording the user reads rather than only that a key exists

### Fixed
- An unknown parameter is no longer shown as the type of the value. Any key
  that was not `ENCODING`, `CHARSET`, `VALUE` or `LANGUAGE` counted as a bare
  type flag, so `EMAIL;LABEL=Casa:` was labelled "LABEL". Only known type
  tokens count now
- The parameters that stopped counting as types are kept per entry and written
  back, which is the other half of that fix: dropping them would have traded a
  wrong label for silent data loss, turning `TEL;X-SKYPE:` into a bare `TEL:`
  on the first save. `ENCODING`, `CHARSET` and `VALUE` are deliberately not
  kept, because they describe how the value arrived and the builder writes
  decoded values
- Saving a contact no longer deletes photos the app chose not to display. A
  photo held as a URL is still not fetched, so reading a card never tells a
  third party about it, but the line is kept instead of dropped, as are a
  second photo and an inline payload this build cannot decode. Removing the
  picture from the edit dialog removes those too, so a preserved photo cannot
  become the one shown next
- `PREF` survives a save. It is read as the flag it is rather than as a type,
  in all three spellings cards use (`TYPE=PREF`, a bare `PREF` and `PREF=1`),
  and written back beside the type. The preferred email or phone used to stop
  being preferred on the first save, which reorders every client that sorts
  by it
- `ORG` keeps every component, not only the company and the department. A team
  or unit level no longer disappears, and a level left blank in the middle is
  kept blank rather than closed, because closing it promotes everything below
  it by one
- A photo followed by a grouped property no longer swallows it. Base64 padding
  ends a line in `=`, which is also a quoted-printable soft break, and the
  guard that told the two apart only recognised property names in upper case
  without a group prefix: `item1.X-ABLABEL`, which is what iOS and DAVx5
  write, was absorbed into the photo and lost
- Nothing was broken by this, which is worth saying: the twenty deliberate
  breakages used to check the new tests were all caught, and three of them were
  caught only after the tests were made stricter. The weakest ones were a group
  order that happened to agree with alphabetical order in the test data, and
  two money fields where "multiply by a hundred" gives the right answer for
  euros and files a debt in yen a hundred times too large

### Changed
- Wrappers in component tests are attached to the document. jsdom only computes
  styles for elements that are in it, so `isVisible()` on a detached tree
  answers `true` for an element `v-show` has set to `display: none`: asserting
  something is hidden fails for the wrong reason, and asserting something is
  visible passes for a panel that shows nothing

## [0.8.0] - 2026-12-19

### Added
- A **Belongings** tab holding gifts, debts and pets as three sections. One tab
  rather than three: the panel already had seven, and ten wrap onto three rows
  in a side panel, pushing the content down on every contact including the ones
  with nothing recorded. The cost is accepted, reaching the pets means scrolling
  past the first two sections
- **Gifts**, where an idea and a present given are the same row at different
  stages, and something received is the third. The direction lives in the
  status because there is no such thing as an idea for a gift somebody else
  will give you
- **Debts in either direction, with a balance per currency and no grand total.**
  There are no exchange rates in this app, so a figure adding euros to pounds
  would look authoritative and be wrong. A balance keeps "they owe" and "I owe"
  apart as well as their difference, since a net of zero means either a settled
  account or two open debts that cancel out, and those are not the same
  conversation
- **Pets**, with the species taken from the catalogue the backend serves and the
  exact animal written in the free text breed, so an axolotl is "other" plus its
  name. Birth and death are civil dates with an optional year, because an
  adopted animal often has no known birth year and a date pushed through a
  timezone is how a birthday ends up a day early
- `money.ts`: amounts are whole units of the currency's smallest denomination
  from end to end, and the scale is asked of `Intl` rather than assumed to be a
  hundred, which is wrong for yen and for the three-decimal currencies. Typed
  text is parsed from its digits rather than through a float, since
  `parseFloat('12.50') * 100` is 1249.9999999999998 in JavaScript
- A test that fails when any string the app can show has no Spanish
  translation, and when a translation is left behind after its string was
  reworded. A missing entry is invisible otherwise: vue3-gettext falls back to
  the English source, which renders perfectly, in English, in a Spanish panel

## [0.7.0] - 2026-12-19

### Added
- A **Relationships** tab: who a contact's family, partner, friends and
  colleagues are, grouped with the closest circle first, with a note per
  relationship and a link to the related contact. Someone who is not in the
  address book can be recorded by name, because the app cannot create a vCard
  on their behalf and refusing the relationship would be worse than storing the
  name
- A **family tree** drawn from those relationships, following family and
  partner links only. The layout is deterministic, by distance from the contact
  in view: a force-directed graph settles somewhere different on every open,
  which makes it useless as a reference, since nobody can learn where a person
  is and no two screenshots match. The rows are labelled "steps away" rather
  than generations, because a step can go up, down or sideways and calling them
  generations would be a lie the picture tells. A family larger than the tree
  can show says so instead of being drawn as if it were complete
- Spanish translations for the whole relationship catalogue, with a test that
  fails when a label has no Spanish entry

### Fixed
- Moving to another contact no longer leaves the previous contact's family tree
  on screen. Reloading the same contact deliberately keeps it, so the retry
  button does not blank a tree the user is looking at with nothing to fetch it
  again until the tab is closed and reopened

### Changed
- The relationship type catalogue is fetched from the backend rather than being
  duplicated here. Two copies of what a type inverts to is how a contact ends up
  displayed as its own grandparent. A type this build has no wording for is
  shown as its raw name, so a newer backend degrades into something that can
  still be read and deleted instead of an empty row
- Editing a relationship sends the contact it is being edited from. Without it
  the backend takes the type as the stored direction and silently flips a
  relationship corrected from its inverted side

### Requires
- ocapps with the `prm` module at migration 002 (gnacho/ocapps#110). Without it
  the tab stays hidden and the app remains a plain address book

## [0.6.0] - 2026-12-19

### Fixed
- The README no longer claims app tokens are cached in `localStorage`. They are
  held in memory only, expire after an hour, are dropped on `401`/`403` and are
  revoked when the tab closes; tokens left in `localStorage` by older versions
  are revoked and removed on first use. The code was already correct, the
  documentation described an earlier design and did so as a security claim
- The relationship panel is actually rendered. It was used as `<prm-panel>`
  while the import was called `PRMPanel`, and Vue resolves a kebab-case tag by
  camelising it, so it looked for `PrmPanel`, found nothing and rendered
  nothing. The unused import was then stripped by the bundler, so no part of
  the panel reached the build at all. A new test walks every single-file
  component and fails when a tag does not match the name it was imported
  under, or when a component is imported and never used

### Changed
- `pnpm lint` and `pnpm format` actually run. Neither eslint nor prettier was
  installed and there was no configuration for either, so both scripts failed
  on a clean checkout; they now use the same house setup as the other OpenCloud
  extensions, ignoring generated code. `lint` reports and `lint:fix` edits,
  rather than a lint script that silently rewrote files. The findings it had
  never been able to report are fixed: two pieces of dead code, an unused setup
  parameter, an `async` function with nothing to await, and a `let` that is
  never reassigned. `src` is formatted for the first time
- Tagging a release no longer publishes a mismatched version. The workflow
  refuses a tag whose version does not match `package.json`, which is where the
  version in the apps menu comes from; `src/manifest.json` is reduced to the
  only field the build does not overwrite, because it still declared `0.5.0`
  while the published app was `0.5.1`
- Tagging a release no longer publishes without checks. The workflow gained a
  job that runs lint, formatting, types and tests, and the publishing job
  depends on it; until now a tag was built and uploaded unconditionally, which
  is how an empty bundle could have been released

### Added
- Relationship panel in the contact detail view: notes, important dates with
  their reminders, logged interactions, tasks and a merged timeline, in the
  spirit of a personal CRM. The state lives in the optional `prm` module of
  ocapps, keyed by the address book and the vCard UID, so no vCard is rewritten
  and contacts keep syncing with every other CardDAV client. The module ships
  disabled and answers `404` until an administrator enables it; while it is
  absent the panel renders nothing and the app stays a plain address book.
  Birthdays already on a card are offered as a date to track instead of being
  retyped. Spanish translations included

## [0.5.1] - 2026-12-06

### Fixed
- Creating a contact over plain http, conditional deletes, and CardDAV URL
  safety: a server-supplied href is now resolved and checked to be same-origin
  and under `/carddav/` before an `Authorization` header follows it, and
  deletes send `If-Match` so a concurrent edit is detected instead of silently
  overwritten

### Documentation
- How to install and update the app with `ocapps-ext`

## [0.5.0] - 2026-11-08

### Added
- Card layout for the contact list, with the choice between list and cards
  persisted
- Spanish translations
- The vCard round-trip is pinned by tests over a real-world corpus, and
  properties the parser does not recognise are preserved rather than dropped

### Fixed
- Grouped vCard properties are read instead of being discarded, repeated
  parameters accumulate, `PREF` is treated as a preference, the `tel:` scheme
  is stripped from phone URIs, and PO box and unit survive in `ADR`
- Contacts are deduplicated by href, UIDs are http-safe, and extension columns
  are handled; CSV sanitising is symmetric, and formula triggers after `;` are
  neutralised for semicolon-delimited spreadsheets
- A merge no longer loses notes, and every field is shown before it
- Updates send `If-Match`, so concurrent edits are detected
- The edit dialog closes when the route switches to another contact, and the
  detail view loads the contacts when the store is empty
- Uniform row heights and spacing for dynamic field rows

### Security
- Deploys no longer log in as root. The dev-deploy workflow and `deploy.sh`
  now use a `deploy-contacts` user whose keys are bound to a forced command
  (`deploy/server/contacts-deploy`): uploads are confined to the app
  directory by `rrsync -wo`, and `restart` runs one fixed script as
  `dockeruser` through a single sudoers rule. A leaked deploy key can no
  longer open a shell on the server. Setup steps in `deploy/server/SETUP.md`
- All workflows remove the Forgejo token from `.git/config` right after
  cloning, so dependency code running during install and build cannot read it

### Changed
- The extension zip is published as a release asset

## [0.4.4] - 2026-10-03

### Fixed
- Sidebar navigation no longer logs an `Error` to the console on every route
  change: `activeFor` referenced un-namespaced route names that the runtime
  could not resolve. "All contacts" is now also highlighted on contact
  detail pages

### Changed
- Build tooling aligned with OpenCloud Web 8 / web-extensions: vite 8,
  vitest 5, TypeScript 6, vue-tsc 3, vue3-gettext 4.0.1
- `pnpm audit` is clean (all previous findings were build/test-time only)

## [0.4.3] - 2026-10-03

### Security
- CSV export: values starting with `=`, `+`, `-`, `@`, tab or CR are prefixed
  with `'` so spreadsheet apps don't evaluate them as formulas (CSV injection);
  plain numbers like phone numbers stay unchanged, and the importer strips the
  prefix again on re-import
- vCard builder: UID is escaped, TYPE parameters are restricted to safe
  characters and BDAY is validated, preventing property injection through
  crafted vCards
- CSV import: birth year must be a 4-digit number
- `mailto:` and `tel:` links are percent-encoded, so a crafted address can no
  longer prefill cc/bcc/subject/body
- CI: tag name, ref and SSH key are passed via `env:` instead of being
  interpolated into shell scripts; deploy workflow pins the server's SSH host
  key instead of trusting `ssh-keyscan`

### Fixed
- Birthdays without a year (`--MMDD`) are no longer corrupted when saving

### Changed
- CI runs on Node 24 with pnpm pinned to 10.28.1

## [0.4.2] - 2026-10-03

### Security
- CardDAV app token is no longer persisted in `localStorage`; it is kept in
  memory only, so it no longer survives logout or browser restarts
- App token lifetime reduced from 24h to 1h (renewed automatically)
- App token is revoked server-side when the page is left (reload, tab close,
  logout redirect) and on logout or user switch
- Tokens stored by previous versions are removed from `localStorage` and the
  current user's token is revoked on first use

### Changed
- Updated OpenCloud SDK packages to v8.0.0
- Business card appearance improved in dark mode

## [0.4.1] - 2026-04-29

### Added
- Duplicate detection: find contacts with identical names and review them grouped
- Merge selected contacts within a group: multi-value fields (emails, phones,
  categories) are unioned and deduplicated; scalar fields take the first
  non-empty value from the selected contacts; the base contact's UID and href
  are preserved
- Preview step before confirming a single-group merge
- "Merge all" button to merge all duplicate groups at once, with a confirmation
  dialog before executing
- Hover tooltips on icon-only toolbar buttons (duplicates, delete all, reload)

## [0.4.0] - 2026-04-18

### Changed
- **Breaking:** App-ID renamed from `contacts-test` to `opencloud-contacts`.
  Existing installations must rename their apps directory:
  `config/opencloud/apps/contacts-test/` → `config/opencloud/apps/opencloud-contacts/`

## [0.3.2] - 2026-04-17

### Fixed
- PHOTO parsing: `unfold()` no longer strips base64 padding `=` at line-end as
  a QP soft-break, which was merging `END:VCARD` into the base64 value and
  corrupting photos after a page reload
- PHOTO parsing: first valid PHOTO property wins; subsequent PHOTO lines are
  ignored so a stale or broken second PHOTO cannot overwrite a good one
- PHOTO serialization: write `PHOTO;ENCODING=b;TYPE=…` (vCard 3.0 inline
  base64) instead of a vCard 4.0 data URI - Radicale/vobject was splitting on
  the comma in `data:image/jpeg;base64,…` and dropping the payload

## [0.3.1] - 2026-04-14

### Added
- Forgejo CI workflow (build + test on every push/PR)
- Forgejo Release workflow (build, zip, publish on tag)

## [0.3.0] - 2026-04-13

### Added
- Business card detail view: colored header with avatar, name, title and organization
- Structured contact rows with icon, label and value
- Compact horizontal action toolbar (Email, Call, vCard, Edit, Delete)
- `src/manifest.json` with `id`, `name`, `description`, `version` for proper OpenCloud app registration
- Dark mode card elevation (color-mix, border, inset highlight, shadow)
- Outline-style group chips - visible in both light and dark mode

### Fixed
- Redundant name card removed from detail view
- `deploy.sh`: use `docker compose restart` instead of `up -d` so OpenCloud always re-reads manifest
- `deploy.sh`: restart Traefik after OpenCloud to prevent routing outages

## [0.2.0] - 2026-04-05

### Added
- Version footer in ContactsView and ContactDetailView
- Group support: display groups in list and detail view, set default group on import
- Bulk "set group Alle" button for contacts without group
- Groups shown as separate column in contacts table
- Group selection via datalist dropdown across all group inputs
- Groups included in contact search
- Thunderbird-compatible CSV export
- vCard download button in contact detail
- Profile photo support (AvatarUpload component)
- Size hint in AvatarUpload

### Fixed
- Token handling: in-flight dedup, 401 retry, 24h TTL, per-user localStorage key
- App token persisted per user with 2-year expiry; purge expired tokens on login
- User-switch isolation: clear store on logout, reload on re-login
- Various CSV importer fixes: department, custom fields, semicolon separator, data-loss prevention
- vCard parser: unescape, bare TYPE flags, namespace-safe PROPFIND
- RFC 6350 compliant line folding; BOM handling; strict CSV; single-pass escape
- PHOTO handling: correct MIME type, no base64 folding, vCard 3.0 ENCODING=b
- CardDAV import performance: sliding window concurrency, sequential writes
- Security hardening: CardDAV URL validation, photo URL handling, credential leak fixes

## [0.1.1] - 2026-04-04

### Fixed
- Various stability and routing fixes
- Named route navigation, keyboard handler and GIF support in AvatarUpload
- Contact detail: email/call link styling aligned with oc-button

## [0.1.0] - 2026-04-04

### Added
- Initial release: OpenCloud Contacts web extension
- CardDAV contact list, detail view, create/edit/delete
- CSV import with review step
- Contact search and navigation
