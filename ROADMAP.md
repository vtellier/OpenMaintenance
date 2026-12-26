# Roadmap

> This file tracks development progress. Check items off after completing them.
> Specifications are in `doc/` — this file must remain consistent with it.

## Milestone 1 — Data Model Completion

- [x] Add `tracks_hours`, `hours`, `hours_updated_at` to OpenAPI `Equipment` schema
- [x] Add `tracks_hours`, `hours`, `hours_updated_at` to Equipment DB table and Go model
- [x] Update backend handlers for new Equipment fields
- [x] Add `hours_at` to OpenAPI `Intervention` schema
- [x] Add `hours_at` to Intervention DB table and Go model
- [x] Update backend handlers for new Intervention fields
- [x] Regenerate TypeScript API client (`pnpm run generate:api`)

## Milestone 2 — Business Logic

- [x] Compute derived due-status (overdue / due soon / OK) on Task responses
- [x] Cascade delete: equipment → tasks → interventions
- [x] Auto-update equipment hours when an intervention records higher `hours_at`
- [x] Validate intervention `date` is not in the future
- [x] Validate hour-meter constraints (hours_interval only if tracks_hours)
- [x] **No negative hour reading** (issue #102): `hours_at` and every explicit reading (creation, turning tracking on, "Update hours") must be 0 or more; a negative one is a 400 with a reason
- [x] **Hours baseline skips interventions without a reading** (issue #81): counted from the most recent `hours_at` on the task; a task done but never with a reading has no hours rule until one is logged, instead of counting from 0 and turning overdue at once
- [x] **Reading never lowered silently** (issue #70): deleting or editing down an intervention keeps the equipment's reading; when the reading may have come from it, the user keeps it or corrects it ("Correct reading", prefilled with the highest reading left), the only path that can lower it
- [x] **Month-end next due date** (issue #80): adding months clamps to the target month's last day (Jan 31 + 1 month = Feb 28/29) instead of rolling over to early March

## Milestone 3 — Frontend Foundation

- [x] URL routing (all 6 routes: `/`, `/equipments`, `/equipments/:id`, `/equipments/:id/history`, `/equipments/:id/info`, `/history`, `/settings`)
- [x] Navigation shell (top navbar on desktop, bottom tab bar on mobile)
- [x] Light/dark/auto theme support
- [x] Responsive layout

## Milestone 4 — Equipment Screens

- [x] Equipment list (grid of cards with name, description, hour-meter, last intervention, next due)
- [x] Equipment detail screen with 3 tabs: Tasks, History, Info
- [x] Add equipment flow
- [x] Edit equipment flow
- [x] Delete equipment (with confirmation)
- [x] Hour-meter update flow (reachable from dashboard, equipment detail, and equipment list)
- [x] Confirm before enabling `tracks_hours` on existing equipment that has tasks using `hours_interval`

## Milestone 5 — Task Management

- [x] Task list with urgency indicators (overdue = red, due soon = amber) + relative-time display
- [x] Add task flow (modal with name, description, intervals)
- [x] Edit task flow (modal with prefilled form)
- [x] Delete task (modal with cascade-delete warning)
- [x] "Mark done" quick-log from task row (opens intervention quick-log modal pre-filled with task)
- [x] **Expiry tasks** (issue #99): a task kind, fixed at creation, for parts due on a printed expiry date; each intervention records the new part's expiry date, and the task form asks for the current one until the first is logged

## Milestone 6 — Bug Fixes

### Critical
- [x] **Date format mismatch**: change Intervention `date` field in OpenAPI spec from `format: date` to `format: date-time`, regenerate TS client — fixes HTTP 400 on all intervention saves
- [x] **`hours_updated_at` never set**: backend `CreateEquipment` and `UpdateEquipment` must set `hours_updated_at = now` when `tracks_hours` is true and hours increase
- [x] **Date formatting shows NaN everywhere**: frontend `safeDate()` in `format.ts` uses `Number(date)` which returns `NaN` for date strings — replace with `new Date(date)`

### Minor
- [x] Page title shows generic "Equipment #N" instead of the actual equipment name
- [x] Interval display shows "Every 100h or Every 6mo" — remove the redundant second "Every"

## Milestone 7 — Dashboard

_Depends on Milestone 6 (quick-log must work, `hours_updated_at` must be set, dates must display correctly)._

- [x] Hour-meter freshness banner (collapsible, stale entries emphasized, "Update hours" CTA per equipment)
- [x] **"Same hours" dismissal** (issue #16): per-row shortcut + dedicated `PUT /equipments/{id}/hours` endpoint that refreshes `hours_updated_at` even when the value is unchanged
- [x] Tasks grouped by equipment, sorted by urgency (overdue/due-soon only; OK tasks hidden)
- [x] "Mark done" quick-log from each task row
- [x] Empty state: "You're all caught up. Nothing due right now." + CTA if no equipments exist

## Milestone 8 — Interventions & Global History

- [x] Full intervention form (equipment picker, task picker, date, hours, location, comments)
- [x] Global history screen (reverse-chronological list, filter by equipment and date range)
- [x] "+" log intervention CTA from global History and per-equipment History tab
- [x] Edit intervention from history (global + per-equipment)
- [x] Delete intervention from history with confirmation (global + per-equipment)
- [x] **One intervention form module** (issue #73): prefill, validation, request and error reason live in `src/lib/interventionForm.ts`; editing from the global History no longer loses the equipment (empty Task list, no Hours field, exceptional entry unsavable), and the reading is sent whenever the equipment tracks hours
- [x] **Quick log uses the intervention form module** (issue #74): the Dashboard and Equipment detail "Mark done" logs share one modal that prefills and saves through `interventionForm.ts`; a refused Dashboard quick log now shows the backend's reason, and an empty reading sends none
- [x] **Location in the quick log** (issue #97): the "Mark done" quick log asks for an optional Location between Hours and Done by, sent trimmed when not blank
- [x] **Done opens the full form, prefilled** (issue #107): Done on the Dashboard and Equipment detail opens the intervention form with the equipment and task selected, today's date and the current reading (empty when none); the quick-log popup is gone

## Milestone 9 — Settings

- [x] Theme toggle (Auto / Light / Dark)
- [x] About section (version, repo link, license)

## Milestone 10 — Reactivity Bug Fixes

- [x] **Task list not refreshed after add**: task list stays empty after saving a new task — requires page reload to appear
- [x] **Task card not updated after mark done**: "Last: never" stays stale after logging an intervention — requires page reload to reflect the new date
- [x] **Dashboard kept a task marked done** (issue #109): the task stayed listed as overdue while another equipment still had a due task

## Milestone 11 — Regionalisation

_Depends on Milestones 1–10 (all UI text must exist before it can be translated)._

- [ ] Locale detection: read `navigator.language` on first launch, map to supported language, seed format defaults
- [ ] Persist all five locale settings in localStorage (`openmaintenance:locale:*`)
- [ ] i18n infrastructure: translation file structure and loading mechanism
- [ ] English translations (baseline)
- [ ] French translations
- [ ] Spanish translations
- [ ] German translations
- [ ] Make `formatDate()` locale-aware (DD/MM/YYYY · MM/DD/YYYY · YYYY-MM-DD)
- [ ] Make `relativeTime()` and `dueRelative()` locale-aware (translated strings)
- [ ] Make `formatHours()` use the user-chosen number format (1,234.5 · 1.234,5 · 1 234,5)
- [ ] Settings UI: Language picker (English / French / Spanish / German)
- [ ] Settings UI: Date format picker (3 options)
- [ ] Settings UI: Time format picker (24-hour · 12-hour)
- [ ] Settings UI: First day of week picker (Monday · Sunday)
- [ ] Settings UI: Number format picker (3 options)
- [ ] Update `document.documentElement.lang` when language changes

## Milestone 12 — Deployment Configuration

- [x] `config.yaml` auto-created next to binary with defaults on first run
- [x] Configurable server port (default: `3001`)
- [x] Configurable database path (default: `./maintenance.db`, relative to binary)

## Milestone 13 — Database Versioning

- [x] `meta` key/value table storing `schema_version` and `app_version`
- [x] Migration runner: bootstrap pre-meta DBs as v1, refuse future DBs, apply numbered migrations forward-only
- [x] Spec: `doc/db-migration.md`

## Milestone 14 — Equipment Documents (issue #3)

- [x] `equipment_files` table (migration v5) + `files/` directory on disk next to the DB
- [x] API: list / upload / download / delete documents under `/equipments/{id}/files`
- [x] Documents tab on the equipment detail screen (upload, list, download, delete)
- [x] Files removed from disk on document delete and on equipment delete (cascade)
- [x] Spec: `doc/file-storage.md`
- [x] Documents up to 50 MB, enough for real manuals; a refused upload shows the server's reason, e.g. "file exceeds the 50 MB limit" (issue #119)

## Milestone 15 — Intervention Photos (issue #25)

- [x] `intervention_files` table (migration v6); `CurrentSchemaVersion` → 6
- [x] API: list / upload / serve / delete photos under `/interventions/{id}/files` (images only, 10 MB, served inline)
- [x] `photo_count` added to the intervention response for the history badge
- [x] Photo grid (add / delete / full-screen view) in the full intervention form; photo-count badge in history lists
- [x] Files removed from disk on photo delete and on intervention / task / equipment delete (cascade)
- [x] Spec: `doc/file-storage.md`
- [x] **Missing intervention stops at 404** (issue #92): uploading a photo to an intervention that does not exist no longer writes the file and a DB row; every photo endpoint answers the 404 alone

## Milestone 16 — Equipment Icon (issue #2)

- [x] `equipments.icon` column (migration v7); `CurrentSchemaVersion` → 7
- [x] Mandatory `icon` emoji field on `Equipment` / `EquipmentInput`, defaults to 🔧
- [x] Icon avatar shown on the list cards and the dashboard
- [x] Icon chosen from an emoji picker (searchable, offline-bundled data) in the create/edit forms
- [x] Spec: `doc/data-model.md`, `doc/gui/equipments.md`

## Milestone 17 — Mobile UX Fixes (issues #34, #36, #37)

- [x] **Freshness reminder dismiss** (issue #34): "Same hours" row hides immediately on the dashboard without a page reload
- [x] **Task layout mobile** (issue #36): task cards no longer overflow on small screens
- [x] **Equipment tab bar mobile** (issue #37): tab bar scrolls horizontally on mobile instead of wrapping

## Milestone 18 — Equipment Status Aggregation (issue #38)

- [x] Aggregated status badge per equipment on the Equipments page (OK / Warning / Overdue) derived from task due dates

## Milestone 19 — CI & Release Engineering (issues #31, #43, #61, #86)

- [x] Add `pnpm run typecheck` step to the `build-frontend` CI job so TypeScript errors are caught on every PR
- [x] Fix pre-existing TypeScript errors surfaced by the new typecheck gate (`DashboardPage`, `EquipmentsPage`, `format.ts`)
- [x] Versioned release binary filenames: build targets produce `openmaintenance-vX.Y.Z` alongside the unversioned alias; release job renames before uploading to GitHub Releases
- [x] Delete dead `WelcomeCard.ts` component (imported a module that never existed)
- [x] CI quality gates (issue #61, absorbs #32): `gofmt` and `go vet` in `test-backend`, `make test-backend` widened to `go test ./...`
- [x] New `test-frontend` CI job running the Playwright suite; Playwright `webServer` starts the backend and Vite dev server (or reuses them if already running); `build-backend` now depends on it
- [x] Fix two Playwright specs whose data leaked between tests (`freshness-reminder-dismiss-immediate`, `mark-done-modal-stays-open`)
- [x] Fix two Playwright specs that failed in 30-day months and February (issue #116): the task marked Done on the Dashboard is yearly, so it is OK right after Done in any month
- [x] **Windows binary built with cgo** (issue #86): cross-compiled with MinGW-w64 so the SQLite driver works (the v0.6.0 `.exe` could not open its database); `make check-cgo` fails CI on any backend binary built without cgo
- [x] **Seed refuses a database that holds data** (issue #140): `make seed` checks for any equipment or group first, and on a database that already holds one it creates nothing and exits with the counts and how to wipe it

## Milestone 20 — Backup Visibility in Settings (issue #55)

- [x] New `GET /api/backups` endpoint returning backup config (enabled, path, keep) and file list
- [x] Backup section in Settings page: status, directory, retention, and list of existing `.bak` files
- [x] Spec: `doc/gui/settings.md`

## Milestone 21 — Equipment Groups (issue #112)

- [x] Spec: `doc/data-model.md` (Group, `group_id`), `doc/gui/equipments.md`, `doc/gui/history.md`; ADR 0002; `CONTEXT.md` glossary entry
- [x] `groups` table (schema v9), `GET/POST /groups`, `PUT/DELETE /groups/{id}`, `group_id` on equipments
- [x] Equipments list: collapsible group sections (alphabetical with ungrouped cards, worst status in the header, collapse remembered per browser), Rename / Change icon / Delete
- [x] Group picker with "+ New group" in the equipment create and edit forms
- [x] History equipment filter offers the groups
- Manual order of groups and equipments: out of scope for now

## Milestone 22 — Decommissioned Equipment (issue #113)

- [x] Spec: `doc/data-model.md` (`decommissioned_at`, "Decommissioning", never due), `doc/gui/equipments.md`, `dashboard.md`, `history.md`, `interventions.md`, `tasks.md`; ADR 0003; `CONTEXT.md` glossary entry
- [x] `decommissioned_at` on equipments (schema v10), with its date rules; the tasks of a decommissioned equipment have no due fields
- [x] Edit form "Decommissioned on", detail header badge, date on the Info tab
- [x] Equipments list hides decommissioned equipments; "Show decommissioned" shows them dimmed, in their group
- [x] Left out of the Dashboard and its hour-meter freshness banner; still in History and the intervention forms, marked

## Milestone 23 — Attached Files Stay With Their Database (issues #121, #122, #123, #139)

- [x] **Refuse to start when no attached file is found** (issue #121): a database moved without its `files/` folder stops startup before any backup is written; some missing files only log a warning; the `files/` location is derived in one place
- [x] **A missing attached file says so** (issue #122): the `File` object reports `missing`; a missing document shows "File missing on server" with no Download link, a missing photo shows a placeholder instead of a broken image, and both can still be deleted
- [x] **Deleting a photo logs no error** (issue #139): deleting a photo tile no longer logs the old UI library's "expressionPool[effect] is not a function"; the row-reuse delete specs fail on any uncaught page error
- [x] **An incomplete backup never rotates a complete one away** (issue #123): when the database references attached files that are not on disk, the startup backup logs how many and skips rotation for that run, reusing `db.CheckFiles`

## Milestone 24 — Attachments in One Module (issues #127, #128, #129, #130, #131, #137, #138)

- [x] **One attachments module** (issue #127): storing, listing, serving, deleting and moving documents and photos, the referenced-files check, and the cascade when an equipment, a task or an intervention is deleted all live in `internal/attachments`; no behaviour change (ADR 0004)
- [x] **Deleting an owner is all or nothing** (issue #128): deleting an equipment, a task or an intervention runs in one transaction, its attachment rows included; on any failure the API answers 500 and nothing is deleted; directories go only after the commit
- [x] **A refused photo upload says why** (issue #129): a photo over 10 MB or a file that is not an image shows the server's reason; "Failed to upload photo" only when the response gives none
- [x] **No "Same hours" for an equipment with no reading** (issue #130): an hour-tracked equipment with no reading yet keeps its Dashboard banner row with only **Update**; "Same hours" never records a reading the user did not enter
- [x] **An intervention and the reading it raises are saved together** (issue #131): logging, editing or moving an intervention stores it and raises the equipment's hour-meter reading in one transaction; on failure the API answers 500 and nothing is saved
- [x] **An upload is on disk before its row is stored** (issue #138): an uploaded file is flushed and its close checked; a failed flush or close, or no random name to give it, fails the upload with no file and no row left behind
- [x] **The 10 MB photo cap has a backend test** (issue #137): a photo over 10 MB answers 413 with the limit and leaves nothing behind; a photo of exactly 10 MB is accepted

## Milestone 25 — The Web UI Moves to Plain React (epic #146, ADR 0005)

- [x] **0.1 The Playwright suite is stable over repeated runs** (issue #147): five full runs in a row pass locally and in CI; no `waitForTimeout` left in `frontend/tests/`
- [x] **0.2 Any page error or console error fails a Playwright test** (issue #148): every spec imports `test` and `expect` from `frontend/tests/fixtures.ts`, which fails a test on an uncaught page error or a console error it did not declare; the error specs declare the failed request they provoke
- [x] **0.3 Specs find elements by role, label or text, not by markup** (issue #149): no tag-name or descendant locator left in `frontend/tests/`; the intervention form's and hour fields' controls carry the name of their visible label; the selector rule is in the non-regression-test skill
- [x] **0.4 The suite covers the screens it missed** (issue #150): every flow of `doc/gui/` is mapped to a spec in `frontend/tests/non-regression/README.md`, or listed as uncovered with the reason; new specs cover deleting an equipment, Update hours, Correct reading (with `?hours=`), the rest of the uncovered flows, and a `mobile` Playwright project (Pixel 7) runs the navigation, smoke and `mobile-*` specs with the tab bar; seven app bugs or doc gaps found on the way are `test.fixme` specs (issues #168 to #172, #174, #175)
- [x] **0.5 The suite runs against the production build** (issue #151): `pnpm test:prod` builds with `make build` and runs both Playwright projects against the binary, started from a temporary directory with its own `config.yaml` (port 3201, its own database); `OM_TEST_BASE_URL` moves the whole suite (pages, global setup, every API call) to any running server, which 1.1 uses for the reference app; the `test-frontend-prod` CI job runs it on every pull request
- [x] **0.6 API objects become display rows in one tested module** (issue #152): `frontend/src/lib/rows.ts` turns equipments, tasks, interventions, groups, files and backups into rows (calendar dates as days, timestamps as ISO strings), with Vitest tests under every configured timezone; no page or component calls `fromApiDate`, `fromApiDateTime` or `toISOString` any more, and no conversion is typed `any`
- [x] **0.7 The screen rules move out of the pages into src/lib** (issue #153): the Dashboard's blocks and hour-meter split, the equipment card's lines, the Equipments list's remembered state (behind a storage interface), which interventions belong to an equipment or a task, and History's list, date range and `g:<id>` filter value are plain functions in `frontend/src/lib/` (`dashboard.ts`, `equipmentCard.ts`, `equipmentsListPrefs.ts`, `interventions.ts`, `history.ts`, `hourMeterFreshness.ts`), each with Vitest tests; the pages call them
- [x] **0.8 The form rules and save flows move out of the pages into src/lib** (issue #154): what the task form, Add equipment, the equipment edit form, Update hours and Correct reading require, how they are prefilled (`?hours=` included) and the request each saves are plain functions in `frontend/src/lib/` (`taskForm.ts`, `equipmentForm.ts`, `hoursForm.ts`), each with Vitest tests; the hour-meter confirmation is `saveEdit`, tested with a fake client; no page or component calls `toApiDate` any more
- [x] **A long backup directory wraps on a phone** (issue #176): the Settings lines (backup directory, version, update) wrap anywhere, so the page is never wider than the phone and the tab bar keeps taking taps
- [x] **1.2 The old UI library is removed and React is set up** (issue #156): on `feat/issue-146-react`, the old library's packages, pages, components and skill are gone; React 19 renders under `StrictMode` from `entry-client.tsx`, `page.tsx` routes only the pages already ported (none yet, so every path shows Not Found), `pnpm lint` runs the react-hooks rules in CI, and `.agents/skills/react/SKILL.md` replaces the old library's skill
- [x] **1.3 The app shell, NavBar and Settings are ported** (issue #157): `App` with the desktop navbar and the mobile tab bar, Not Found as the shell's content, and Settings with the theme, Backup and the update check render as on `pre-react`, with their rules in `src/lib/`; the React skill settles the conventions every later port copies (ticked once the maintainer approves them)
- [x] **1.4 The small equipment pages are ported** (issue #158): Delete equipment, Update hours, Correct reading and Edit equipment, with `EquipmentAvatar`, `IconPicker` (the `emoji-picker-element` custom element) and `GroupPicker`, render and behave as on `pre-react`, known bugs included (#175); their remaining inline rules moved to `src/lib/` (`groupForm.ts` and a few functions); the React skill covers the pickers, custom elements and page-only modals
- [x] **1.5 History, Dashboard and Equipments are ported** (issue #159): the three pages, with `FullInterventionModal`, `ReadingDoubtModal`, `InterventionPhotos`, `ExpiryDateField` and two pieces Equipment detail reuses (`HistoryList`, `DeleteInterventionModal`), render and behave as on `pre-react`, known bugs included (#168, #170, #179); their remaining inline rules moved to `src/lib/` (`interventionPhotos.ts` and functions in eight modules); the React skill covers lists, shared modals and a reload's fresh data
- [x] **1.6 Equipment detail is ported** (issue #160): its header (the icon saved at once), its four tabs (Tasks, History, Documents, Info), the task add, edit and delete modals and the document upload, download and delete render and behave as on `pre-react`, reusing the shared intervention modals, known bugs included (#181); every route is ported, and the whole suite passes on the branch, desktop and mobile, against the dev server and the production build; the remaining inline rules moved to `src/lib/` (`taskRow.ts`, `equipmentDetail.ts`, `equipmentDocuments.ts` and functions in two modules); the React skill covers tabs, files and optimistic saves
- [x] **1.7 The docs describe the React app** (issue #161): no mention of the old UI library is left outside the history (the ADRs, `STATUS.md`, the bug descriptions of the specs and the test README), except a body comment of a frozen spec (`frontend/tests/non-regression/manual-update-check.spec.ts:108`), left for after the cutover; the stack tables in `AGENTS.md` and `CONTRIBUTING.md`, `README.md`, and the React and non-regression-test skills describe the app as it is, with no porting steps; comments that cited `pre-react` say what the code does
- [x] **Builds are named after the latest v* tag** (issue #197): the `Makefile`'s `VERSION` and the frontend's `getVersion()` run `git describe --tags --match 'v[0-9]*'`, so a build from `main` or the migration branch reads `v0.9.0-N-g<sha>` instead of `pre-react-N-g<sha>`, and the update check can compare it with the next release; a Vitest test checks both in a throwaway repository
- [x] **1.8 The cutover is verified and merged** (issue #162): PR #201 squash-merged `feat/issue-146-react` into `main` (2ebb900); before it, the whole suite passed with no change to `frontend/tests/` or `style.css` against the dev server (StrictMode) and the production build, both projects (128 passed, 9 skipped), and the 88 before-and-after screenshots differed only by relative times, the Settings environment, the Not Found page (#184) and anti-aliasing; the maintainer checked the app on the desktop; the reference app is stopped, and the last Arrow.js comment and the reference app's steps are gone from `frontend/tests/`

## Milestone 26 — Follow-ups after the React cutover

The bugs the migration's specs found (`test.fixme`) or the ports kept on purpose, fixed one PR each, test first.

- [x] **Cancel on "+ New group" puts the picker back** (issue #175, PR #204): the Group picker shows the group the form will save after Cancel, with or without a group picked, on Add and Edit
- [x] **The delete confirmation names the attached files** (issue #169, PR #205): deleting an equipment warns that its documents and intervention photos go too, as the backend does
- [x] **The floating + button shows on a phone** (issue #168, PR #208): wherever the tab bar shows, the Equipments list has the floating + button above it and hides the header's "+ Add equipment"; the list leaves room so the button never covers the last card
- [x] **The binary answers HEAD like GET on the web UI's files** (issue #189, PR #207): the icon picker no longer logs a 405 the second time it opens; `HEAD` under `/api` still gets 405; the route setup moved to `backend/internal/spa`
- [x] **History says nothing is logged yet** (issue #170, PR #212): with no intervention and no filter, History shows the "No interventions logged yet" text the doc gives, with or without equipments
- [x] **The task form refuses an interval that is not a whole number of 1 or more** (issue #195, PR #209): the interval fields keep exactly what was typed; a decimal, zero, negative or out-of-range value shows "A whole number, 1 or more." and Save stays disabled, instead of a rounded or rewritten number being saved
- [x] **Equipment detail shows only its latest reload** (issue #196, PR #213): an older tasks or documents reload that lands last is ignored, so a deleted task or document cannot come back
- [x] **The API refuses a task interval below 1** (issue #203, PR #216): `POST` and `PUT /api/tasks` answer 400 for a months or hours interval of 0 or below; the OpenAPI spec says `minimum: 1`
- [x] **History, photos, Dashboard and Equipments show only their latest reload** (issue #214, PR #217): the #196 counter guards each page's reload, so an older response that lands last is ignored
- [x] **An unknown `/api` path answers 404** (issue #206, PR #218): a `GET` on `/api` or under it that no route matches gets Echo's JSON 404, not `index.html`; other paths, `/apiary` included, still get the web UI
- [x] **Editing a task never fails on its hidden hours interval** (issue #181, PR #219): with the hour-meter off, the task keeps its hours interval, hidden; the form neither checks nor sends it, and `PUT` keeps the stored value when it is left out
- [x] **The migration follow-ups and the fixes found along the way are done** (issues #171, #172, #174, #187, #199, #210, #211): the bottom tab bar reaches portrait tablets (#174), turning the hour-meter off asks first when tasks count hours (#171) and the intervention form warns when a reading would be lower than the equipment's (#172), the navigation specs' heading checks can no longer pass on the Not Found page (#187), the group picker closes its inline "+ New group" form when a group is picked (#210), CI-built artifacts show a version instead of a bare SHA (#199), and the web UI's hashed assets answer a year of `Cache-Control` while `index.html` revalidates (#211, PRs #270 and #271 merged); #179 was settled in v2.2.0 (Milestone 31)

## Milestone 27 — Task Export (issue #221)

- [x] **Export tasks as a Markdown table** (issue #221, PR #222): an Export button on the Tasks tab opens a dialog to pick tasks (All, Overdue, Due soon, None); Copy puts a Markdown table of the tasks and their last intervention on the clipboard, or downloads it as a `.md` file when the clipboard is unavailable (plain `http`)

## Milestone 28 — Safe on a Public Server, v2.0.0 (tracking issue #224)

Planned 2026-12-06. Each issue gets its spec in `doc/` approved before code.

- [x] **Accounts and sign-in** (#45, PR #240): username and password, sessions, guessing protection, cross-site checks; `openmaintenance account add | reset-password` print a set-password link
- [x] **Invite links and the admin's Instance section** (#226, PR #245): admins, invite links, Settings → Instance (accounts, invites, backup)
- [x] **Bind address, trusted proxies and host-name check** (#227, PR #241)
- [x] **Refuse to start when open on a reachable address** (#228, PR #242)
- [x] **Harden the HTTP server**: timeouts, request size limits, generic 500s (#229, PR #243)
- [x] **Security headers, Content-Security-Policy and shipped fonts** (#230, PR #244)
- [x] **Security docs and `SECURITY.md`** (#231, PR #247)
- [x] **CI dependency scanning** (#232, PR #246): `govulncheck`, `pnpm audit`, Dependabot

## Milestone 29 — Shared Spaces (tracking issue #225)

Several owners on one instance, each space's data kept apart. After Milestone 28.

- [x] Fix first: deletes of unknown ids answer 204 (#237), updating an unknown intervention answers 200 (#238), tasks accept a missing equipment (#239) (#263)
- [x] Spaces in the data model and the API (#233) (#264)
- [x] Space switcher and membership screens (#234) (#265)

## Milestone 30 — Equipment report (issue #223)

- [x] **Print an equipment report** (issue #223): a Report page per equipment (`/s/<slug>/equipments/<id>/report`) to hand to a professional; pick and order the work to do, optionally past intervention days, choose the document's language (EN, FR, ES, DE), and print on A4 or Letter

## Milestone 31 — Release v2.2.0 (2026-12-11)

Released 2026-12-11 from the integration branch `release/v2.2.0` (PR #289).

- [x] **Task photos** (issue #26): photos on a task, with a badge on the task row; files follow the task's deletion (PR #288)
- [x] **Calendar dates are plain dates** (issue #72): the migration to schema 14 turns stored timestamps into dates with `'+11 hours','+59 minutes'`, not the specced `+12 hours`, which would have moved 331 of 357 real dates (PR #287)
- [x] **Orphan files move aside** (issue #84): files no row references go to `files/.orphans/` at startup (PR #286)
- [x] **A task keeps its equipment** (issue #85): changing a task's equipment is refused with a 400 (PR #281)
- [x] **Exceptional interventions on the card** (issue #179): the card's "Last:" line counts them, with their label (PR #280)
- [x] **Linux ARM64 and macOS Apple Silicon builds** (issues #12, #20): release assets, each with a CI smoke test (PR #282)
- [x] Self-update (issue #11) closed: the update notice is enough
- [x] Specs approved (2026-12-23), to build for v2.3.0: #103 (PR #284), #118 (PR #285)

## Milestone 32 — Optional Second Factor (issue #236)

An optional authenticator-app code after the password, per account. Spec in [doc/accounts.md](./doc/accounts.md), decision in [ADR 0012](./doc/adr/0012-second-factor-is-authenticator-app-codes.md).

- [x] **Codes and storage**: TOTP with the standard library (RFC 6238 vectors, ±1 step window, once-only), schema v16 (`second_factors`, `recovery_codes`, `sessions.pending`/`wrong_codes`), recovery-code generation and hashing
- [x] **Turn on** (API + Settings): setup with the QR code drawn by `rsc.io/qr`, confirm with a first code, ten recovery codes shown once, the account's other sessions ended
- [x] **The sign-in code step**: the pending session (5 min, opens nothing else), `POST /api/session/second-factor` with the shared counters and the 5-wrong-codes limit, the code step on the sign-in and invite pages, and a set-password link that no longer signs in
- [x] **Turn off and the server command**: `disable` (password + code, no session ended), `account remove-second-factor` (ends every session), the admin's accounts list marking who has it on
- [x] README line, security.md's lost-phone and clock sections checked against the code
- [x] **Requests at the same time** (issue #293): a code works once, a setup is confirmed once and never replaces a second factor that is on; the code step and the confirmation refuse plain HTTP from a public address

## Milestone 33 — Release v2.3.0

Released 2026-12-23 from the integration branch `release/v2.3.0` (PR #300).

- [x] **Due-soon window** (issue #82): the last 20% of the interval, 30 days or 10 h at most, so a short interval is not due soon as soon as it is done
- [x] **"Today" in the user's timezone** (issue #279): the client sends its date with every request that answers tasks
- [x] **Incomplete equipment** (issue #103)
- [x] **Hour-meter replacement** (issue #118)

## Milestone 34 — Quality check of the docs against the application (tracking issue #301)

- [x] Docs, glossary, ADRs, skills and agent guide corrected where they no longer matched the code (PR #309)
- [x] `make check-docs` in CI: links, anchors and commands named in the docs
- [x] API: invalid `commissioned_at`, hours, names and labels are refused (#302); updates answer the stored values (#303)
- [x] Server: a wrong first code is logged as the code step, and the account commands accept a username that starts with `-` (#304)
- [x] Screens: the report prints without the space switcher (#305), second factor messages (#306), no intervention date after today (#307), four texts and styles (#308)

## Milestone 35 — v3.0.0: the redesigned interface (tracking issue #313)

Ships at once from `release/v3.0.0`. The issues, in order, are in the Work checklist of #313.

- [x] Audit, prototype approved by the maintainer, specs (`doc/gui/`, ADR 0014, ADR 0015)
- [x] The issues of #313 (#315–#327, PRs #328–#340); release PR into `main` open
- [x] Data loss and double saves found before the release (#342–#349), into `release/v3.0.0`
- [x] A form left open no longer puts back an hour-meter reading corrected elsewhere (#352)

## Milestone 36 — v3.0.2: sharp, centred photos and the new Done before (issue #356)

- [x] Photos load the `medium` copy on cards, grids and the top of the equipment page and sit centred in their frame; Done before shows the History page's rows, each opening the past-work page with no button, and a long title wraps, never cut (#356)

## Milestone 37 — v3.1.0: the Hour meters block on Home (issue #355)

- [x] **One Hour meters block on Home** (issue #355): every hour-tracked equipment in service with its reading and the hours left before its next work, the reminder line with Read it / Read them and one form for all the meters due, Update beside the title when nothing is due, and the Coming up timeline holding dated tasks only

## Milestone 38 — v3.1.0: the screens against the approved prototype (issue #357)

- [x] **The screens closer to the approved v3.0.0 prototype** (issue #357): ungrouped equipment first, then each group as a plain section; document rows as the common list row, with Open and ⋯ Download; Home's dark Give dates, wide and full-width buttons, evenly thinned timeline months, up to three Can't do yet tiles on a phone row; the task page's set-aside note in its reason's color with visible buttons, full-width phone columns, Log work's timing on the right of the row; History's aligned filters, secondary + Log work, right-edged dates and centred check mark on a phone; 20 px side margins on every phone page, the page title's tight leading, 3:1 field outlines, muted equipment notes

## Milestone 39 — v3.1.0: the approved UI/UX answers (issue #361)

- [x] **The approved UI/UX answers** (issue #361): Home congratulates with a green tick when nothing is late and counts the tasks set aside in an info message; the timeline names the months from the next one when the start's month would touch it; a past-work row's picture carries its photo count from 2 photos up; a Done N times row without a comment shows the place; the task page's facts tiles take the width of their text from 1024 px up; the base line height is 1.45; every section title is 21 px and page and section titles weight 800; the top bar's first item lines up with the page on a computer; a search result row asks for the small copy of its photo

## Released

- [x] **v1.0.0 released and deployed** (2026-11-29): the first release with the React web UI (epic #146) and the Milestone 26 fixes; no schema change since v0.9.0
- [x] **v1.1.0 released** (2026-11-29): the task export (#221); frontend only, no schema change since v1.0.0
- [x] **v2.0.0 released** (2026-12-08): safe on a public server (Milestone 28)
- [x] **v2.1.0 released** (2026-12-08): shared spaces (Milestone 29)
- [x] **v2.2.0 released** (2026-12-11): the equipment report (Milestone 30), task photos and more (Milestone 31)
- [x] **v2.3.0 released** (2026-12-23): the optional second factor (Milestone 32), incomplete equipment, hour-meter replacement and more (Milestone 33)
- [x] **v3.2.0 released** (2026-12-26): HEIC and AVIF photos (issue #363)
- [x] **v3.3.0 released** (2026-12-26): several photos per equipment (issue #365)

## HEIC and AVIF photos (issue #363)

- [x] HEIC and AVIF photos accepted on the three kinds of photo and converted to JPEG on upload, upright and in sRGB, within 300 MB of memory (ADR 0016)
- [x] **Try again** in Log work compares upload keys, so a converted photo is not stored twice

## Several photos per equipment (issue #365)

- [x] Any number of photos of an equipment's own, in an order the user chooses (**Arrange**), with an optional main photo; schema 20
- [x] The main photo chosen among all its photos, its tasks' and past work's included; the next one takes over when it is deleted
- [x] CI splits the browser tests over several runners

## MCP server for AI agents (issue #369)

- [x] Access tokens and the `/mcp` endpoint (#370)
- [ ] AI agents page in Settings (#371)
- [ ] Read tools (#372)
- [ ] From a manual to a maintenance program (#373)
- [ ] Change and log tools (#374)
- [ ] Delete tools (#375)
- [ ] Tried with the real Claude and Mistral (#376)

## Future (post-V1)

- Configurable "due soon" window
- Configurable hour-meter staleness threshold
- Configurable date format
- CSV export
- Email/push notifications
- File attachments — equipment documents (#3) and intervention photos (#25) done; task photos (#26) done in v2.2.0
- Equipment icon (#2) done; equipment picture dropped from scope
- Mobile app (native)
- Open sign-up: closed as not needed now (#235)
- Optional second factor, authenticator app codes (#236) — done in Milestone 32

> See [`doc/overview.md`](./doc/overview.md) for the product vision and [`doc/data-model.md`](./doc/data-model.md) for data model details.
