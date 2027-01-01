# Non-regression tests

Most specs pin one fixed bug: each reproduces the bug as it appeared, then
asserts the fixed behavior. If the spec fails again, the bug is back. The
others check a flow of `doc/gui/` that no bug spec covered (#150), so that the
React cutover (#146) cannot drop it unnoticed. The [flow map](#flow-map) below
says which spec covers each flow.

## Running

```sh
cd frontend && pnpm test
```

Playwright's `webServer` (see `frontend/playwright.config.ts`) starts the
backend (`go run -tags noasm .`, :3001) and the Vite dev server (`pnpm dev`, :5173) itself.
If both are already running (e.g. `make dev`), they are reused as-is.

`go run -tags noasm .` and `make dev` keep `config.yaml` and the database in a throwaway
directory of the Go toolchain, not in `backend/`: count on an empty database
at each start. A built binary uses `backend/bin/maintenance.db`.

> **Warning: this deletes your data.** The global setup
> (`frontend/tests/global-setup.ts`) deletes every equipment and group of the
> backend it uses, via the REST API (tasks and interventions go with their
> equipment). If a backend already listens on :3001 (`make dev`, or the built
> binary with real data), that one is wiped: stop it first.

### Projects

`playwright.config.ts` runs two projects, one after the other, against the
same servers and database:

- `chromium`: a desktop browser. It runs every spec except `mobile-*.spec.ts`.
- `mobile`: a phone (Pixel 7, on Chromium). It runs only `smoke.spec.ts`,
  `navigation.spec.ts` and `mobile-*.spec.ts`, so CI time stays reasonable.

`pnpm test` runs both. `pnpm test --project=mobile` runs one. A spec that runs
in both projects runs twice on one database, so it must not rely on a name
being unique.

### Against the production build

```sh
cd frontend && pnpm test:prod
```

`pnpm test` runs against the Vite dev server, but users run the Go binary with
the built frontend embedded, and React's dev mode behaves differently from
production. `pnpm test:prod` (`frontend/scripts/test-prod.sh`) runs the same
suite, both projects, against the binary:

1. It runs `make build`, so the binary is always built from the code checked
   out now.
2. It copies the binary into a fresh directory, `/tmp/om-test-prod.XXXXXX`,
   with its own `config.yaml`: port 3201 (set `OM_PROD_PORT` for another), its
   own database and files, no backups. The binary reads `config.yaml` from its
   own directory, so the run never touches `backend/bin/maintenance.db`, and it can
   run next to `make dev` (:3001, :5173).
3. It refuses to start when something already listens on that port, and checks
   that `/api/version` answers with the version just built, so the suite never
   tests a server left over from older code.
4. It runs the suite with `OM_TEST_BASE_URL` set to the binary, then stops it
   and deletes its directory. The binary's log is kept as
   `test-results/prod-server.log`.

Arguments go to Playwright: `pnpm test:prod --project=mobile`,
`pnpm test:prod tests/non-regression/smoke.spec.ts`. The CI job
`test-frontend-prod` runs it on every pull request, next to `test-frontend`.

A fresh directory keeps each run isolated.

### The sign-in specs: their own instance

```sh
cd frontend && pnpm test:sign-in
```

An instance with an account never goes back to open, and then every API call
needs a session, so the specs under `tests/sign-in/` cannot share the database
of the main suite. `pnpm test:sign-in` is `scripts/test-prod.sh` with
`--config=playwright.sign-in.config.ts`: the same fresh binary, directory,
port (3201) and database, and no global setup. The main suite ignores
`tests/sign-in/`; `pnpm test` and `pnpm test:prod` run on an open instance,
unchanged.

- The script exports `OM_TEST_SERVER_DIR`. `tests/sign-in/instance.ts` runs the
  binary there, `openmaintenance account add <username>`, and uses the printed
  set-password token (`POST /api/set-password`, with plain `fetch`, so no
  browser is signed in by the set-up).
- Each spec makes its own accounts with `uniqueUsername`, so the specs depend
  on no order and on no earlier spec.
- The instance counts failed sign-ins per client address (guessing protection,
  `doc/accounts.md`): after 4 failures from `127.0.0.1` it makes the next
  attempt wait. The specs type a wrong password for real only twice, and stub
  the 429 and 403 answers.
- The CI job `test-frontend-prod` runs it on a runner of its own.

### Against any running server: `OM_TEST_BASE_URL`

`OM_TEST_BASE_URL` is the one setting that moves the whole suite. When it is
set to an origin, Playwright starts no server and reuses none: the pages, the
global setup's wipe and every `API` call in the specs go to that origin, which
must serve the app and its `/api` together, as the binary does.
`frontend/tests/target.ts` reads it; specs take `API` and `BACKEND_URL` from
`../fixtures` and never write a host or a port.

```sh
OM_TEST_BASE_URL=http://127.0.0.1:3101 pnpm test
```

> **Warning: `OM_TEST_BASE_URL` wipes whatever server it points at.** The
> global setup deletes every equipment and group there, and the specs leave
> about a hundred test equipments behind. To protect a seeded app, the global
> setup refuses a server at `OM_TEST_BASE_URL` that already holds an equipment
> or a group, unless `OM_TEST_ALLOW_WIPE=1` is set. Set it only for a server
> whose data you are happy to lose.

## Adding a new test

1. Name the file after the bug, kebab-case: `safedate-shows-nan.spec.ts`.
   A spec for a `doc/gui/` flow is named after the flow or the screen:
   `equipment-delete.spec.ts`.
2. Top of file, link to the ROADMAP item and commit that fixed it. A flow
   spec's header says "Flow, not a bug", names the `doc/gui/` sections it
   checks and the issue it came from (see the template in the
   non-regression-test skill), and gets a row in the [flow map](#flow-map).
3. Import `test` and `expect` from `../fixtures`, never from
   `@playwright/test`.
4. Keep it short: navigate, act, assert. No page objects, and no fixtures
   besides the shared one. Set data up with `apiPost` from `../fixtures`,
   which fails the test at once when the backend refuses it.
5. Each test must create its own data and not depend on other tests.
6. Find elements by role, label or text, or by a single class when the
   element has neither. No tag names (a locator that names the `select`
   tag) and no nesting inside one selector (a modal class followed by `input`): chain locators to scope. See
   "Locators" in the non-regression-test skill.

## Page errors and console errors fail the test

The shared fixture (`frontend/tests/fixtures.ts`) collects every uncaught page
error and every console message of type `error`, and fails the test with the
list. Chromium logs a console error for each request that gets an HTTP error
status or is aborted, so a test that provokes one on purpose declares it
before the action:

```ts
test('...', async ({ page, expectErrors }) => {
  expectErrors(failedRequest(`/api/equipments/${eq.id}/hours`, 400))
```

Every declared error must be logged, and any other error still fails the
test. Keep declarations narrow. An error the app logs by mistake is a bug: fix
it, or open an issue and declare that exact message with a comment that points
to the issue. End each spec on an assertion: the fixture waits one frame and
one task before the check, not for longer timers. See the non-regression-test
skill (`.agents/skills/non-regression-test/SKILL.md`) for the matchers.

The fixture also keeps the suite off the internet. The fonts ship with the
app, so any request that leaves `localhost` is blocked, which fails the test.
Requests to the app itself are not touched.

## Index

| Spec | Bug | Roadmap |
|---|---|---|
| `smoke.spec.ts` | Harness sanity check (not tied to a bug) | — |
| `safedate-shows-nan.spec.ts` | Date formatting shows NaN (Arrow.js reactive wraps Dates in Proxy) | Milestone 6 |
| `equipment-page-title.spec.ts` | Page title shows generic "Equipment #N" instead of equipment name | Milestone 6 |
| `interval-display-deduplication.spec.ts` | "Every 100h or Every 6mo" has redundant "Every" | Milestone 6 |
| `mark-done-modal-stays-open.spec.ts` | Clicking a field inside the intervention form closed it (click event bubbled to overlay); since #323 the form opens from Edit on a logged job's past-work page, which a Done before row opens since #356 slice 3, and from the Dashboard card, logging having moved to the Log work screen | Milestone 6 |
| `task-list-appears-after-add.spec.ts` | Task list stays empty after adding a task — static Arrow.js expression never re-evaluated | Milestone 10 |
| `task-last-date-updates-after-mark-done.spec.ts` | The equipment page stayed stale after logging an intervention; since #323 the job is logged from its Log work link and Done returns to the page, which shows it | Milestone 10 |
| `equipment-history-appears-after-add.spec.ts` | New intervention not shown in the equipment page's Done before without page reload; since #323 logged from its Log work link, Done returning to the page | Milestone 10 |
| `commissioning-date-no-off-by-one.spec.ts` | Commissioning date displayed one day off due to UTC/local timezone mismatch | — |
| `confirm-tracks-modal-no-loop.spec.ts` | "Enable hour-meter tracking?" modal re-opened infinitely after clicking Enable | — |
| `history-filters-refresh.spec.ts` | History filter changes did not refresh the intervention list | — |
| `history-intervention-delete-refresh.spec.ts` | Deleting an intervention did not refresh the history list; since #324 slice 3 the delete lives on the past-work page a History row opens, and coming Back the list no longer shows the job | — |
| `equipment-task-refresh.spec.ts` | Task list did not refresh after marking a task done; since #323 logged from the equipment page's Log work link, Done returning to the page | — |
| `confirm-tracks-modal-only-on-toggle.spec.ts` | "Enable hour-meter tracking?" modal appeared on every save when hour-meter was already enabled (issue #9) | — |
| `freshness-reminder-dismiss-immediate.spec.ts` | "Same hours" dismissal kept stale row visible until page reload — static Arrow.js expressions not reactive (issue #34); since #355 the reminder is the line at the top of Home's Hour meters block and the same reading is its form's prefilled field, saved without a page reload, the row staying in the block | — |
| `update-status-not-shown-when-check-pending.spec.ts` | Settings page showed "✓ Up to date" when GitHub check hadn't completed (empty latestVersion treated as confirmed up-to-date) (issue #49) | — |
| `intervention-date-uses-local-timezone.spec.ts` | Intervention form pre-fills the next UTC day instead of the local date in negative-UTC-offset timezones (issue #51) | — |
| `hour-meter-replacement.spec.ts` | An hour-meter replacement is recorded from Equipment detail, asks which counter the reading is on, and the hour-meter block, History and the report show total hours; the job logged before the replacement goes through the Log work screen since #323 (issue #118) | — |
| `incomplete-equipment.spec.ts` | A missing reading, commissioning date or expiry date is Incomplete, not overdue, and each screen offers the way to fill it in (issue #103); since #325 slice 2 Home offers it in the Tasks that may be overdue block and its one form | — |
| `due-status-uses-local-today.spec.ts` | The due status counted from the UTC date, so a task turned overdue on the evening before its due date west of UTC (issue #279) | — |
| `intervention-save-error-shows-reason.spec.ts` | Saving intervention with future date showed generic error instead of backend reason (issue #51) | — |
| `overdue-hours-shows-hours-not-future-date.spec.ts` | Overdue task with a future calendar nextDueDate showed "in Xd" instead of hours-based info (issue #52) | — |
| `equipment-edit-keeps-hour-meter.spec.ts` | Saving the equipment edit form reset the hour-meter freshness to "never updated", and its hours field could lower the reading (issue #69) | — |
| `equipments-overdue-hours-shows-hours-not-today.spec.ts` | Equipments page did not count a task overdue by hours whose calendar due date is still in the future as overdue (issue #67); since #322 the card shows the count of its overdue tasks — the timing text it showed before is dropped by the spec | — |
| `equipments-most-urgent-task-across-triggers.spec.ts` | Equipments page picked the wrong most urgent task across triggers (issue #68); since #322 the card names the most urgent due-soon task's timing text, the first in the urgency order — the overdue timing text the card showed before is dropped by the spec | — |
| `tasks-ordered-by-urgency.spec.ts` | Dashboard and Equipment detail ordered tasks by status only (creation order within a status), not by urgency across triggers (issue #68); since #355 the due-soon task counted in hours stands in Home's Hour meters block, the Coming up timeline holding dated tasks only | — |
| `date-shifts-back-east-of-utc.spec.ts` | East of UTC, a saved intervention date (UTC+2) or commissioning date (UTC+14) showed one day early, and each edit-and-save moved it back another day (issue #71) | — |
| `dashboard-done-defaults-to-local-date.spec.ts` | Dashboard Done (then the quick log) pre-filled the UTC date instead of the local date (issue #71) | — |
| `manual-update-check.spec.ts` | Feature, not a bug: Settings "Check for updates" button shows a busy state, then a newer version, up to date, a reused result or the failure reason (issue #57). API mocked, never reaches GitHub | — |
| `history-edit-keeps-equipment.spec.ts` | Editing an intervention from the global History screen lost its equipment: empty Task list, no Hours field, and an exceptional intervention could not be saved (issue #73); since #324 slice 3 the edit lives on the past-work page a History row opens | — |
| `intervention-form-keeps-input-on-data-load.spec.ts` | The full intervention form was rebuilt and lost what the user typed when the page data arrived while it was open (issue #73); since #356 slice 3 the equipment page no longer opens a job's form, so the race is pinned with its "Hour meter replaced" form while the reload after Add its photo is in flight | — |
| `dashboard-done-error-shows-reason.spec.ts` | A failed Dashboard Done showed "Failed to save intervention" instead of the backend's reason; the form stays open (issues #74, #107) | — |
| `delete-intervention-asks-about-reading.spec.ts` | Deleting the intervention that set the reading left it unchanged while the confirmation promised it would be "recomputed", with no way to correct it. Now the user is asked: Keep leaves the reading, Correct sets the prefilled highest reading left (issue #70) | — |
| `edit-intervention-asks-about-reading.spec.ts` | Editing the intervention that set the reading (500 h) down to 450 h asks too, on the past-work page a Done before or History row opens; Correct is prefilled with the edited reading, 450 (issue #70) | — |
| `expiry-task-happy-path.spec.ts` | Feature, not a bug: an expiry task is created with its current expiry date, shows "Expires in N days", and is marked done with the new part's expiry date, on the Log work screen since #323 (issue #99) | — |
| `done-opens-full-form-prefilled.spec.ts` | Done on the Dashboard card opens the full form with the equipment and task selected, today and the current reading (empty when none), saves the location and refreshes the list (issue #107, replaces the #97 quick-log location spec); since #323 the task page's Log work opens the Log work screen with the task ticked | — |
| `equipment-hours-error-shows-reason.spec.ts` | The equipment create modal and "Update hours" showed "Failed to add equipment" / "Failed to update hours" instead of the backend's reason, e.g. "Hours cannot be negative" (issue #102) | — |
| `dashboard-refreshes-with-other-due-tasks.spec.ts` | After Done was saved on the Dashboard, the task stayed listed as overdue whenever another equipment still had a due task: the due list kept its first render (issue #109); since #325 slice 5 the remaining due-soon task stands on the Coming up timeline, the equipment blocks and their Log work form being gone | — |
| `equipment-groups.spec.ts` | Feature, not a bug: a group created from the equipment form lists its equipments, shows its worst line and stays collapsed after a reload; deleting a group keeps its equipments; the icon change keeps the group; the History filter shows a group's interventions; a group created then the form cancelled shows as an empty section without duplicating the list (issue #112); since #357 slice 1 the list shows the equipment with no group first, then the groups, each alphabetical ignoring case, and a group is a plain section (no box, name at section-title size, cards as wide as the top-level ones) | — |
| `decommissioned-equipment.spec.ts` | Feature, not a bug: decommissioning an equipment from the edit form shows its badge, takes it off the Dashboard (due tasks and Hour meters block) and the Equipments list until "Show out of service" shows it dimmed in its group, and the intervention form still lists it last, marked (issue #113) | — |
| `equipment-upload-error-shows-reason.spec.ts` | A refused document upload showed "Failed to upload document" instead of the backend's reason, e.g. "file exceeds the 50 MB limit"; the generic message ("Could not add the document" since the rows of #320) stays when the response gives no reason (issue #119) | — |
| `missing-file-says-so.spec.ts` | A document whose file was gone from the server showed "0 B" with a failing Download link, and a missing photo showed a broken image; both now say so ("File missing on the server", "Photo missing on the server") and can still be deleted; after a delete shifts the list, each row and photo tile still shows its own file (issue #122), and the delete logs no uncaught Arrow.js error (issue #139); the grid's thumbnails are the server's medium copies, and a document row's Download and Delete live in its ⋯ menu (#320) | — |
| `photo-upload-error-shows-reason.spec.ts` | A refused photo upload showed a generic message instead of the backend's reason, e.g. "file exceeds the 10 MB limit" or "only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed"; the generic message ("Could not add the photo" since the grid of #320) stays when the response gives no reason (issue #129) | — |
| `dashboard-no-same-hours-without-reading.spec.ts` | The dashboard hour-meter banner offered "Same hours" for an equipment with no reading yet, and one tap recorded 0 h the user never entered (issue #130); since #355 the banner is Home's Hour meters block, whose one form leaves the field of an equipment with no reading empty, and an emptied field saves nothing | — |
| `navigation.spec.ts` | Flow, not a bug: `/` lands on the Dashboard, each section is one click away in the navigation the viewport shows and is highlighted once open and Log work opens the Log work page, from which a job is logged and shows in the History. Runs in both projects (issue #150, #323) | — |
| `mobile-french.spec.ts` | Flow, not a bug, `mobile` project only: in French and in Spanish, on a 360 px and a 412 px phone, nothing is cut off, overflows or breaks inside a word on the main screens, Log work's step 2 and result included, and the tab labels do not touch (issues #395, #396) | — |
| `mobile-tab-bar.spec.ts` | Flow, not a bug, `mobile` project only: the bottom tab bar replaces the top navbar, has four tabs with an icon and a label, opens and highlights each section when tapped, and stays at the bottom while the page scrolls. The width where it switches is pinned at both edges: a portrait tablet (768 px) gets the tab bar, a landscape tablet (1024 px) the top navbar (issue #174); the tabs hide while the Log work page is open, and Back brings them back (issue #323); on a 360 px phone the Continue and Save bars sit at the bottom of the screen with the tabs hidden (issue #323) (issue #150) | — |
| `mobile-layout.spec.ts` | Flow, not a bug, `mobile` project only: the add-equipment form, opened by the header's Add, fits a phone screen; scrolled to the end, the tab bar leaves the last card uncovered; History shows cards, the date under the task, with no table header (issue #150). The floating + button of issue #168 is dropped by the new list (#322). The last pass of #327: a long unbroken name scrolls no page sideways at 360 px, and the keyboard never leaves the focus under the bars at the bottom | — |
| `equipment-delete.spec.ts` | Flow, not a bug: Delete equipment in the equipment page's ⋯ menu asks first, then removes the equipment with its tasks, interventions and files and keeps its group; Keep it keeps it; Set it out of service opens the edit form at the out-of-service date; the confirmation names what goes — its tasks, its past work, its photos and its documents (issue #169) (issues #150, #322) | — |
| `equipment-update-hours.spec.ts` | Flow, not a bug: Update from the hour-meter block saves a higher reading; a lower one cannot be saved; the same one refreshes the freshness; a stale meter on Home is read through the Hour meters block's one form, and the saved reading leaves the reminder, its row staying in the block (issue #150) | — |
| `equipment-correct-reading.spec.ts` | Flow, not a bug: Correct the reading from the equipment page's ⋯ menu starts empty, refuses empty or negative and can lower the reading; `?hours=` prefills it; Cancel changes nothing (issue #150) | — |
| `equipment-list-and-detail.spec.ts` | Flow, not a bug: an equipment card shows its emoji, name and the one line on how it stands, and opens the equipment page; the old History, Documents and Info addresses open the page at their part, the address unchanged; the equipment card on Home opens it (issue #150, card and page of #322) | — |
| `equipment-create-and-decommission.spec.ts` | Flow, not a bug: adding an equipment with an hour-meter starts it at its initial reading, fresh, with the default icon; the decommissioning date's limits, the task rows' missing urgency indicator, and clearing it puts the equipment back in service; a decommissioned equipment's rows keep Done, Edit and Delete, and Log work on the task page logs a job dated after the decommissioning, on the Log work screen since #323 (issue #150) | — |
| `equipment-documents.spec.ts` | Flow, not a bug: a document uploads to the real backend, downloads under its name and is deleted after a confirmation, both from the row's ⋯ menu, and the row shows Open on the right for what opens since #357 (issue #150) | — |
| `group-rename.spec.ts` | Flow, not a bug: Rename a group (a name another group has is refused, Cancel changes nothing) and Change icon from its section's menu (issue #150) | — |
| `group-picker.spec.ts` | Flow, not a bug: the equipment form's Group picker lists No group, the groups by name, then + New group; "+ New group" refuses a name another group has; its Cancel puts the picker back to the group picked before (or No group), which Save keeps, in the Add modal and on the Edit page; picking an existing group while the inline form is open closes it (issues #150, #175, #210) | — |
| `task-edit-delete.spec.ts` | Flow, not a bug: the maintenance program's empty state and its call to add the first task, which needs an interval; Edit on the task page opens the form prefilled without the kind choice; Delete there warns that the jobs and photos go too (issue #150, page of #322) | — |
| `history-log-and-layout.spec.ts` | Flow, not a bug: a backdated and an exceptional intervention logged from History (the exceptional one leaves its task due), the ⓘ tooltip, and an exceptional entry listed like a standard one; the date range filter; the table layout with its header row on a wide screen (issue #150) | — |
| `intervention-photos-and-hours.spec.ts` | Flow, not a bug: a photo added to a past intervention on its past-work page since #324 slice 3 shows in the grid and the history, opens full screen and is deleted; a reading lower than the equipment's shows an inline warning, on the Log work screen since #323, and is saved without lowering it (issues #150, #172, #324) | — |
| `hour-meter-toggle.spec.ts` | Flow, not a bug: turned back on, the hour-meter is prefilled with its last reading and cannot go lower; turning it off warns about the tasks with an hours interval — confirming saves, Cancel keeps it on (issues #150, #171) | — |
| `settings.spec.ts` | Flow, not a bug: the theme follows the system until one is chosen, applies at once and stays after a reload; the Backup section (enabled with files, enabled with none, disabled); the About section (issue #150) | — |
| `empty-states.spec.ts` | Flow, not a bug: the empty Dashboard, Equipments list (none at all, or none in service) and History, with their calls to action (lists stubbed: the run shares one database). (issue #150; History with equipments but nothing logged, issue #170) | — |
| `mobile-settings-long-backup-path.spec.ts` | `mobile` project only: a long, unbreakable backup directory ran off a phone screen, so Settings grew wider than the phone, the browser zoomed it out and the tab bar stopped taking taps; a long, unbreakable update version must wrap too (directory, file list and update status stubbed) (issue #176) | — |
| `task-interval-input.spec.ts` | The Task form's interval fields, typed key by key, saved a value other than the one typed: a decimal was truncated (`1.5` saved 1), a negative was held while the field showed empty, so a valid interval beside it saved alone, and the field rewrote `1.0` to `1` and `-0` to `0` before the next key (`1.05` saved 15, `-05` saved 5). A decimal, `0` or a negative stays in the field as typed, in either field, with a message and Save disabled; `05` saves 5 (issue #195) | — |
| `icon-picker-opens-twice.spec.ts` | The icon picker logged a page error the second time it opened on the binary: its HEAD check on the emoji data got 405. Only `pnpm test:prod` can fail on it, as the Vite dev server answers HEAD; `backend/tests/spa_head_test.go` pins the cause (issue #189) | — |
| `equipment-detail-latest-reload-wins.spec.ts` | On Equipment detail, an older reload whose response landed last brought back what a newer reload had removed — a photo deleted from the viewer since #356 slice 3 moved a job's edit and delete to its past-work page, or a document (the older response held back with `page.route`) (issue #196) | — |
| `latest-reload-wins-pages.spec.ts` | Same on History (a job logged since #324 slice 3), the past-work page's photos (a deleted photo), the Dashboard (a task just done) and the Equipments list (a new equipment): an older reload landing last brought stale data back (response held back with `page.route`, helpers in `tests/held-reload.ts`) (issue #214) | — |
| `task-export.spec.ts` | Flow, not a bug: Export under the maintenance program, hidden with no tasks; the dialog's shortcuts and count; Copy writes the Markdown table to the clipboard, or downloads it when the write fails; Overdue and Due soon disabled on a decommissioned equipment (issue #221) | — |
| `equipment-report.spec.ts` | Flow, not a bug: the Report page of an equipment (link hidden with no tasks, route and title, defaults, shortcuts — Overdue and Due soon disabled when they would select no task, sorts, language, Move buttons and pointer drag, Last interventions and comments, preferences kept in storage and Reset, Print, the print view in black on white, one page for 20 tasks on A4 and Letter, the wide layout from 1024 px); the document's content is pinned by the Vitest tests of `src/lib/report.ts` (issue #223) | — |
| `mobile-equipment-report.spec.ts` | Flow, not a bug, phone only: the Report page does not scroll sideways at 375 px, the controls stack above the preview, and the shortcut and sort buttons are at least 32 px tall (issue #223) | — |
| `account-open-instance.spec.ts` | Flow, not a bug: on an open instance Settings → Account shows the note that says how to require sign-in, the sign-in page goes straight to `next` (an off-site `next` goes to `/`), and Change password and Second factor go back to Settings; the Instance section holds only Backup and About keeps the update check; Settings says AI agents need an account, and their page goes back to Settings (issues #45, #226, #306, #371) | — |
| `tests/sign-in/agents.spec.ts` | Flow, not a bug, own instance: Settings → AI agents lists the tokens (ended ones marked, a failed load offers Try again) and revokes one after asking; Connect an agent's preselections, the address and the token shown once with a Copy button each (and what Copy says without a clipboard), the steps for Claude and Mistral, the warning at a private address or over HTTP, a wrong password, an account in no space, MCP turned off (stubbed); Change password's sentence on agents; the open instance note (stubbed) (issue #371) | — |
| `tests/sign-in/sign-in.spec.ts` | Flow, not a bug, **own instance** (`pnpm test:sign-in`): an API call that answers 401 loads `/sign-in?next=…` and signing in returns to the page (the username in any case); wrong credentials say so and clear the password; Enter submits and the password shows and hides; an off-site `next` goes to the Dashboard; a signed-in browser skips the page; the forgotten-password line (issue #45) | — |
| `tests/sign-in/sign-in-failures.spec.ts` | Flow, not a bug, own instance: the 429 (wait rounded up to minutes), 403 (HTTPS) and no-answer messages, and the busy "Signing in…" button; the refusals are stubbed (issue #45) | — |
| `tests/sign-in/set-password.spec.ts` | Flow, not a bug, own instance: a link from `account add` chooses a password and signs the browser in; the browser's match and length checks; a server rule shows its reason and the link stays valid; a used, cancelled, unknown or missing link shows only the expired message (issue #45) | — |
| `tests/sign-in/invite.spec.ts` | Flow, not a bug, own instance: an admin creates an invite in Settings and a second browser uses it (capitals accepted, signed in as a member on the Dashboard, the token in no request URL), then the used link shows only the expired message; a taken username and a refused password keep the link valid; the browser's username and password checks; an unknown or missing token; a signed-in browser is offered Sign out first (issue #226) | — |
| `tests/sign-in/settings-account.spec.ts` | Flow, not a bug, own instance: Settings → Account names the account (and "· admin"); Sign out; Change password (success signs the other devices out, wrong current password, a rule's reason, the match check, Back, no session redirects and returns) (issue #45) | — |
| `tests/sign-in/second-factor.spec.ts` | Flow, not a bug, own instance: turning the second factor on (QR code, recovery codes, Copy and Download), new codes, turning it off, the sign-in code step with an app code or a recovery code, a set-password link after which the code is asked, and the admin's list (issue #236) | — |
| `tests/sign-in/instance-section.spec.ts` | Flow, not a bug, own instance: Settings → Instance is for admins only (a member sees no Instance section, no Backup and no update status); Accounts (the own row marked, last seen, password not chosen yet; Make admin and Reset password and Remove ask first, with the password link and Copy; Remove admin at once; the last-admin line); Invites (Create invite with its link and Copy, pending list, Cancel with no confirmation, none pending, a removed creator); the section fits the screen (issue #226) | — |
| `theme-set-before-render.spec.ts` | Flow, not a bug: a stored light or dark theme is on `<html>` before the body is parsed and before React renders, set by the external `/theme.js` (served as JavaScript), not an inline script (the app's bundle is stubbed empty) (issue #230) | — |
| `csp-holds-in-the-app.spec.ts` | Flow, not a bug, binary only (skipped on the Vite dev server, which sends no policy): the Content-Security-Policy holds in the app. The headers are on the page, no `securitypolicyviolation` fires, and the emoji picker opens and an emoji is chosen (issue #230) | — |
| `space-addresses.spec.ts` | Flow, not a bug: a space's pages live under `/s/<slug>/`; an old `/equipments/{id}` bookmark (and `/equipments`, `/history`, `/`) opens its page there with the old address replaced and its query string kept; Space not found with Go to my spaces; the navigation links stay in the space and Settings keeps the last one (issue #234) | — |
| `tests/sign-in/space-addresses.spec.ts` | Flow, not a bug, own instance: two spaces show their own data by address; `/` opens the last space used on the device, or the first listed, and ignores one that is no longer the account's; an equipment's page moves to the equipment's space (also from an old slug) replacing the address; an old bookmark opens the equipment in its own space; an outsider gets Space not found (issue #234) | — |
| `tests/sign-in/spaces-ways-in.spec.ts` | Flow, not a bug, own instance, both projects: an account in no space sees Create your first space at `/` (Create space disabled while the name is empty, the drawing picked shown on the new space's Home header), keeps Log work in both bars (leading to `/`) and reaches Settings on a phone by a gear, and lands on its new Dashboard; Settings → Spaces lists the spaces with their role (first, before Account), links each to its space page and creates a second one from + New space; the switcher shows from two spaces on, opens the same section in the other space (the Dashboard from an equipment), closes on Escape and on a click outside, tells two spaces of one name apart by address, and creates a space from its menu (Cancel with changes asks Leave without saving?, and creates nothing); the New space dialog is the shared form of the new look — Escape, the focus kept inside, changes asked about, a full-screen sheet at 360 px; a refused name shows the server's reason (issues #234, #327); a new space created over a Log work draft closes its form, and staying keeps the draft (issue #345) | — |
| `landing-spaces-unreadable.spec.ts` | `/` said "You are not in any space yet" when `GET /api/spaces` failed and no space was remembered (new device, or right after signing out), inviting a duplicate space: it now says "Could not load your spaces. Try again." (open instance, fresh context, the list answered `500` with `page.route`) (issue #234) | — |
| `spaces-open-instance.spec.ts` | Flow, not a bug: an open instance shows no space switcher and no Spaces section in Settings, and `/s/<slug>/space` and `/space/delete` show Not Found (issue #234) | — |
| `tests/sign-in/space-page.spec.ts` | Flow, not a bug, own instance, both projects: the space page. An owner renames the space (Saved., no warning) and moves its address (warning, the page moves, the old address says Space not found), a taken address says so under the field, a bad one cannot be saved; Make owner and stepping down ask first, Make member on another owner does not, an owner's own row has no Remove; Remove asks in the danger style; the last owner's `409` is shown for Make member and Leave; a member sees text, no menus, gets the space page from the delete page, and leaves after a question; Delete counts the equipments, tasks and interventions, needs the name typed (spaces at either end ignored), Cancel goes back, and deleting opens `/`; Settings → Accounts shows the last-owner `409` (issue #234) | — |
| `tests/sign-in/space-invites.spec.ts` | Flow, not a bug, own instance, both projects: Create invite on the space page (link in a dialog with Copy and the note, once; pending list with creator, date and expiry; Cancel with no confirmation; "No pending invites."), a member sees no Invites; the invite page for an invite into a space (the space's name; a new account lands on the space's Dashboard as a member and the link is used up; I already have an account signs in and joins, wrong credentials say so, Create an account instead switches back; signed in: Join and Not you? Sign out; already a member: Open the space and the invite stays valid; cancelled while the page is open: the expired message); the admin's invite has no sign-in-and-join (issue #234) | — |
| `tests/sign-in/space-isolation.spec.ts` | Flow, not a bug, own instance, both projects: two accounts that each own a space with an equipment, a task and an intervention see only their own rows on the Dashboard, Equipments and History, and the other's addresses (space pages, delete page, an equipment's pages) show Space not found or Equipment not found, never a row (issue #234) | — |
| `intervention-date-same-in-every-timezone.spec.ts` | Flow, not a bug: an intervention logged for 25 June shows 25 June in History and on the task row after a reload, keeps it after an edit saved untouched, and a 12-month task is next due 2027-06-25, under Europe/Paris and America/New_York (issue #72) | — |
| `task-photos.spec.ts` | Flow, not a bug: a photo added to a task on its page shows in its grid and on the equipment page, survives a reload and goes when deleted; the delete modal says the photos go too; the grid has no label of its own on the task page (issues #26, #357) | — |
| `tests/sign-in/report-print.spec.ts` | For an account in two or more spaces, the space switcher's bar printed at the top of the equipment report: in print media, at a portrait page's width, it is hidden (own instance, both projects) (issue #305) | — |
| `detail-header-stale-reading.spec.ts` | The equipment page's hour-meter block did not emphasize a reading more than 7 days old in the warning color (issue #308, block of #322) | — |
| `tests/sign-in/code-step.spec.ts` | The code step, on the sign-in and invite pages (own instance, both projects): an expired one went back to the password with no message; the field let a phone capitalise and correct a recovery code, and the invite's step said nothing of recovery codes (issue #306) | — |
| `tests/sign-in/signed-out-save.spec.ts` | A save after the session had ended loaded the sign-in page, or left the page on "Saving..." for good, and what was typed was lost; a session ended during Log work's photos did the same (own instance, both projects) (issue #349) | — |
| `photo-grid.spec.ts` | Flow, not a bug: the photo grid of an intervention, on its past-work page since #324 slice 3 (doc/gui/photos.md, "Photo grid") — thumbnails from the server's medium copies, several photos chosen at once with their progress, and each refusal with its reason under the grid while the others of the same choice are still added (issue #320) | — |
| `photo-viewer.spec.ts` | Flow, not a bug: the photo viewer (doc/gui/photos.md, "Viewer") — full screen on a dark background with the original photo, its position ("2 of 5"), Previous and Next, the arrow keys, Escape and Close, a double click to zoom, and its ⋯ menu: Use as main photo, Download and Delete photo; an intervention's photos live on its past-work page since #324 slice 3; it pushes one history entry (Back leaves the page after closing), takes the focus and keeps Tab inside, its delete confirmation is the shared confirm (Keep it focused, Escape keeps, a failed delete shows its reason in it, Back closes both), and its message stays clear of Previous and Next (issue #320) | — |
| `document-rows.spec.ts` | Flow, not a bug: what tapping a document's row does (doc/gui/photos.md, "Documents") — a PDF opens in the browser in a new tab (?view=1, served inline), an image opens in the viewer, any other file downloads — and Open on the right shows for what opens only, since #357 (issue #320) | — |
| `mobile-photo-viewer.spec.ts` | Flow, not a bug: the photo viewer on a phone (doc/gui/photos.md, "Viewer") — a swipe goes through the grid's photos, Back closes the viewer, and a drag on a zoomed photo pans it instead of changing the photo (issue #320) | — |
| `task-page.spec.ts` | Flow, not a bug: the task page (doc/gui/tasks.md, "Task page") — its name and timing in the long form, what to do with its line breaks and web addresses as links, the facts, the equipment's documents (their row's ⋯ holds Download since #357) and its logged jobs, Back, Edit, ⋯ with Delete, and Log work, a link to the Log work screen with the task ticked since #323; a task gone says Not here any more, and an address that names another space moves to the task's space, replacing the address (issue #321) | — |
| `task-form.spec.ts` | Flow, not a bug: the task form (doc/gui/tasks.md, "Task form") — a new task's title "New task in the program" and its line from the manual, the kind choice "When is it due?", the wording of its fields, and saving a new task, which opens its page (issue #321) | — |
| `task-set-aside.spec.ts` | Flow, not a bug: Set aside on the task page (doc/gui/tasks.md, "Set aside") — the form and its wording, the note with Bring back and Change, in its reason's color with its buttons on the page color since #357, Undo, and the Can't do yet page with its sections and rows; Log work stays a link on an out-of-service task's page since #323 (issue #321) | — |
| `task-give-dates.spec.ts` | Flow, not a bug: Give the missing dates on the task page (doc/gui/tasks.md, "Give the missing dates") — the Give a date / Give the reading button of an incomplete task, the form's fields per what the task lacks, the Starting point intervention, a partial give that leaves the task incomplete, and a refused value that keeps the form open (issue #321); the form opened from Home with all of the space's tasks belongs to the Home issue (#325) | — |
| `equipment-card-lines.spec.ts` | Flow, not a bug: the Equipment list of the new look (doc/gui/equipments.md, "Card", "Section header", "Out of service") — the one line of a card in every case of the spec's table, the set-aside lines, the worst line of a section header even collapsed, the card's photo or emoji, and Show out of service with its dimmed card, remembered per browser (issue #322) | — |
| `equipment-page-parts.spec.ts` | Flow, not a bug: the equipment page of the new look (doc/gui/equipments.md, "Equipment page"; doc/gui/tasks.md, "Task row"; doc/gui/photos.md, "Photo grid") — everything about the equipment on one page with no tabs, the nine parts in one column on a phone and two on a computer, the maintenance program and its task rows, the hour-meter block, the photo grid, Done before and About, and the old tab addresses opening the page at their part, the address unchanged; Done before's Log work links to the Log work screen on the equipment's tasks since #323, and its rows are the History page's rows, opening the past-work page, since #356 slice 3 (issue #322) | — |
| `equipment-photo.spec.ts` | Flow, not a bug: the photos of an equipment (doc/gui/photos.md, "Equipment photos"; doc/gui/equipments.md, "Equipment page" parts 1 and 6, "Flow: Add or edit an equipment") — the emoji without a main photo, Add its photo on the page and in the edit form, Change and Show the icon instead there (nothing deleted), the grid with its Main label, its order and Add a photo, and the viewer of the Photos part with Use as main photo (a job's photo is copied: deleting the original changes nothing), Stop using as main photo and Delete photo from where the photo comes from (issues #322, #365) | — |
| `equipment-page-menu.spec.ts` | Flow, not a bug: the equipment page's top bar of the new look (doc/gui/equipments.md, "Equipment page"; doc/gui/tasks.md, "Export tasks") — Edit, and the ⋯ menu with Edit, Report, Export tasks, Correct the reading, Hour meter replaced and Delete equipment, each only when it applies: Report and Export tasks only while the equipment has tasks, the hour-meter actions only when it tracks hours, Correct the reading only when it has a reading (issue #322) | — |
| `equipment-new-look.spec.ts` | Review of #322: the equipment screens' look against the approved prototype (doc/gui/design.md, "Look" and "Common parts") — the page top bar on the edit, delete and hours pages instead of a "← Back" link; on the equipment page, round mint buttons, no underlined button-links, the hour-meter block mint, the name close to its notes, no browser-blue links; on the list, a round mint Add and the group menu a round icon button | — |
| `log-work-step-1.spec.ts` | Flow, not a bug: Log work's step 1, choose the jobs (doc/gui/interventions.md, "Step 1: choose the jobs") — the tasks by section in urgency order, each with its timing text on the right of the row since #357, with the out-of-service ones folded, the filter that never unticks, the one-off repair and its equipment, the count on the Continue button, and the three ways in, an equipment way in selecting by id (its tasks only, its section unfolded, the one-off's On preset to it); a failed load says so with Try again, and a later success clears it (issue #323) | — |
| `log-work-step-2.spec.ts` | Flow, not a bug: Log work's step 2, details (doc/gui/interventions.md, "Step 2: details") — the jobs each with its equipment, Add or remove jobs losing nothing, the date and its refusal, one hour-meter field per equipment with the spec's hints and warning, the new expiry dates, a comment per job and one for all, place and done by, the Save button's disabled rule, and the whole form locked while a save runs; a step change goes to the top of the page and focuses the step's title; saving belongs to the next slices (issue #323) | — |
| `log-work-save.spec.ts` | Flow, not a bug: Log work's save (doc/gui/interventions.md, "Saving"; doc/data-model.md, "Logging several jobs") — the jobs saved together or none, a refusal shown under the job concerned with everything kept as typed, then the photos sent once each and copied to the other jobs, a failed photo that does not undo the jobs, with Try again, a save with no answer from the server saying to check the history before saving again, and a refusal under a job off-screen at Save scrolling to it; the result's next dates and Undo are pinned by `log-work-result.spec.ts` (issue #323) | — |
| `log-work-result.spec.ts` | Flow, not a bug: Log work's result and Undo (doc/gui/interventions.md, "The result" and "Undo"; doc/data-model.md, "Logging several jobs") — the result dialog's lines, each task with its next date or how late it still is, a one-off repair in the history, Done back to the page Log work was opened from, and Undo: the jobs and their photos taken back, what they changed put back, step 2 with everything as typed, refused with its words when something changed since, Undo, Done and Try again waiting while a retry or an undo runs, and the dialog taking the focus with Escape answering Done (issue #323) | — |
| `log-work-leave.spec.ts` | Flow, not a bug: leaving Log work with something filled in asks first (doc/gui/interventions.md, "Saving") — a navigation link gets "Leave without saving?" with Keep editing and Leave, Back and reload get the browser's own asking, a save running counts as filled in, the result dialog open asks nothing, and leaving with nothing filled in asks nothing (issue #323) | — |
| `past-work-page.spec.ts` | Flow, not a bug: the past-work page `/s/:slug/history/:id` (doc/gui/history.md, "Past-work page") — what was done and its Done on line, the comment with its line breaks, the photos under the plain title Photos, with Add a photo (#357), the facts each only when it has a value, Open the task and Open the equipment, Back to the page it was opened from, History otherwise, a job that is gone, and no title cut at 360 px; a History row and a task page's done row open it. Edit and Delete on the page are pinned by `past-work-edit-delete.spec.ts` (issue #324) | — |
| `past-work-edit-delete.spec.ts` | Flow, not a bug: editing and deleting past work from its page (doc/gui/history.md, "Past-work page"; doc/gui/interventions.md, "Edit past work", "Delete past work", "Reading in doubt", "Hour-meter replacement mode", "Which counter is the reading on?") — Edit and the ⋯ menu on the page, the form's What was done as text with Change to pick again, the reading field labelled Hour meter, the New expiry date, an hour-meter replacement's fixed equipment, the delete and the questions on the reading it leaves; a History row carries no button (issue #324) | — |
| `edit-without-hour-meter-keeps-reading.spec.ts` | Bug: editing a job whose equipment no longer tracks hours erased its stored reading — the Hour meter field is hidden then, and the save sent no reading, which the PUT stores as none (issue #324) | — |
| `edit-change-equipment-restores-reading.spec.ts` | Bug: on an edit, Change to another equipment and back left the equipment's current reading in the Hour meter field instead of the job's stored one, and the step-2 hint was missing when the field holds today's reading on a past date (issue #324) | — |
| `past-work-form-dialog.spec.ts` | Review of #324: the edit form is the shared form of the new look (doc/gui/design.md, "Common parts") — a click outside with changes asks "Leave without saving?" instead of dropping them, Escape closes a clean form, the dialog takes the focus, and at 360 px it is a full-screen sheet with Save in view (issue #324) | — |
| `past-work-delete-confirm.spec.ts` | Review of #324: the delete confirm is the shared confirm (doc/gui/design.md, "Common parts") — Keep it focused, Escape and a click outside keep the job — and the messages show: "Saved." after an edit, "Job deleted." on the page Back leads to after a delete (issue #324) | — |
| `past-work-load-retry.spec.ts` | Review of #324: the past-work page never cleared its loadError — Try again kept the error after a reload that succeeded, and a failed reload hid the question on the reading behind the error screen for good (issue #324) | — |
| `home-do-next.spec.ts` | Flow, not a bug: Home's header drawing and Do next (doc/gui/dashboard.md, "Header" and "Do next"; doc/spaces.md, "Drawing") — the space's drawing on the deep background, the overdue tasks not set aside as cards in urgency order, the rest unfolded as rows, Log work and Set aside on a card, and the texts when no task is late (issue #325, slice 1) | — |
| `home-may-be-overdue.spec.ts` | Flow, not a bug: Home's Tasks that may be overdue block (doc/gui/dashboard.md, "Tasks that may be overdue"; doc/gui/tasks.md, "Give the missing dates") — the incomplete tasks, set aside included, the first two as links with their equipment and "and N more", what is missing over all of them, the Give a date / Give dates / Give the reading button, and one form for all of them, a given date saving without a page reload, Cancel after a partly refused save saying what was saved and reloading (issue #325, slice 2) | — |
| `home-hour-meters.spec.ts` | Flow, not a bug: the reminder of Home's Hour meters block and its one form for all the meters (doc/gui/dashboard.md, "Hour meters") — the line at the top of the section with Read it / Read them, a secondary button, Update beside the title when nothing is due, and the Read the hour meters form: one field per meter prefilled with the current reading, the meters due first (no reading yet, then the oldest reading) the rows not unfolded included, each reading saved on its own, a refused one kept open with its reason, an emptied field not saved, Escape after typing asking Leave without saving?, Cancel after a partly refused save saying what was saved and reloading, and the message with "N more overdue." when the new readings made tasks overdue (issue #355, slice 3) | — |
| `home-coming-up.spec.ts` | Flow, not a bug: Home's Coming up timeline (doc/gui/dashboard.md, "Coming up") — the lines by date with their dots, a set-aside task by its return date, the late tasks with their bars checked on a computer and hidden on a phone until chosen, the period and late choices remembered per browser, no task counted in hours listed under the timeline since #355 slice 4, the list of the same lines for screen readers, and more than fifty tasks (issue #325, slice 4) | — |
| `home-cant-do-yet-equipment.spec.ts` | Flow, not a bug: Home's Can't do yet tiles, Equipment section and empty space (doc/gui/dashboard.md, "Can't do yet", "Equipment" and "Empty space") — one tile per reason that has tasks, each opening the Can't do yet page, the equipments in service with the worst status first then by name as cards (5 on a computer, 4 on a phone) under a "See all N" link, and the four sections' own lines when the space has no equipment yet or no task yet (issue #325, slice 5) | — |
| `home-load-retry.spec.ts` | Review of #325: a failed load on Home showed only "Failed to load data" with no Try again, and a later success never cleared the error — it is LoadFailed now, and a retry that succeeds clears it (issue #325) | — |
| `mobile-home-header-lines.spec.ts` | Review of #325, `mobile` project only: at 360 px Home's overdue count stays beside the Do next title and Coming up's period picker beside the Late tasks checkbox, as the approved prototype has them, and nothing scrolls sideways (issue #325) | — |
| `search-page.spec.ts` | Flow, not a bug: the Search page `/s/:slug/search` (doc/gui/search.md) — the words in the address so Back returns to the same results, typing "helice" finding "Hélice" with the matched words highlighted, the results by kind in order with each row's equipment, timing text or date, a document row opening as from its equipment, Show all on a section over twenty rows, and the empty and failed states (issue #326, slice 1). Review of #326: the words in the address showing a loading state until the first answer lands, the field capping the typing at the API's 100 characters and drawn white with 14 px corners, a failed Show all keeping the results, Show all ignored while a newer search is pending, Back from a task, an equipment and a past-work result naming Search and returning to the results, a row whose name matched showing it once highlighted in the title, and a late Show all answer not mixing its rows into a newer search's results | — |
| `top-bar-search.spec.ts` | Flow, not a bug: the search box of the top bar (doc/gui/search.md, "Where it is"; doc/gui/navigation.md) — the results in a panel under the box while typing without leaving the page, one character not searching yet, Enter opening the results on the Search page (Back from a result returning to them) and doing nothing below two characters, the `/` key moving the focus to the box except in a field, and a superseded search aborted, so its late answer never replaces the newer results (issue #326, slice 2). Review of #326: `/` ignored while a dialog is open, a mousedown in the panel keeping the focus in the box, the box capping the typing at the API's 100 characters, the box filling the bar between the links and Log work with its placeholder not cut, Show all N in the panel linking to the Search page, and the failed panel's Try again button | — |
| `tour.spec.ts` | Flow, not a bug: the tour of Home (doc/gui/dashboard.md, "Tour") — six steps over the real screen, each lighting the part it points at with a card next to it, Next, Back and Skip, Escape skipping, "N of 6" saying where it is, the first visit of a browser opening it and ending or skipping marking it as seen, Settings → Show the tour playing it again, an empty space pointing the steps at their sections, never opening over another dialog (the switcher's New space one included), a resize only re-placing the hole and the card, without scrolling back or refocusing Next, a step whose part is not on the screen being left out, and, in a short window, the card sitting beside the lit part when neither above nor below fits (review of #327); the bottom tabs on a phone: `mobile-tour.spec.ts` (issue #327, slice 1) | — |
| `form-locked-while-saving.spec.ts` | A form could be edited and closed while it saved: what was typed after Save was lost, and Leave did not stop the save; a saved form stayed on "Saving..." when the user then stayed on the page for something else (issue #345) | — |
| `form-leave-guard.spec.ts` | The browser's Back, a reload and a link inside a form left a form with changes without asking (issue #346) | — |
| `lost-answer-says-so.spec.ts` | A save whose answer was lost, or replaced by a proxy's page, only said it failed, so saving again did it twice (issue #342) | — |
| `photo-lost-answer.spec.ts` | A photo or a document stored while its answer was lost was reported as a failure: Try again on Log work stored it twice, and the grid and the documents did not show it; a refused photo of Log work gave no reason (issue #343) | — |
| `photos-not-stored-leave.spec.ts` | Photos not stored yet were dropped without asking: from Log work's result with missing photos, during an upload of a photo or a document, and by Save on Edit equipment; the question over the photo viewer left it the keys (issue #344) | — |
| `refused-values-still-ask.spec.ts` | Give the missing dates and Read the hour meters dropped typed values without a word: a refused value was taken as the form's starting point, so closing asked nothing, and At how many hours without its Last done was dropped by a save (issue #347) | — |
| `equipment-edit-keeps-input.spec.ts` | Edit equipment lost what was typed: after a failed save, clearing the name replaced the form with the error, and Cancel, links, Back and reload left the changed page without asking (issue #348) | — |
| `form-back-after-save.spec.ts` | Back to a page left by a save or by Leave showed it as it was left: a form locked on "Saving...", or "Leave without saving?" still open. Runs with the back/forward cache on, in full Chromium (issue #345) | — |
| `reading-changed-elsewhere.spec.ts` | A form left open put back an hour-meter reading corrected elsewhere: its untouched field sent the reading it had prefilled. Log work, Update hours, Read the hour meters, an hour-meter replacement and past work moved to another equipment now read it again before saving (issue #352) | — |
| `photo-copy-sizes.spec.ts` | Photos were blurry: every screen asked for the 200 px copy of a photo. Cards, photo grids and the top of the equipment page now ask for the 1000 px one, rows and the edit form's thumbnail keep the 200 px one, and the viewer keeps the original (issue #356, slice 1) | — |
| `photo-crop-centred.spec.ts` | Photos were cropped from the top: on Do next cards, wide equipment cards and the top of the equipment page the frame showed the top of the photo instead of its centre. The image's box now equals its frame's, and the emoji stays centred (issue #356, slice 2) | — |
| `history-row-date-right-aligned.spec.ts` | On a computer the date of a History row and of a Done before row was left-aligned in its column, ending well before the row's right edge; it now ends at the right edge of the row, as the spec puts it (issue #356) | — |
| `history-row-pictures-52px.spec.ts` | The picture and check tile of a History row and of a Done before row were 40 px square, where the approved prototype and the app's other list rows are 52 px; they are 52 px now (issue #356) | — |
| `home-do-next-picture-height.spec.ts` | On a computer Home's Do next card pictures were 120 px high (the card frame's fallback), where the approved prototype draws them 150 px; they are 150 px now (issue #356) | — |
| `home-hour-meters-rows.spec.ts` | Flow, not a bug: the rows of Home's Hour meters block (doc/gui/dashboard.md, "Hour meters") — every equipment in service that tracks hours, the fewest hours left first, its reading with its age, the bar of its next work with the hours used and left in text beside it, the task's name and "and N more within 10 h", the count overdue by hours, no bar where no task has hours left, the first three rows and See N more, and the rows' small photo copy (issue #355, slice 2) | — |
| `mobile-task-and-log.spec.ts` | Flow, not a bug, `mobile` project only: the task page and Log work's step 1 on a phone against the approved prototype — a set-aside task page is the full width of the screen even with short texts, and a task's timing text sits on the right of its row in step 1 (issue #357, slice 4) | — |
| `log-work-upload-key.spec.ts` | Flow, not a bug: Try again in Log work tells the photos apart by the upload key the browser made when each was chosen, not by downloading the stored bytes — two photos of the same bytes both reach every job, one answer lost (issue #363, slice 1) | — |
| `log-work-heic-preview.spec.ts` | Flow, not a bug: a chosen photo the browser cannot display shows a tile with its name, and Try again after a lost answer stores it once, as the JPEG the server made (issue #363) | — |
| `history-against-prototype.spec.ts` | Against the approved prototype, on a computer the History page's equipment filter sat higher than From and To, and its own "+ Log work" was a second coral button beside the navigation's; the three fields sit aligned and the page's button is secondary (issue #357, slice 5). Review: the filter was 37 px against the date fields' 43 px — all three are at least the prototype's 48 px now and sit within 2 px of each other (issue #357, review) | — |
| `mobile-history-row.spec.ts` | On a phone a History row's check mark sat off centre in its tile (the inline SVG's baseline gap); it is centred now, and the row's date ends at the right edge (issue #357, slice 5) | — |
| `mobile-page-margins.spec.ts` | On a phone, pages other than Home had 32 px side margins where Home keeps the prototype's 20 px; every page keeps 20 px now (issue #357, slice 5) | — |
| `section-titles.spec.ts` | The section titles "What to do", "Documents" and "Done N times" of the task page, "Photos" and "About" of the equipment page and the past-work page's "Photos" matched no h2 rule and kept the browser's 24 px and ~20 px margins; they take the 21 px of the spec, tight above their content (issue #357, review). Review: the equipment page's headed parts (Maintenance program, Documents, Done before) kept the browser's 24 px too; they take the 21 px as well, their head's margins kept (issue #357, review) | — |
| `mobile-cant-do-yet-tiles.spec.ts` | At 360 px the three Can't do yet tiles on Home broke "professional" mid-word (13 px of side padding left 74 px of room for a 77 px word); on a phone the padding gives way to the label (issue #357, review) | — |
| `page-top-bar.spec.ts` | Against the approved prototype, on the task and equipment pages the top bar sat about 16 px lower and Back was indented about 8 px past the page margin, on a phone and on a computer; the bar now sits at the prototype's net 8 px / 14 px from the top of main with Back 10 px left of the title, which stays put (issue #357, review) | — |
| `mobile-group-header.spec.ts` | On a phone a group header of the Equipment list broke even for a short name — the status line forced onto a row of its own and the ⋯ floating between the two rows; a short name now keeps name, count, status and ⋯ on one row, and a long name still wraps its status line under it, with the ⋯ on the first row (issue #357, review) | — |
| `form-fields-against-prototype.spec.ts` | Against the approved prototype, the fields of History and Log work were tinted, with 8 px corners and 13 px labels, where the prototype draws them white with 14 px corners, 15 px semibold labels and 16 px text, and on a phone Log work's "One-off repair" and "On" stacked instead of side by side; the fields take the prototype's look and the pair stays side by side on a phone (issue #357, review) | — |
| `status-text-weight.spec.ts` | Against the approved prototype, the status texts ("32 h over", "1 overdue", "15 days late") were regular weight where the prototype sets them semibold (its .late rule); they take the 600 weight now (issue #357, review) | — |
| `home-set-aside-button.spec.ts` | Against the approved prototype, Home's Do next cards drew Set aside as a tinted button where the prototype draws it text-only (its .b.t rule); it is the app's text button now (issue #357, review) | — |
| `equipment-report-icon.spec.ts` | Against the approved prototype, the equipment page's Report button lacked the printer icon the prototype draws before its label; it carries the icon now, aria-hidden so the link's name stays "Report" (issue #357, review) | — |
| `mobile-prototype-spacing.spec.ts` | `mobile` project only: against the approved prototype, Home's Do next and Can't do yet subtitles sat 4 px under their titles (the prototype gives them no margin), the equipment page's parts kept no gap between their head and first row (the prototype's section gap is 12 px) and Settings' first section sat 8 px under the page title (the prototype's column gap is 24 px); the three gaps now match the prototype (issue #357, review) | — |
| `search-row-photo-small-copy.spec.ts` | A search result row loaded its photo at the original address, full size, instead of asking for the small copy the file storage spec gives rows (issue #361) | — |
| `past-work-photo-count.spec.ts` | Flow, not a bug: the number of photos on a job's picture in the rows of past work — Done N times on the task page, Done before on the equipment page and History, which stay identical: a pill over the bottom right corner of the 52 px picture from 2 photos up, nothing at 1 photo or none, and the row's name says "N photos" for screen readers (issue #361, answer 4) | — |
| `task-done-row-comment-or-place.spec.ts` | Flow, not a bug: the line under the date of a Done N times row on the task page — the comment, else the place, else "No comment"; only here, the past-work page keeping "No comment." and Done before and History not changing (issue #361, answer 5) | — |
| `top-bar-alignment.spec.ts` | On a computer the top bar's first item sat 14 px right of the page's margin, its own inner padding, so its text did not start where the page's content starts; it moves 14 px left now, its active background extending past the margin, and with two spaces or more the switcher comes first and nothing moves (issue #361, answer 9) | — |
| `locale-activation-regression-387.spec.ts` | Translation functions threw "without setting a locale" because no locale was activated at start; the title is translated with a saved French choice and in English by default (issue #387) | — |
| `first-visit-language.spec.ts` | Flow, not a bug: a first visit follows the browser in English, French and Spanish and saves nothing, a saved choice wins over the browser, and only the language in use is downloaded, another when it is chosen (issue #397) | — |
| `language-settings.spec.ts` | Flow, not a bug: a language chosen in Settings applies at once, without a reload, stays after one, and Automatic clears it (issue #397) | — |
| `region-settings.spec.ts` | Flow, not a bug: a region chosen in Settings applies at once and stays, Automatic clears it, the regions are named and ordered in the language in use, a code outside the table is not applied, and a region without number data does not take the machine's formats (issue #397) | — |
| `mobile-region-settings.spec.ts` | Flow, not a bug, `mobile` project only: the Region field fits the page with the longest region name, in the three languages (issue #397) | — |
| `tests/sign-in/first-visit-language.spec.ts` | Flow, not a bug, own instance, both projects: the invite, set-password and sign-in pages, code step included, follow a French or Spanish browser and save nothing (issue #397) | — |
| `tests/sign-in/language-settings.spec.ts` | Flow, not a bug, own instance, both projects: the language follows the account to a fresh browser, Automatic clears it and keeps the region, an unreachable account leaves it in the browser with "Saved on this device only.", and a choice made before the session answers is not undone (issue #397) | — |
| `tests/sign-in/region-settings.spec.ts` | Flow, not a bug, own instance, both projects: the same for the region: it follows the account, Automatic keeps the language, an unreachable account, and a choice made before the session answers (issue #397) | — |
| `tests/sign-in/locale-precedence.spec.ts` | Flow, not a bug, own instance, both projects: the account's language and region win over the browser's saved choice and are copied to it, each one apart, an account with no choice follows the browser, the first paint uses the browser's copy, and the copy stays after signing out (issues #390, #397) | — |
| `equipment-photo-chooser.spec.ts` | Flow, not a bug: the chooser "Choose the main photo" (doc/gui/photos.md, "The chooser"), opened by Add its photo on the equipment page and in the edit form and by Change there — the grid's photos, one tap choosing (a job's photo is copied), Upload a new one, a refusal kept in the dialog (issue #365) | — |
| `equipment-photo-arrange.spec.ts` | Flow, not a bug: Arrange beside the title Photos (doc/gui/photos.md, "Order of the photos") — offered from 2 photos of its own, Move up, Move down, the arrow keys and dragging, Save, the refusal when the photos have changed, closing with changes (issue #365) | — |

## Flow map

Every flow of `doc/gui/` and the specs that check it. *Uncovered* says why no
spec does. A `test.fixme` is a spec the app fails today: the issue it points to
is the bug.

### Navigation (`doc/gui/navigation.md`)

| Flow | Spec |
|---|---|
| `/` lands on the Dashboard | `navigation.spec.ts` |
| `/` opens a space's Dashboard, the address becoming `/s/<slug>/`: the last space used on the device or the first listed | `space-addresses.spec.ts`, `tests/sign-in/space-addresses.spec.ts` |
| `/` says "Could not load your spaces. Try again." when the list cannot be read and no space is remembered, not that the account has none | `landing-spaces-unreadable.spec.ts` |
| A space's pages live under `/s/<slug>/`; the navigation links stay in the space; Settings keeps the last one | `space-addresses.spec.ts`, `tests/sign-in/space-addresses.spec.ts` |
| An equipment's pages move to the equipment's space, replacing the address | `tests/sign-in/space-addresses.spec.ts` |
| Addresses from before v2.1.0 open their page under `/s/<slug>/` | `space-addresses.spec.ts`, `tests/sign-in/space-addresses.spec.ts` |
| Space not found | `space-addresses.spec.ts`, `tests/sign-in/space-addresses.spec.ts` |
| Desktop top navbar: the four sections, the active one highlighted, the app name goes to the Dashboard | `navigation.spec.ts` |
| Top bar, on a computer: the first item's text starts where the page's content starts, its active background extending past the margin; with two spaces or more the switcher comes first and nothing moves | `top-bar-alignment.spec.ts` (issue #361, answer 9) |
| French and Spanish on a phone: nothing cut off or overflowing on the main screens | `mobile-french.spec.ts` (issues #395, #396) |
| Mobile bottom tab bar: five tabs with icon and label, active one highlighted, fixed to the bottom | `navigation.spec.ts` (`mobile` project), `mobile-tab-bar.spec.ts` |
| Tablet portrait: the bottom tab bar; tablet landscape: the top navbar | `mobile-tab-bar.spec.ts` (issue #174) |
| Theme follows the system by default | `settings.spec.ts` |
| The space switcher: from two spaces on, the same section in the other space, Space settings, + New space; none on an open instance | `tests/sign-in/spaces-ways-in.spec.ts`, `spaces-open-instance.spec.ts` |
| Page title of each screen | `navigation.spec.ts` (Dashboard), `equipment-page-title.spec.ts` (equipment) |

### Dashboard (`doc/gui/dashboard.md`)

| Flow | Spec |
|---|---|
| Header: the space's name, today's date and its drawing | `home-do-next.spec.ts` |
| Do next: the overdue tasks not set aside in urgency order, the first three as cards, the rest unfolded as rows, Log work and Set aside on a card | `home-do-next.spec.ts`, `tasks-ordered-by-urgency.spec.ts`, `dashboard-refreshes-with-other-due-tasks.spec.ts`, `mark-done-modal-stays-open.spec.ts` |
| Tasks that may be overdue: the incomplete tasks, set aside included, the first two as links with their equipment, what is missing over all of them, and one form for all of them | `home-may-be-overdue.spec.ts`, `incomplete-equipment.spec.ts` |
| Hour meters: the reminder line naming the meters due for a reading — a no-reading one first, then the oldest reading, unless the block above covers it — with Read it / Read them, and Update beside the title when nothing is due | `home-hour-meters.spec.ts`, `equipment-update-hours.spec.ts`, `decommissioned-equipment.spec.ts` |
| Hour meters: the Read the hour meters form, each reading saved on its own, a refused one kept open with its reason, an emptied field not saved, a confirmed reading out of the reminder at once, and the message with "N more overdue." when the new readings made tasks overdue | `home-hour-meters.spec.ts`, `freshness-reminder-dismiss-immediate.spec.ts`, `dashboard-no-same-hours-without-reading.spec.ts` |
| Hour meters: the rows of every equipment in service that tracks hours, the fewest hours left first, the reading with its age, the bar of the next work with the hours used and left in text beside it, the first three rows and See N more | `home-hour-meters-rows.spec.ts` |
| Coming up: the lines by date with their dots, a set-aside task by its return date, the late tasks with their bars when shown, and the list of the same lines for screen readers | `home-coming-up.spec.ts` |
| Coming up: the period and late choices remembered per browser, the late tasks checked on a computer and unchecked on a phone until chosen, and no task counted in hours listed under the timeline — they show under Hour meters | `home-coming-up.spec.ts` |
| Flow: Update an hour-meter from Home's Hour meters block | `equipment-update-hours.spec.ts` |
| The due status counts from the device's date | `due-status-uses-local-today.spec.ts` |
| Can't do yet: one tile per reason that has tasks, each opening the Can't do yet page | `home-cant-do-yet-equipment.spec.ts` |
| Equipment: the in-service equipments worst status first then by name, as cards under See all N, 5 on a computer and 4 on a phone | `home-cant-do-yet-equipment.spec.ts` |
| Timing text | `overdue-hours-shows-hours-not-future-date.spec.ts`, `expiry-task-happy-path.spec.ts` |
| Flow: Log work from a Do next card opens the Log work screen with the task ticked | `done-opens-full-form-prefilled.spec.ts`, `dashboard-done-defaults-to-local-date.spec.ts`, `dashboard-done-error-shows-reason.spec.ts`, `dashboard-refreshes-with-other-due-tasks.spec.ts` |
| Flow: Jump to an equipment | `equipment-list-and-detail.spec.ts` |
| Decommissioned equipment never on the Dashboard | `decommissioned-equipment.spec.ts` |
| Empty space: no equipment yet or no task yet, the four sections staying with their line and Add your first equipment or Add a task | `empty-states.spec.ts`, `home-cant-do-yet-equipment.spec.ts` |
| Tour: six steps over the real screen with the part lit, Next, Back, Skip and Escape, the first visit opening it and ending or skipping marking it seen, Settings → Show the tour replaying it, an empty space pointing at the sections, and the bottom tabs on a phone | `tour.spec.ts`, `mobile-tour.spec.ts` |

### Equipments (`doc/gui/equipments.md`)

| Flow | Spec |
|---|---|
| List: the equipment with no group first, then the groups, each alphabetical ignoring case; a group a plain section, no box, its name at section-title size, cards as wide as the top-level ones | `equipment-groups.spec.ts` |
| Section header: count, worst line, collapse remembered per browser, empty group | `equipment-groups.spec.ts`, `equipment-card-lines.spec.ts` |
| Section header: "All the equipment of this group is out of service." | Uncovered: a corner of the out-of-service filter, whose main path `decommissioned-equipment.spec.ts` covers |
| Card: photo or emoji, name, and the one line on how it stands | `equipment-card-lines.spec.ts`, `equipment-list-and-detail.spec.ts`, `equipments-most-urgent-task-across-triggers.spec.ts`, `equipments-overdue-hours-shows-hours-not-today.spec.ts` |
| Clicking a card opens the equipment page | `equipment-list-and-detail.spec.ts` |
| Incomplete equipment: No reading yet on the card and in the hour-meter block, May be overdue on the program row, Not given with Give the date in About | `incomplete-equipment.spec.ts` |
| Show out of service, dimmed cards | `decommissioned-equipment.spec.ts`, `equipment-card-lines.spec.ts` |
| Show out of service remembered per browser | `equipment-card-lines.spec.ts` |
| Add beside the title, on a computer and a phone | `equipment-create-and-decommission.spec.ts`, `equipment-groups.spec.ts`, `mobile-layout.spec.ts` |
| Scrolled to the end, the tab bar leaves the last card uncovered | `mobile-layout.spec.ts` |
| Empty state: no equipment and no group | `empty-states.spec.ts` |
| Empty state: every equipment out of service: "No equipment in service.", with Show out of service | `empty-states.spec.ts` |
| Page: everything on one page, no tabs — the nine parts, one column on a phone, two on a computer; the old tab addresses open the page at their part | `equipment-page-parts.spec.ts` |
| Top bar and hour-meter block: Edit and the ⋯ menu (Edit, Report, Export tasks, Correct the reading, Hour meter replaced, Delete equipment), the reading with Update or Enter the reading | `equipment-page-menu.spec.ts`, `equipment-groups.spec.ts`, `decommissioned-equipment.spec.ts`, `equipment-update-hours.spec.ts`, `equipment-correct-reading.spec.ts`, `equipment-delete.spec.ts`, `hour-meter-replacement.spec.ts`; an old reading emphasized: `detail-header-stale-reading.spec.ts` |
| The old tab addresses (…/history, …/documents, …/info) open the page at their part, the address unchanged | `equipment-page-parts.spec.ts`, `equipment-list-and-detail.spec.ts` |
| Documents part: list, upload, download, delete | `equipment-documents.spec.ts` |
| Documents part: refused upload, missing file | `equipment-upload-error-shows-reason.spec.ts`, `missing-file-says-so.spec.ts` |
| Documents: tapping a row opens a PDF in the browser, an image in the viewer, any other file downloaded | `document-rows.spec.ts` |
| Equipment photos: the emoji without a main photo; Add its photo on the page and in the edit form; Change and Show the icon instead there, each saved at once; the grid's Main label, order and Add a photo; Use as main photo, Stop using as main photo and Delete photo in the viewer of the Photos part; the chooser of the main photo; Arrange | `equipment-photo.spec.ts`, `equipment-photo-chooser.spec.ts`, `equipment-photo-arrange.spec.ts` |
| Flow: Add an equipment (with an hour-meter) | `equipment-create-and-decommission.spec.ts`, `equipment-hours-error-shows-reason.spec.ts` |
| Picking an emoji in the icon picker | `csp-holds-in-the-app.spec.ts` (binary only); Reset is also covered by `equipment-groups.spec.ts` and `group-rename.spec.ts` |
| The Group picker: No group, the groups by name, + New group last | `group-picker.spec.ts` |
| The Group picker: "+ New group" creates the group at once and selects it; it stays if the form is cancelled | `equipment-groups.spec.ts` |
| The Group picker: a name another group has is refused | `group-picker.spec.ts` |
| The Group picker: Cancel puts the picker back to its previous value | `group-picker.spec.ts` |
| The Group picker: picking an existing group while the inline form is open closes it and selects it | `group-picker.spec.ts` |
| Flow: Decommission an equipment, its date limits, back in service | `decommissioned-equipment.spec.ts`, `equipment-create-and-decommission.spec.ts` |
| Flow: Update hour-meter | `equipment-update-hours.spec.ts`, `equipment-hours-error-shows-reason.spec.ts` |
| Flow: Correct the reading, `?hours=` prefill | `equipment-correct-reading.spec.ts`, `delete-intervention-asks-about-reading.spec.ts` |
| Flow: Toggle hour-meter: turning it on | `equipment-edit-keeps-hour-meter.spec.ts`, `confirm-tracks-modal-no-loop.spec.ts`, `confirm-tracks-modal-only-on-toggle.spec.ts`, `hour-meter-toggle.spec.ts` |
| Flow: Toggle hour-meter: turning it off warns about the tasks with an hours interval, saves once confirmed, Cancel keeps it on | `hour-meter-toggle.spec.ts` |
| Editing an equipment leaves its reading alone | `equipment-edit-keeps-hour-meter.spec.ts` |
| Flow: Change the icon | `equipment-groups.spec.ts` |
| Flow: Delete an equipment | `equipment-delete.spec.ts` |
| Flow: Manage a group: Rename, Change icon | `group-rename.spec.ts` |
| Flow: Manage a group: Delete | `equipment-groups.spec.ts` |
| Commissioning date shown as picked | `commissioning-date-no-off-by-one.spec.ts`, `date-shifts-back-east-of-utc.spec.ts` |

### Tasks (`doc/gui/tasks.md`)

| Flow | Spec |
|---|---|
| Row: name, trigger summary, urgency, last intervention | `interval-display-deduplication.spec.ts`, `task-last-date-updates-after-mark-done.spec.ts`, `expiry-task-happy-path.spec.ts` |
| Task page: what it shows, Back, Edit, ⋯ with Delete; a task gone, an address that names another space | `task-page.spec.ts`; the full width of the page on a phone: `mobile-task-and-log.spec.ts` |
| Task page: a done row opens the past-work page | `past-work-page.spec.ts` |
| Task page: a done row's line under the date — the comment, else the place, else "No comment"; the photo count on its picture from 2 photos up | `task-done-row-comment-or-place.spec.ts`, `past-work-photo-count.spec.ts` |
| Set aside: the form, the note with Bring back and Change, Undo | `task-set-aside.spec.ts` |
| Can't do yet page: the sections by reason, the rows and Bring back with Undo, Back to Home, the empty state | `task-set-aside.spec.ts` |
| Give the missing dates: the Give a date / Give the reading button of an incomplete task, the form's fields per what it lacks, the Starting point intervention, a partial give, a refused value | `task-give-dates.spec.ts`; opened from Home with all of the space's tasks: the Home issue (#325), the rules for several tasks in `src/lib/giveDates.test.ts` |
| Urgency order | `tasks-ordered-by-urgency.spec.ts` |
| Incomplete task: what is missing, Set expiry date and Enter reading on the row, its own color, selected by the Export dialog | `incomplete-equipment.spec.ts` |
| Decommissioned equipment: no urgency indicator | `equipment-create-and-decommission.spec.ts` |
| Decommissioned equipment: Done, Edit and Delete stay | `equipment-create-and-decommission.spec.ts` |
| Decommissioned equipment: tasks in name order | Uncovered: the order is `byUrgency` in `src/lib/urgency.ts`, checked by its Vitest test |
| Empty state | `task-edit-delete.spec.ts` |
| Task form: title, kind, wording, validation; saving a new task opens its page | `task-form.spec.ts`, `task-edit-delete.spec.ts`, `expiry-task-happy-path.spec.ts`; the interval values: `task-interval-input.spec.ts` |
| Flow: Add a task | `task-form.spec.ts`, `task-list-appears-after-add.spec.ts`, `task-edit-delete.spec.ts`, `expiry-task-happy-path.spec.ts` |
| Flow: Edit a task | `task-edit-delete.spec.ts`, `expiry-task-happy-path.spec.ts` |
| Flow: Delete a task | `task-edit-delete.spec.ts` |
| Flow: Mark a task as done | `done-opens-full-form-prefilled.spec.ts`, `equipment-task-refresh.spec.ts`, `task-last-date-updates-after-mark-done.spec.ts` |
| Flow: Export tasks | `task-export.spec.ts` (the Markdown: Vitest tests of `src/lib/taskExport.ts`) |
| Flow: Equipment report | `equipment-report.spec.ts`, `mobile-equipment-report.spec.ts`; the print of an account in two spaces: `tests/sign-in/report-print.spec.ts` (the document: Vitest tests of `src/lib/report.ts`) |
| Photos on tasks: add on the task's page, reload, delete; delete modal wording | `task-photos.spec.ts` (refused upload and missing photo: the section is the past-work page's since #324 slice 3, pinned by `photo-upload-error-shows-reason.spec.ts`, `missing-file-says-so.spec.ts` and `photo-grid.spec.ts`) |

### Interventions (`doc/gui/interventions.md`)

| Flow | Spec |
|---|---|
| Step 1, choose the jobs: the tasks by section, the filter, the one-off repair, the count on the Continue button, the three ways in | `log-work-step-1.spec.ts`; the ways in through their entry points since #323: `navigation.spec.ts`, `task-page.spec.ts`, `equipment-page-parts.spec.ts`; the timing text on the right of the row, on a phone: `mobile-task-and-log.spec.ts` |
| Step 2, details: the jobs, the date, one hour-meter field per equipment with its warnings, the new expiry dates, a comment per job and one for all, place and done by, the Save button's disabled rule, the form locked while a save runs | `log-work-step-2.spec.ts` |
| Saving: the jobs saved together or none, the refusal under the job concerned, the photos sent once each and copied to the other jobs, a failed photo with Try again, a save with no answer saying to check the history, leaving with something filled in asking first | `log-work-save.spec.ts`, `log-work-leave.spec.ts`; Try again telling the photos apart by upload key since #363: `log-work-upload-key.spec.ts`, `photo-lost-answer.spec.ts`; the tile of a photo the browser cannot display: `log-work-heic-preview.spec.ts` |
| A reading that changed elsewhere, on every form prefilled with the current reading | `reading-changed-elsewhere.spec.ts` |
| The result and Undo: each task with its next date or how late it still is, a one-off repair in the history, Done back to the page Log work was opened from, Undo back to step 2 with everything as typed, refused with its words when something changed since, the dialog's buttons waiting while a retry or an undo runs | `log-work-result.spec.ts` |
| Opened from Done, prefilled | `done-opens-full-form-prefilled.spec.ts` (the Dashboard card; the task page's Log work opens the Log work screen since #323) |
| Opened from "+ Log intervention" (global History) | `history-log-and-layout.spec.ts` |
| Fields: equipment list with decommissioned last | `decommissioned-equipment.spec.ts` |
| Fields: exceptional intervention, its label, Save disabled until required fields | `history-log-and-layout.spec.ts`, `history-edit-keeps-equipment.spec.ts`, `expiry-task-happy-path.spec.ts` |
| Fields: the ⓘ next to Exceptional intervention shows its tooltip on hover | `history-log-and-layout.spec.ts` |
| Fields: date defaults to today in the user's timezone | `intervention-date-uses-local-timezone.spec.ts`, `dashboard-done-defaults-to-local-date.spec.ts` |
| Fields: the date picked is the date stored and shown, in any timezone | `intervention-date-same-in-every-timezone.spec.ts`, `date-shifts-back-east-of-utc.spec.ts` |
| Validation: date in the future refused with the reason | `intervention-save-error-shows-reason.spec.ts` |
| Validation: no rule against the decommissioning date | `equipment-create-and-decommission.spec.ts` |
| Validation: lower hours allowed, equipment not lowered | `intervention-photos-and-hours.spec.ts` |
| Validation: lower hours show an inline warning | `intervention-photos-and-hours.spec.ts` |
| Side effects: standard re-computes the task, exceptional does not | `done-opens-full-form-prefilled.spec.ts`, `history-log-and-layout.spec.ts` |
| Editing and deleting, from the past-work page a Done before or History row opens | `past-work-edit-delete.spec.ts`, `history-edit-keeps-equipment.spec.ts`, `history-intervention-delete-refresh.spec.ts`, `date-shifts-back-east-of-utc.spec.ts` |
| Reading in doubt after a delete or an edit | `delete-intervention-asks-about-reading.spec.ts`, `edit-intervention-asks-about-reading.spec.ts` |
| Hour-meter replacement mode, and which counter the reading is on | `hour-meter-replacement.spec.ts`, `intervention-form-keeps-input-on-data-load.spec.ts` |
| Reading in doubt: not asked when another intervention backs the reading, or the reading changed meanwhile | Uncovered here: rules in `src/lib/readingDoubt.ts`, checked by its Vitest test |
| Photos: add, count badge, full screen, delete | `intervention-photos-and-hours.spec.ts` |
| Photo grid: small-copy thumbnails, several at once with progress, each refusal with its reason | `photo-grid.spec.ts` |
| Photo viewer: full screen, position, Previous/Next and arrow keys, Escape and Close, zoom, the ⋯ menu (Use as main photo, Download, Delete photo) | `photo-viewer.spec.ts`, on a phone `mobile-photo-viewer.spec.ts` (swipe, Back, panning a zoomed photo) |
| Photos: save first hint, refused upload, missing photo | `done-opens-full-form-prefilled.spec.ts`, `photo-upload-error-shows-reason.spec.ts`, `missing-file-says-so.spec.ts` |

### History (`doc/gui/history.md`)

| Flow | Spec |
|---|---|
| One section per year; a row's picture, with the photo count from 2 photos up, what was done, its equipment and the start of its comment, its date on the right; on a computer the reading, the place and who did it in columns that stay aligned; a row carries no button | `history-page.spec.ts`, `history-edit-keeps-equipment.spec.ts`, `history-intervention-delete-refresh.spec.ts`, `past-work-edit-delete.spec.ts`, `past-work-photo-count.spec.ts` |
| A row opens the past-work page | `past-work-page.spec.ts` |
| The first 50 rows, then Show more; no title cut at 360 px | `history-page.spec.ts` |
| Past-work page: what was done and its Done on line, the comment with its line breaks, the photos with Add a photo, the facts each only when it has a value, Open the task and Open the equipment, Back, a job that is gone | `past-work-page.spec.ts` |
| Past-work page: Edit and the ⋯ menu (Edit, Delete this job), the edit form with What was done as text and Change, the delete, and the questions on the reading | `past-work-edit-delete.spec.ts` |
| Exceptional interventions listed like any other entry | `history-log-and-layout.spec.ts` |
| Cards on a phone | `mobile-layout.spec.ts` |
| Filter: equipment | `history-filters-refresh.spec.ts` |
| Filter: group, decommissioned equipment listed | `equipment-groups.spec.ts`, `decommissioned-equipment.spec.ts` |
| Filter: date range | `history-log-and-layout.spec.ts` |
| Empty state, global, no equipment | `empty-states.spec.ts` |
| Empty state, global, equipments but nothing logged | `empty-states.spec.ts` (issue #170) |
| Empty state, per equipment | `equipment-history-appears-after-add.spec.ts`, `task-edit-delete.spec.ts` |
| Flow: Inspect or edit a past intervention | `history-edit-keeps-equipment.spec.ts`, `edit-intervention-asks-about-reading.spec.ts`, `past-work-edit-delete.spec.ts` |
| Flow: Backdated intervention | `history-log-and-layout.spec.ts` |

### Search (`doc/gui/search.md`)

| Flow | Spec |
|---|---|
| The page `/s/:slug/search`: the cursor in the field, what it finds before typing, the words in the address so Back returns to the same results | `search-page.spec.ts` |
| Results by kind in order, the row's picture, name, equipment and highlighted passage, a task's timing text, a past work's date, a document opening as from its equipment | `search-page.spec.ts` |
| Show all on a section with more than twenty rows | `search-page.spec.ts` |
| Nothing found, a failed search with Try again, one character not searching yet, an out-of-service equipment and what belongs to it marked | `search-page.spec.ts` |
| The phone's Search tab | `mobile-tab-bar.spec.ts` |
| The top bar's search box: results in a panel while typing, Enter, the `/` key, a superseded search aborted so a late answer never replaces a newer search | `top-bar-search.spec.ts` |

### Settings (`doc/gui/settings.md`)

| Flow | Spec |
|---|---|
| Spaces: the account's spaces with their role, + New space, none in a space; not on an open instance | `tests/sign-in/spaces-ways-in.spec.ts`, `spaces-open-instance.spec.ts` |
| Appearance: theme | `settings.spec.ts`; the stored theme before the first paint: `theme-set-before-render.spec.ts` |
| Appearance: Show the tour opens Home and plays the tour again | `tour.spec.ts` |
| Language and region: Language and Region, Automatic, applied at once, the example line, kept in the account | `language-settings.spec.ts`, `region-settings.spec.ts`; the longest region names on a phone: `mobile-region-settings.spec.ts`; the account: `tests/sign-in/language-settings.spec.ts`, `tests/sign-in/region-settings.spec.ts`, `tests/sign-in/locale-precedence.spec.ts`; a first visit follows the browser: `first-visit-language.spec.ts`, `tests/sign-in/first-visit-language.spec.ts` |
| About: version, repository link, license | `settings.spec.ts` |
| About: update status and Check for updates | `manual-update-check.spec.ts`, `update-status-not-shown-when-check-pending.spec.ts`; hidden from a member: `tests/sign-in/instance-section.spec.ts` |
| Instance: shown to admins and on an open instance, Backup only on an open one | `tests/sign-in/instance-section.spec.ts`, `account-open-instance.spec.ts` |
| Instance → Accounts: list, ⋯ menu, confirmations, password link, last admin | `tests/sign-in/instance-section.spec.ts`; the last owner of a space: `tests/sign-in/space-page.spec.ts` |
| Instance → Invites: Create invite, pending list, Cancel | `tests/sign-in/instance-section.spec.ts` |
| Backup: status, directory, retention, files | `settings.spec.ts`; a long directory on a phone: `mobile-settings-long-backup-path.spec.ts` |
| Account: signed in (name, admin, Sign out), open instance note | `tests/sign-in/settings-account.spec.ts`, `account-open-instance.spec.ts` |
| Change password page | `tests/sign-in/settings-account.spec.ts`, `account-open-instance.spec.ts` |
| AI agents page: the list, Connect an agent, the token shown once, Revoke, turned off | `tests/sign-in/agents.spec.ts`; on an open instance: `account-open-instance.spec.ts` |
| Second factor: the Account line, turn on (QR code, recovery codes), new codes, turn off; the admin's accounts list says who has it on | `tests/sign-in/second-factor.spec.ts`; back to Settings on an open instance: `account-open-instance.spec.ts` |

### Spaces (`doc/gui/spaces.md`)

| Flow | Spec |
|---|---|
| New space: Name, Create, `201` opens the Dashboard, `400` shows its reason, Cancel creates nothing | `tests/sign-in/spaces-ways-in.spec.ts` |
| Create your first space (an account in no space) | `tests/sign-in/spaces-ways-in.spec.ts` |
| Space page: name, address (warning, `409`, the move), members and roles with their confirmations, leaving, the last-owner `409` | `tests/sign-in/space-page.spec.ts`; none on an open instance: `spaces-open-instance.spec.ts` |
| Delete page: counts, typed name, Cancel, the empty space | `tests/sign-in/space-page.spec.ts` |
| Space page: Invites (Create invite with its link and Copy, pending list, Cancel with no confirmation; a member sees none) | `tests/sign-in/space-invites.spec.ts` |
| Invite into a space: the space's name, Create account, I already have an account (Sign in and join), signed in (Join, Not you? Sign out), the join's answers (already a member, expired) | `tests/sign-in/space-invites.spec.ts`; the admin's invite: `tests/sign-in/invite.spec.ts` |
| Two accounts in different spaces never see each other's data | `tests/sign-in/space-isolation.spec.ts` |

### Sign-in and accounts (`doc/gui/sign-in.md`, `doc/accounts.md`)

| Flow | Spec |
|---|---|
| Sign-in page: fields, Enter, show/hide, outcomes (401, 429, 403, no answer), `next` | `tests/sign-in/sign-in.spec.ts`, `tests/sign-in/sign-in-failures.spec.ts` |
| The 401 redirect with `next`; an unsafe `next` | `tests/sign-in/sign-in.spec.ts` |
| Sign-in page on an open instance or when signed in | `account-open-instance.spec.ts`, `tests/sign-in/sign-in.spec.ts` |
| Set-password page: link, checks, expired link | `tests/sign-in/set-password.spec.ts` |
| Invite page: link, username and password checks, taken username, refused password, used or unknown invite, signed-in browser | `tests/sign-in/invite.spec.ts` |
| Signed out from elsewhere (another device changed the password) | `tests/sign-in/settings-account.spec.ts` |
| Saving after the session has ended keeps the page and what was typed (issue #349) | `tests/sign-in/signed-out-save.spec.ts` |
| Code step: app code, recovery code, after a set-password link, expired, wrong code, the field on phones, on the sign-in and invite pages | `tests/sign-in/second-factor.spec.ts`, `tests/sign-in/code-step.spec.ts` |
