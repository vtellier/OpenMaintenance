# Session Summary

## 2026-06-22 — Backup visibility in Settings (issue #55)

Added a Backup section to the Settings page so users can see where backups are stored and list existing backup files.

**Backend:**
- New `GET /api/backups` endpoint returning backup config (`enabled`, `path`, `keep`) and a list of `.bak` files in the backup directory (name, size, creation timestamp), newest first.
- `Handler` struct now carries `BackupEnabled`, `BackupPath` (absolute), and `BackupKeep` fields — populated from `config.yaml` at startup.
- `main.go` resolves the backup path to an absolute path so the API always shows the full path regardless of whether it was configured as relative.
- New `backend/internal/handlers/backup.go` implements `GetBackupStatus`.

**Frontend (`SettingsPage.ts`):**
- New Backup section (between Appearance and About) showing status, directory, retention policy, and a list of backup files with name, size, and relative timestamp.
- Loads asynchronously via `systemApi.getBackupStatus()`; hidden while loading.
- File list is hidden when backup is disabled; shows "No backups yet." when the directory is empty.

**Spec:** `doc/gui/settings.md` updated with Backup section and layout sketch.

Branch: `claude/issue-55-20260622-1407` — PR pending



## 2026-06-10 — CI & Release Engineering + v0.5.0 (issues #31, #43, PRs #47 #48)

Closed two open PRs, fixed lingering CI gaps, and shipped v0.5.0.

**PR #48 — TypeScript typecheck in CI (issue #31)**
- Added `pnpm run typecheck` step to the `build-frontend` CI job — previously Vite built successfully while hiding TS errors.
- Deleted dead `WelcomeCard.ts` (imported `../data/loadWelcomeCard` which never existed).
- Fixed `DashboardPage`: `entries.map()` could return `null`; changed to empty template `html\`\`` so Arrow.js doesn't reject the array. Added `console.warn` (split across lines per review).
- Fixed `EquipmentsPage`: widened `taskName` parameter from `number | undefined` to `number | null | undefined` to match `Intervention.taskId`; cast grouped tasks as `Record<number, Task[]>` (dates are serialised to strings before storing in reactive state).
- Fixed `format.ts`: widened `formatHours` parameter to accept `number | null | undefined`.

**PR #47 — Versioned release binary filenames (issue #43)**
- Rebased onto updated main after PR #48 merged.
- `Makefile`: replaced `cp` with `ln -sf` for the unversioned Linux alias (lighter; review feedback).
- `README.md`: replaced fragile `openmaintenance-*` glob with `cp backend/bin/openmaintenance` (review feedback).
- `pipeline.yml`: added a "Rename binaries for release" step that renames downloaded artifacts to `openmaintenance-${{ github.ref_name }}[.exe]` before the GitHub Release upload — completing the missing piece the bot lacked permission to push.

**v0.5.0 release**
- Tagged and pushed `v0.5.0` from main. Pipeline ran clean on first attempt.
- Release assets: `openmaintenance-v0.5.0` (Linux) and `openmaintenance-v0.5.0.exe` (Windows).
- Changelog covers all 4 PRs since v0.4.1: seeder tooling (#46), history layout (#44), typecheck fix (#48), versioned binaries (#47).

## 2026-06-06 — Intervention photos (issue #25)

Implemented photo attachments for interventions, the next slice of the file-storage design after equipment documents (#3). Reuses the `filestore` package, the `FileInfo` schema, and the handler/db/test patterns from #3.

**API decision:** endpoints are nested under the *intervention*, not the equipment: `/api/interventions/{id}/files[/{filename}]`. This matches the flat intervention API and deliberately leaves room for interventions not bound to an equipment one day. (Initially scoped as nested under equipment per the doc; changed mid-session.) `doc/file-storage.md` updated with the rationale.

Backend:
- Migration **v6**: `intervention_files (intervention_id, file_path PK, original_name, uploaded_at)`; `CurrentSchemaVersion` → 6
- Files stored at `files/equipments/{eq}/interventions/{inv}/{random}.{ext}` — the equipment is resolved server-side from the intervention. DB holds only the relative path
- **Image-only** validation: MIME content-sniffed from leading bytes (JPEG/PNG/WebP/GIF), 10 MB cap enforced from header **and** while streaming; 415 on wrong type, 413 on oversize, before any write
- Handlers: `ListInterventionFiles`, `UploadInterventionFile`, `GetInterventionFile` (served **inline** with sniffed MIME), `DeleteInterventionFile`
- Cascade: deleting an intervention, its parent task, or its equipment removes the `intervention_files` rows and the on-disk photo dirs
- `photo_count` added to the intervention API response (cheap grouped query) to drive the history badge
- Tests in `tests/intervention_file_test.go`: upload→list→serve→delete, 415 non-image, 404 missing intervention, intervention-delete and equipment-delete cascades

Frontend:
- New reusable `components/InterventionPhotos.ts` — photo grid with add (multi-file), per-photo delete, and full-screen viewer; owns its own reactive state, mounted per form open
- Wired into the shared `FullInterventionModal` (shown only when editing a saved intervention; a hint shows for not-yet-saved ones), used by both the equipment History tab and the global History screen
- Photo-count badge (📷 N photos) on history rows in both screens
- CSS for the grid, thumbnails, delete affordance, badge, and viewer overlay

API spec: 5 new operations (4 file routes + `photo_count` field) in `backend/api/openapi.yaml`; Go and TS clients regenerated. `make build` and all 15 Playwright tests pass.

## 2026-06-06 — File storage design decisions (issues #2, #3, #25, #26)

Resolved the three blocking open questions in `doc/file-storage.md` so the file-attachment feature is implementable:

1. **Original filenames** — added an `original_name` column to `equipment_files`, `task_files`, and `intervention_files`. Recorded at upload; documents download via `Content-Disposition: attachment; filename="<original_name>"`, images serve inline. URLs still use the stored UUID name.
2. **Upload validation & limits** — new section: per-kind MIME allowlists (images for picture/photos, any type for documents), 10 MB images / 25 MB documents caps, content-sniffed MIME (not extension-trusted), 413/415 rejection before any write. Limits are fixed defaults, possibly promoted to `config.yaml` later.
3. **Response shapes** — defined the `File` object (`name`, `original_name`, `size`, `mime_type`, `uploaded_at`, `url`); list returns an array, `POST` returns `201` with one object; clarified `{filename}` in URLs is always the stored UUID name.

Still open: thumbnails/resizing, write atomicity, quotas, serving safety beyond disposition, backup/restore archive format. OpenAPI spec not yet updated (still doc-level).

Commit: `110076f` — doc(file-storage): decide filenames, upload validation, response shapes

## 2026-05-24 — Update notifications (issue #11)

Added a background update check that queries the GitHub Releases API on startup and exposes the result via a new `GET /api/update-status` endpoint. The Settings page "About" section now shows "⬆ vX.Y.Z available — Release notes ↗" when a newer version exists, or "✓ Up to date" when current. No update is performed — the user follows the link to GitHub and updates manually.

- `backend/internal/updater/updater.go` — new package: `CheckLatestRelease` hits the GitHub API, parses the latest tag, and compares using semver
- `backend/internal/handlers/update.go` — `GetUpdateStatus` handler returns cached status
- `backend/internal/handlers/handler.go` — `updateStatus` + `updateStatusMu` fields added
- `backend/main.go` — background goroutine triggers the check after server start
- `backend/api/openapi.yaml` — `GET /update-status` endpoint and `UpdateStatus` schema added
- `frontend/src/pages/SettingsPage.ts` — calls `getUpdateStatus()` on load, renders update badge
- `doc/gui/settings.md` — About section spec updated

Branch: `feat/issue-11-auto-update` (to be created)

## 2026-05-24 — Windows target + CI restructure (issue #13)

Added cross-compilation support for Windows (amd64) and restructured CI into a proper pipeline.

- `Makefile`: explicit `build-backend-linux-amd64` (GOOS=linux GOARCH=amd64) and `build-backend-windows-amd64` targets. `build-backend` delegates to `build-backend-linux-amd64`; `make build` remains Linux-only for local dev.
- `release.yml` → `pipeline.yml`: single workflow with three jobs — `build-frontend` (once), `build-backend` (matrix: linux-amd64, windows-amd64), `release` (tag-only). Triggered on PRs, tags, and manual dispatch. Frontend static files and generated Go stubs passed between jobs via artifacts. Adding a new platform = one matrix row.
- `README.md`: added "Run on Windows" self-hosting section.

Branch: `feat/issue-13-windows-target`


## 2026-05-24 — CI build on pull requests (issue #18, PR #19)

Added `pull_request` to the `on:` triggers in `.github/workflows/release.yml` so the `build` job runs on PR creation and updates. The `release` job is unaffected — it remains tag-only via its existing `if: startsWith(github.ref, 'refs/tags/')` guard.

Branch: `ci/issue-18-build-on-pr` — PR #19

## 2026-05-22 — Infinite confirm-tracks modal loop (issue #9, PR #10)

Fixed a bug in `EquipmentEditPage` where the "Enable hour-meter tracking?" confirmation modal reopened indefinitely when clicking Enable.

**Root cause:** `onSubmit()` re-checked tasks on every call. After the modal set `showConfirmTracks=false` and called `onSubmit()` again, the condition `!state.showConfirmTracks` was true again, triggering the modal a second time — infinitely.

**Arrow.js pitfall discovered during investigation:** `@click="${onSubmit}"` forwards the `PointerEvent` as the first argument. Adding `skipConfirmCheck=false` on the dev build made the event value truthy, which masked the loop entirely (the check never ran and the form saved silently). This is why the bug couldn't be reproduced locally until the source was reverted to v0.2.0.

**Fix:** `@click="${() => onSubmit()}"` on Save (no event forwarded); `onSubmit(skipConfirmCheck=false)` parameter; Enable button passes `onSubmit(true)`.

Non-regression test added first (pinned failing), then fixed: `confirm-tracks-modal-no-loop.spec.ts`.

Branch: `fix/issue-9-confirm-tracks-loop` — PR #10

## 2026-05-22 — Date of commissioning (issue #5, PR #8, v0.2.0)

Added an optional "Date of commissioning" field to Equipment.

**Backend**
- DB schema v4: `ALTER TABLE equipments ADD COLUMN commissioned_at TEXT`
- Go model, OpenAPI spec, and DB queries (INSERT/UPDATE/SELECT) updated

**Frontend**
- Add modal (`EquipmentsPage`): date input field; saved as `YYYY-MM-DD`
- Edit page (`EquipmentEditPage`): date input pre-filled on load
- Equipment detail header: shows "Commissioned YYYY-MM-DD" when set
- Info tab (`EquipmentDetailPage`): shows commissioning date between Description and hour-meter toggle

**Bug fixed: off-by-one on date display**
`formatDate()` used local-time getters (`getDate`, `getMonth`, `getFullYear`). Date-only strings like `"2003-05-01"` are parsed by JS as UTC midnight; in negative UTC offset timezones the local date is one day earlier. Fixed by switching to UTC getters (`getUTCDate`, etc.). Non-regression test added: `commissioning-date-no-off-by-one.spec.ts`.

Branch: `feat/issue-5-commissioning-date` — PR #8 — tagged **v0.2.0**

## 2026-05-21 — Exceptional Interventions (issue #4, PR #6)

Added support for interventions that are not bound to a task. When logging an intervention, the user can check an "Exceptional intervention" checkbox; the task selector is greyed out and a mandatory free-text label field appears in its place. An `ⓘ` icon next to the checkbox shows a tooltip explaining the distinction. Exceptional entries appear in the history with a left-border accent and do not affect task due dates.

**Backend**
- DB schema v3: recreates `interventions` table with nullable `task_id`; adds `equipment_id` (auto-populated from task for standard interventions, set directly for exceptional) and `exceptional_label` columns
- Handler validates that either `task_id` or (`equipment_id` + `exceptional_label`) is present
- `updateEquipmentHoursFromIntervention` now uses `equipment_id` directly (no task lookup needed)

**Frontend**
- `FullInterventionModal`: new checkbox + tooltip, conditional label field, updated save-disabled logic
- `HistoryPage` and `EquipmentDetailPage`: equipment filter covers both kinds; history rows show the exceptional label and a visual accent border
- New CSS classes: `.form-field--inline`, `.form-field__checkbox-label`, `.info-icon`, `.history-item--exceptional`

Branch: `feat/issue-4-exceptional-interventions` — PR #6

## 2026-05-15 — Milestone 10 Reactivity Bug Fixes (v0.1.2)

Fixed three stale-render bugs in `EquipmentDetailPage.ts` caused by static Arrow.js expressions inside `taskTabContent()` and `historyTabContent()`. Arrow.js only re-evaluates function (case-2) expressions when syncing a template; static ternaries and `array.map()` calls are initialised once and never updated. Wrapping all dynamic content in `() =>` makes Arrow track reactive state and re-render on change.

Bugs fixed:
- **Task list not refreshed after add** — empty state persisted after saving a new task
- **"Last: never" stays stale after mark done** — last intervention date never updated in the task row
- **History tab not refreshed after add** — new intervention did not appear without a page reload

Three non-regression Playwright specs added. All 12 specs pass. Tagged as **v0.1.2**.

## 2026-05-14 14:50 — Non-Regression Test Skill

Added `.opencode/skills/non-regression-test/SKILL.md` so the agent can load
a focused procedure when fixing frontend bugs. Skill contains: workflow,
spec template, locator preference order, chrome-devtools → Playwright
translation, DB state rules, gotchas, and run commands. AGENTS.md shortened
to a one-line pointer to the skill (removes duplication).

## 2026-05-14 14:30 — Playwright Non-Regression Test Harness

Set up a minimal Playwright test harness for pinning frontend bugs.

- Installed `@playwright/test` + Chromium (Ubuntu24 fallback build).
- Created `frontend/playwright.config.ts` (single chromium project, no auto-server).
- Created `frontend/tests/global-setup.ts` that wipes the DB via the REST API (deletes all equipments; cascade handles tasks + interventions). Requires both servers running.
- Created `frontend/tests/non-regression/` with `README.md` (index + conventions) and `smoke.spec.ts`.
- Added `pnpm test` and `pnpm test:ui` scripts.
- Updated `.gitignore` (test-results, playwright-report, .playwright).
- Updated `AGENTS.md`: new bullet under "When coding" requiring a Playwright spec per fixed frontend bug; "NO TESTING" replaced with non-regression guidance.
- Updated `README.md` with a short "Non-regression tests" section.
- Verified: `pnpm test` → 1 passed; `pnpm typecheck` → clean.

## 2026-05-14 — Comprehensive UX Flow Testing

Conducted a full manual test session of all documented user experience flows using Chrome DevTools and curl.

### Test Data Generated
- Created `backend/scripts/generate-test-data.sh` — a curl-based script producing equipments, tasks, and interventions
- Fixed date format in the script (RFC3339 required by backend) and task ID capture logic
- Test data: Boat Engine (hours), Home HVAC (no hours), Backup Generator (stale hours), Sailboat (added during testing)

### Test Results by Flow

#### 1. Navigation & App Shell ✅
- All 4 navbar links work (Dashboard, Equipments, History, Settings)
- Active section highlighted correctly
- URL routing matches spec for all routes
- Page titles set correctly

#### 2. Equipments List ✅
- Cards display name, description, hour-meter, last intervention, next due status
- "+ Add equipment" modal works with all fields (name, description, tracks_hours toggle)
- Empty state shows when no equipments exist
- **Bug**: Intervention dates show as "NaN-NaN-NaN" (formatting bug)

#### 3. Equipment Detail ✅
- Header shows name, hour-meter value, action buttons (Update hours, Edit, Delete)
- Tab navigation works (Tasks, History, Info)
- Tasks tab: sorted by urgency, shows name/interval/last intervention/status
- History tab: shows interventions with task name, hours, location, comments
- Info tab: shows name, description, hour-meter status, created date
- **Bug**: Page title shows "Equipment #N" instead of equipment name
- **Bug**: "Every 100h or Every 6mo" has redundant "Every"

#### 4. Add Equipment ✅
- Modal opens with all required fields
- Validation: name required
- Tracks_hours toggle shows/hides initial hours field
- Save creates equipment and refreshes list
- Cancel closes modal

#### 5. Update Hours ✅
- Pre-filled with current hours
- Min constraint set to current hours
- Update redirects back to equipment detail
- **Bug**: `hours_updated_at` is never set (remains null) — backend doesn't update it on create or update

#### 6. Edit Equipment ✅
- Form pre-filled with existing values
- Tracks_hours toggle shows confirmation when tasks have hours_interval
- Save updates and redirects

#### 7. Delete Equipment ✅
- Confirmation shows equipment name and cascade warning
- Delete removes equipment, tasks, and interventions (verified via API)
- Redirects back to equipments list

#### 8. Tasks (CRUD) ✅
- Add task: form shows name, description, interval(s); hours interval hidden when equipment doesn't track hours
- Edit task: modal pre-filled, validates at least one interval
- Delete task: confirmation modal with cascade warning
- Tasks sorted by urgency (overdue first)

#### 9. Quick Log Intervention ❌ (broken)
- Modal appears correctly with pre-filled date and hours
- **Bug**: POST fails with 400 — generated API client serializes `Date` as `"YYYY-MM-DD"` (line 93 of InterventionInputToJSON: `.substring(0,10)`) while Go backend expects RFC3339

#### 10. Global History ❌ (not implemented)
- Static stub: "No interventions recorded yet."
- No API integration, no filters, no "+ Log intervention" CTA

#### 11. Per-Equipment History Tab ⚠️ (partial)
- Shows interventions for the equipment
- **Bug**: Dates show "NaN-NaN-NaN" (formatting bug)
- Missing Edit/Delete actions on interventions

#### 12. Settings ✅
- Theme toggle works: Auto, Light, Dark
- Theme persists via localStorage
- About section shows version, repo link, license

#### 13. Dashboard ❌ (not implemented)
- Static stub: "Nothing due right now — you're all caught up."
- No data API integration, no hour-meter banner, no task grouping

### Critical Bugs Found

1. **Intervention creation broken** (frontend `InterventionInputToJSON` strips time from Date → backend rejects it)
2. **`hours_updated_at` never set** (backend `CreateEquipment` and `UpdateEquipment` don't set it)
3. **Date formatting displays NaN** (frontend `safeDate` uses `Number(date)` which fails on date strings)

### Minor Issues
- Page title shows generic "Equipment #N" instead of the actual name
- "Every 100h or Every 6mo" has redundant "Every" prefix
- Intervention rows have no Edit/Delete buttons in per-equipment History tab
- Task edit via Arrow.js reactive binding doesn't update properly (property overwrite)

## 2026-05-14 — Milestone 6 Bug Fixes

Completed all 4 items in Milestone 6:

### Critical fixes
1. **`hours_updated_at` never set** (`backend/internal/handlers/equipment.go`): `CreateEquipment` now sets
   `hours_updated_at = now` when `tracks_hours && hours != nil`. `UpdateEquipment` fetches existing
   equipment and sets `hours_updated_at = now` only when hours actually increase.
2. **Date formatting NaN** (`frontend/src/lib/format.ts` + `frontend/src/pages/EquipmentDetailPage.ts`):
   Changed `safeDate()` from `new Date(Number(date))` to `new Date(date)`. Fixed same pattern in
   `EquipmentDetailPage` history sort (`new Date(Number(a.date))` → `new Date(a.date)`).

### Minor fixes
3. **Page title** (`frontend/src/page.ts`): `routeToPage` now fetches equipment name via API for
   the equipment detail route title. Falls back to `"Equipment #N"` on failure.
4. **Redundant "Every"** (`frontend/src/pages/EquipmentDetailPage.ts`): Removed second "Every" prefix
   from months interval display. Now shows "Every 100h or 6mo" instead of "Every 100h or Every 6mo".

### Root cause investigation: Arrow.js reactive() breaks Date objects
The NaN bug had a deeper cause: Arrow.js `reactive()` wraps all nested objects in Proxies,
including Date instances. Date methods (getTime, toISOString, etc.) rely on the internal
`[[DateValue]]` slot, which is NOT forwarded by Proxy — they all throw or return NaN when
`this` is a Proxy. Fix: convert Date objects to ISO strings (`date.toISOString()`) before
storing them in reactive state. Updated all format functions to accept `Date | string | null | undefined`.

### Tests added
- `safedate-shows-nan.spec.ts` — verifies intervention dates don't show NaN after fix
- `equipment-page-title.spec.ts` — verifies equipment detail page title shows equipment name
- `interval-display-deduplication.spec.ts` — verifies no duplicate "Every" in interval text

## 2026-05-14 13:55 — Modal close bug fix

Fixed a bug where clicking any input/field inside a modal (e.g. "Mark done") caused the modal to close immediately. Root cause: the `@click` handler on `.modal-overlay` called the cancel function unconditionally, so click events bubbling up from inner elements triggered it. Applied the guard pattern already used in `EquipmentsPage.ts` to all 5 affected modals in `DashboardPage.ts` and `EquipmentDetailPage.ts`. Added Playwright non-regression spec `mark-done-modal-stays-open.spec.ts` covering both dashboard and equipment page paths. All 6 tests pass.

## 2026-05-14 — Milestone 7 Dashboard

Completed all 4 items in Milestone 7:

1. **Hour-meter freshness banner** (collapsible, stale entries highlighted with amber/red,
   "Update hours" CTA per equipment, fresh entries can be hidden)
2. **Tasks grouped by equipment**, sorted by urgency (overdue first, then due-soon;
   OK tasks hidden; equipments sorted by highest urgency)
3. **"Mark done" quick-log** from each task row (opens modal pre-filled with date and hours)
4. **Empty state**: friendly message + CTA to add equipment when no equipments exist

Commits:
- `13fa199` — Hour-meter freshness banner (collapsible, stale entries emphasized)
- `ceb14a9` — Task grouping, quick-log, empty state

## 2026-05-14 — Milestone 8 Interventions & Global History

Completed all 5 items in Milestone 8:

1. **Full intervention form**: shared `FullInterventionModal` component with equipment picker, task picker (filtered by equipment), date, hours (if applicable), location, comments. Used from both global and per-equipment history.
2. **Global history screen**: reverse-chronological list with equipment name, task name, date, hours, location, comments. Filter by equipment (dropdown) and date range (from/to date inputs).
3. **"+ Log intervention" CTA**: button in global History page header and per-equipment History tab header.
4. **Edit intervention**: pre-filled full form, save calls `updateIntervention` API.
5. **Delete intervention**: confirmation modal, equipment hours recomputed from remaining history.

Commit: `93ab3b2` — Milestone 8: Full intervention form, global history with filters, edit/delete from history

## 2026-05-15 — Milestone 13 Database Versioning

Added a `meta` key/value table to SQLite storing:
- `schema_version` (integer) — drives future schema migrations
- `app_version` (string) — last binary that opened the DB

`InitDB` now: (1) creates `meta` if missing, (2) refuses to start if the DB schema_version exceeds what the binary supports, (3) bootstraps existing pre-meta DBs as v1 by replaying the legacy ALTER TABLE list, fresh installs jump straight to v1, (4) applies numbered migrations forward-only in transactions, (5) rewrites `app_version` on every startup.

Migrations list is currently empty — v1 is the bootstrap schema. New schema changes append `{Version: N, SQL: …}` and bump `CurrentSchemaVersion`.

Spec: `doc/db-migration.md`.

## 2026-05-15 — performed_by field + dev tooling fixes

Added optional "Done by" field to interventions (person or company who performed the work).

- DB migration v2: `ALTER TABLE interventions ADD COLUMN performed_by TEXT`
- OpenAPI spec, Go model, and all DB queries updated
- Frontend: field appears between Location and Comments in the full form, and between Hours and Notes in quick log modals (Dashboard and Equipment detail); displayed in history lists when set

Also fixed two dev tooling issues:
- `make generate-openapi` was failing because `oapi-codegen` was installed in `~/go/bin` but not on PATH — Makefile now uses `$(GOBIN)/oapi-codegen`
- Vite dev server had no `/api` proxy configured — API calls were returning the HTML shell instead of hitting the backend; added `proxy: { '/api': 'http://localhost:3001' }` to `vite.config.ts`

## 2026-06-06 — Equipment documents (issue #3)

Implemented file attachments for equipments — the first slice of the `doc/file-storage.md` design (which covers #2/#3/#25/#26). Scope was kept to **#3 only**; backup-of-files (#27) and startup orphan cleanup were deliberately deferred.

Backend:
- Migration **v5**: `equipment_files (equipment_id, file_path PK, original_name, uploaded_at)`; `CurrentSchemaVersion` → 5
- New `internal/filestore` package: derives the `files/` dir from `database.path`, creates it on startup, and resolves relative ↔ absolute paths
- Files stored on disk at `files/equipments/{id}/files/{random}.{ext}`; DB holds only the relative path. Size cap 25 MB, enforced from header **and** while streaming
- Handlers: `ListEquipmentFiles`, `UploadEquipmentFile`, `GetEquipmentFile` (served `attachment` with original filename + sniffed MIME), `DeleteEquipmentFile`
- Cascade: deleting an equipment removes its `equipment_files` rows and the whole `files/equipments/{id}/` tree; deleting a document removes its row and disk file
- Tests in `tests/equipment_file_test.go` cover upload→list→download→delete, missing-equipment 404, and equipment-delete cascade

Frontend:
- New **Documents** tab on the equipment detail screen (between History and Info); router regex updated
- Upload via hidden file input, list with size + date, download link, delete confirmation modal
- `formatFileSize` helper added to `lib/format.ts`

API spec: 4 new operations + `File` schema in `backend/api/openapi.yaml`; Go and TS clients regenerated.

> Note: pre-existing `pnpm run typecheck` errors in `DashboardPage.ts` and `EquipmentsPage.ts` are unrelated to this work (the required gate is `pnpm run build`, which passes).

## 2026-06-06 — Dismiss "Keep your hour-meters fresh" reminder with same value (issue #16)

The freshness reminder could not be dismissed when an equipment simply had not run: `hours_updated_at` was bumped only when the new value was *strictly greater* than the current one, so saving the same value (or doing nothing) left the row stale forever.

Spec-first (doc/ updated and approved before code):
- `doc/data-model.md`: explicit hour-meter updates now refresh `hours_updated_at` even when the value is unchanged (value must be ≥ current); intervention logging keeps the stricter "only when hours increase" rule.
- `doc/gui/dashboard.md`: documented the new **"Same hours"** banner button + dismissal flow.
- `doc/gui/equipments.md`: updated the Update hour-meter flow.

Backend:
- New dedicated endpoint **`PUT /equipments/{id}/hours`** (`EquipmentHoursInput { hours }`) — sets hours (rejects values below current with 400, non-tracking equipment with 400) and **always** refreshes `hours_updated_at` to now. Kept separate from `updateEquipment` so editing name/description never touches freshness.
- `tests/equipment_hours_test.go`: same-value refresh, higher accepted, lower rejected (400), non-tracking (400), not-found (404).

Frontend:
- Dashboard banner: new **"Same hours"** ghost button per row → calls the endpoint with the current value and reloads, dropping the row out of the stale list.
- "Update hours" form now posts to the dedicated endpoint, so saving the same value also dismisses the reminder.
- Added `.btn--ghost` style.

> Note: the same pre-existing `pnpm run typecheck` errors persist (unrelated; gate is `pnpm run build`, which passes). Follow-up issues filed to wire typecheck and Playwright into CI.

## 2026-06-06 — Equipment picture & icon (issue #2)

Added a visual identity to equipments: an uploadable profile picture with a customizable emoji icon fallback (default 🔧). Reused the `filestore` package, image MIME-sniff + size-cap upload logic, `detectMime`, and the `FileInfo` shape from #3/#25.

Backend:
- Migration **v7**: `equipments.picture TEXT` + `equipments.icon TEXT NOT NULL DEFAULT '🔧'`; `CurrentSchemaVersion` → 7
- New handlers in `internal/handlers/equipment_picture.go`: upload/replace (image-only, 10 MB cap, 415/413 before write), serve inline, delete. One picture per equipment at the fixed path `files/equipments/{id}/picture.{ext}`; replacing with a different extension removes the old file
- `picture` stored as a relative path in the `equipment.picture` column (no `*_files` table); `UpdateEquipment` deliberately leaves `picture` untouched (managed only by the picture endpoints). New `db.UpdateEquipmentPicture`
- `icon` added to the Equipment model + create/update; defaults to 🔧 when empty (including legacy NULL rows via `iconOrDefault`)
- Equipment-delete cascade already removes the whole `files/equipments/{id}/` tree, so the picture goes with it
- Tests in `tests/equipment_picture_test.go`: upload→serve→replace→delete, 415 non-image, 404 missing equipment / no picture, equipment-delete cascade, icon default/update/clear

API spec: 3 new picture operations + `picture`/`icon` on `Equipment` and `icon` on `EquipmentInput`; Go and TS clients regenerated.

Frontend:
- New reusable `components/EquipmentAvatar.ts` (picture-or-emoji, `sm`/`lg` sizes, cache-bust token)
- Equipment detail header: editable avatar (tap to upload/replace) + "Remove picture" action + upload error flash; `mapEquipment` helper extracted and `reloadEquipment` added
- Icon emoji field in the create (EquipmentsPage) and edit (EquipmentEditPage) forms; read-only icon row in the Info tab
- Avatar shown on the equipments list cards and the dashboard equipment blocks; CSS for `.equipment-avatar*`, `.equipment-card__head`, `.emoji-input`, `.form-field__hint`

> Note: the same two pre-existing `pnpm run typecheck` errors remain (verified present on `main`); the `pnpm run build` gate passes. Verified end-to-end with curl (create with icon, upload/serve/reject/delete picture).

## 2026-06-07 — Issue #2 scope reduced to icon-only; emoji picker

Iterated on the feature during review. **The equipment picture was dropped entirely** — only the emoji `icon` remains.

- **Picture removed**: deleted the `picture` column from migration v7 (now adds only `icon`), the `equipment_picture.go` handler, `db.UpdateEquipmentPicture`, `filestore.EquipmentPictureRelPath`, the model field, and the 3 `/equipments/{id}/picture` API operations + `picture` schema field. Go/TS clients regenerated. Picture tests replaced by `tests/equipment_icon_test.go`.
- **Icon is mandatory** (default 🔧) and shown wherever an equipment is referenced — list cards and dashboard (`EquipmentAvatar`, now emoji-only). Not shown on the detail page (per the agreed display rule at the time).
- **Emoji picker**: replaced the plain icon text field with `components/IconPicker.ts` — a button opens the `emoji-picker-element` web component (searchable, categorized) in a popover, with a Reset to 🔧. There is no programmatic way to open the OS emoji picker from the web, hence an in-app picker. Emoji data is **bundled locally** (`emoji-picker-element-data`, emitted as a same-origin asset) so it works offline (self-hosted/boat scenario).
- New runtime deps: `emoji-picker-element`, `emoji-picker-element-data` (a deliberate, approved break from the zero-deps posture).

Docs updated: `data-model.md`, `file-storage.md`, `gui/equipments.md`, `README.md`, `ROADMAP.md` (Milestone 16 → "Equipment Icon"). `make build` and `go test ./tests/` pass; only the 2 pre-existing typecheck errors remain.

Follow-up: the icon is now also shown on the **equipment detail page** header, left of the name, as a clickable avatar — clicking it opens the same emoji picker (`iconPicker` gained an `avatar` variant) and the change is persisted immediately via `updateEquipment` (optimistic update, reverts on failure). `data-model.md` / `gui/equipments.md` updated accordingly.

## 2026-06-07 — Release v0.4.0

Tagged and pushed `v0.4.0`. CI triggered the release pipeline, which builds Linux and Windows binaries and publishes the GitHub release with auto-generated notes.

Changes bundled in this release (since v0.3.0):
- **Equipment icon** (issue #2): emoji picker on create/edit forms and equipment detail header; icon shown on list cards and dashboard
- **Equipment document attachments** (issue #3): upload, serve, delete documents attached to equipments
- **Intervention photo attachments** (issue #25): upload, serve, delete photos attached to interventions
- **"Same hours" dismissal** (issue #16): ghost button per stale row + dedicated `PUT /equipments/{id}/hours` endpoint that refreshes `hours_updated_at` even when the value is unchanged
- **Version update notification** (issue #11): backend polls GitHub releases; frontend banner when a new version is available

## 2026-06-08 — Mobile fixes & equipment status aggregation (issues #34, #36, #37, #38)

Four fixes and features merged since v0.4.0:

- **Freshness reminder dismiss** (issue #34): clicking "Same hours" on the dashboard now hides the row immediately without waiting for a page reload. Non-regression Playwright test added.
- **Task layout mobile** (issue #36): task cards no longer overflow on small screens; layout and spacing adjusted.
- **Equipment tab bar mobile** (issue #37): the tab bar on the equipment detail page now scrolls horizontally on mobile instead of wrapping.
- **Equipment status aggregation** (issue #38): the Equipments page now shows an aggregated status badge per equipment (OK / Warning / Overdue) derived from its tasks' next due dates. Includes a follow-up refactor pass addressing code-review findings (reactive state, ISO string conversion for dates).

## 2026-06-09 — Dev-cycle tooling: demo seeder + run-skill fixes

Reduced friction in the PR-review loop (no GitHub issue — developer tooling).

- **Demo data seeder** (`backend/cmd/seed/main.go`, `make seed`): populates a *running* backend via the REST API (not raw SQL, so it survives schema migrations). 3 equipments (hour-tracked engine + two time-based), 8 tasks, 13 interventions including one exceptional. All dates are computed relative to "now", so the Dashboard always shows a deliberate Overdue / Due-soon / OK spread regardless of when it runs. Probes `/api/version` for readiness. Verified end-to-end against a live backend.
- **`run-openmaintenance` skill fixes**: (1) start the backend as a Claude-tracked `run_in_background` task instead of a shell `&`, so logs stay visible via `BashOutput`; (2) seed + print the LAN URL (`hostname -I`) so the app opens on a phone on the same network; (3) corrected the readiness probe — the skill referenced a non-existent `/api/health`; it's now `/api/version`.
- README: added `make seed` under Development.

Note: ROADMAP not touched — this is dev tooling, not product scope.

## 2026-10-03 — Agent-skill config & architecture review (issues #65–#75)

No product code changed this session.

- **Agent-skill config** (`2df26a8`): added an `## Agent skills` block to `AGENTS.md` and `doc/agents/` (`issue-tracker.md` → GitHub, `triage-labels.md` → default labels, `domain.md` → single-context, ADRs in `doc/adr/`). Created the `ready-for-agent` and `needs-info` labels on GitHub.
- **Architecture review** (hot spots from the last 80 commits): six deepening candidates found; the four Strong ones were broken into tickets. Each refactor ticket absorbs the bugs found in its area, with a non-regression test landing first (bug-fix workflow).
  - Due status: #66 fixed-clock tests → #67 report the driving trigger → #68 one urgency ranking
  - Hour-meter: #69 one module owns every reading change → #70 delete/edit recompute rule (**needs-info**: decision pending)
  - Calendar dates: #65 Vitest → #71 one frontend calendar-date module → #72 plain dates in API and storage
  - Intervention logging: #73 the form owns its logic → #74 quick log uses it
  - Standalone bug: #75 moving an intervention to another equipment's task loses its photos
- Bugs reproduced against a running backend: metadata edit resets hour-meter freshness and can lower the reading (#69); deleting an intervention leaves hours unchanged (#70); intervention dates show a day early in UTC+ timezones (#71); photos lost on move (#75). Found by inspection: the Equipments page timing and ranking (#67, #68), Dashboard quick log missing the #51 fixes (#71, #74), and the History edit form losing its equipment (#73).
- Not ticketed (Worth exploring): pulling data loading out of the pages; moving the file-upload code into the attachment module.

Can start now: #65, #66, #69, #75.

## 2026-10-14 — Bug triage & Windows build fix (issue #86)

- **Triage**: reviewed the 10 open bugs and ranked them: #86, #92, #81, #80, #70, #58, #73, #74, #85, #83. #81, #70 and #85 still need a decision before they can be built; #58 may be fixed by #74.
- **Windows build fix** (issue #86, PR #93): the `.exe` was cross-compiled on Linux without a Windows C compiler, so Go turned cgo off and `mattn/go-sqlite3` compiled to a stub that refuses to open the database. A user confirmed the crash on Windows 11 with v0.6.0.
  - The Windows target now builds with `CGO_ENABLED=1 CC=x86_64-w64-mingw32-gcc`; CI installs `gcc-mingw-w64-x86-64`. The Linux target sets `CGO_ENABLED=1` explicitly.
  - New `make check-cgo BIN=<binary>` runs after each CI backend build. It failed on the Windows build before the fix (red CI run on the first commit) and passes after it.
  - Verified under Wine: the `.exe` starts, creates `maintenance.db` and serves the API. Not yet run on real Windows.
  - `CONTRIBUTING.md` lists `gcc` and MinGW-w64 as prerequisites.

## 2026-10-14 — Intervention photos on a missing intervention (issue #92)

- **Bug**: `resolveIntervention` returned `ctx.JSON(404, …)` as its error. That is `nil` once the response is written, so the photo endpoints kept going: an upload to a missing intervention wrote the file under `files/equipments/0/` plus an `intervention_files` row (inherited by whichever intervention later got that id), and every endpoint appended a second response to the 404.
- **Tests first** (`backend/tests/intervention_file_test.go`, written with the TDD skill at the HTTP API seam): a rejected upload leaves no file on disk and no photo on the intervention that later gets the id; upload, list, serve and delete answer the 404 alone.
- **Fix**: `resolveIntervention` now returns `ok bool`; callers return as soon as it is false.
- Verified with `make test-backend`, `go vet`, gofmt, and curl against a running backend. `make build` not run end to end here (no `pnpm` on this machine; the frontend is untouched).

## 2026-10-14 — Hours baseline without a reading (issue #81)

- **Bug**: the hours baseline was the latest intervention's `hours_at`, falling back to `0`. Marking an hours-based task done without a reading made it overdue at once (1 500 h meter, 100 h interval: 1 500 ≥ 0 + 100).
- **Decision (option A, variant A2)**: the baseline is the most recent intervention on the task that has a reading. Never performed: `0`. Performed but never with a reading: no hours baseline, so the hours rule gives no `next_due_hours`, status, amount or urgency (months decides, or OK). Spec: `doc/data-model.md` "Hours baseline".
- **Refactor first** (no behaviour change): `logic.ComputeDueStatus` takes the task's interventions instead of only the latest, so the rule lives in one place; the now-unused `db.GetLastInterventionByTask` is gone.
- **Tests first** (TDD skill, two agreed seams): the three "Current behaviour" cases pinned by #66 in `due_status_rules_test.go` became the new rule plus "latest reading" cases; one `httptest` case in `backend/tests/task_due_status_test.go` (reading 1 450 then a reading-less log → `next_due_hours` 1 550, OK).
- **Review follow-up**: `enrichTask` discarded the error loading the task's interventions, so a DB failure counted from 0 and could show the task overdue. It now logs the error and leaves the due fields out (test first, `httptest`).
- Verified with `make test-backend`, `go vet`, gofmt, and curl against a running build. Frontend untouched (it already ignores a null `due_in_hours`); `make build` not run end to end (no `pnpm` here).

## 2026-10-15 — Next due date past the end of the month (issue #80)

- **Bug**: the next due date used Go's `AddDate(0, months, 0)`, which rolls an overflowing day into the next month: Jan 31 + 1 month gave Mar 3, Aug 31 + 6 months Mar 3, Feb 29 + 12 months Mar 1. Tasks done at a month's end were announced a few days late.
- **Decision**: clamp to the target month's last day (Jan 31 + 1 month = Feb 28, Feb 29 in a leap year). Spec: `doc/data-model.md` "Date baseline precedence".
- **Test first**: the five "Current behaviour" month-end cases pinned by #66 in `due_status_rules_test.go` now expect the clamped dates.
- **Fix**: `addMonths` helper in `logic/due_status.go`; no other code does month arithmetic (the frontend shows the backend's date).
- Verified with `make test-backend`, `go vet`, gofmt, and curl against a running build (task done Jan 31, monthly → `next_due_date` 2026-02-28). Frontend untouched.

## 2026-10-19 — Intervention form module (issue #73)

- **Triage**: #58 closed as a duplicate of #97 (quick log has no Location field). The spec change for #97 is approved and recorded on the issue; it waits for #74 so the field is added once, in the shared module.
- **Bug absorbed**: editing an intervention from the global History opened the form with no equipment: empty Task list, no Hours field, and Save disabled for an exceptional intervention.
- **Test first**: `frontend/tests/non-regression/history-edit-keeps-equipment.spec.ts` (Playwright), red on the old pages.
- **Module** (TDD skill, seams agreed: prefill, validation, request building, plus the Playwright spec): `src/lib/interventionForm.ts` with `prefill`, `selectEquipment`, `canSave`, `toRequest` and `save`, covered by `interventionForm.test.ts` in every test timezone. `FullInterventionModal` owns its state and saves through it; Equipment detail and History only open it for `{ new }` or `{ edit }`.
- **One hour-reading rule**: the reading is sent whenever the equipment tracks hours, `0` included (History used to send it only above 0). Picking an equipment prefills its current reading. Spec: `doc/gui/interventions.md`.
- Also fixed on the way: the edit form's Task select showed no selection, because `.value` was set before its options rendered; options now carry `selected`.
- **Review follow-ups on PR #98**: an edit of an intervention logged without a reading no longer saves `0 h` (which would have become the task's hours baseline after #81); the form's reading is `number | null`. The form is now built when opened, outside the page's reactive expression, so the page's data arriving while it is open (a slow first load of History) no longer rebuilds it and wipes what was typed. Each landed test first: `interventionForm.test.ts` cases, `intervention-form-keeps-input-on-data-load.spec.ts`.
- **Tooling on this machine**: pnpm 10.14.0, Chromium and its system libraries, and a headless JRE (for `pnpm run generate:api`) are now installed, so the full frontend workflow runs locally.
- Verified with `pnpm test:unit`, `pnpm test` (41 Playwright specs), `pnpm run typecheck` and `pnpm run build`.

## 2026-10-19 — Quick log uses the intervention form module (issue #74)

- Stacked on PR #98 (#73), branch `refactor/issue-74-quick-log-module`.
- **Bug absorbed**: a refused Dashboard quick log showed "Failed to save intervention" instead of the backend's reason (the #51 fix had reached Equipment detail and History only).
- **Test first**: `frontend/tests/non-regression/dashboard-quick-log-error-shows-reason.spec.ts` (Playwright, a future date refused by the backend), red on the old Dashboard.
- **Module** (TDD skill, seams agreed: quick-log prefill and request in `interventionForm.test.ts`, plus the Playwright spec): a new `{ quickLog: { taskId } }` source fixes the task and takes its equipment, today's date and the equipment's current reading (none when it does not track hours).
- **One quick log**: `src/components/QuickLogModal.ts` prefills, validates and saves through the module; the Dashboard and Equipment detail build it when "Done" is clicked and only toggle it. On the Dashboard it now sits outside the page's reactive content, so a data reload cannot rebuild it.
- **Behaviour change**: an emptied Hours field in the quick log sends no reading (it used to send `0`). Spec: `doc/gui/interventions.md`.
- #97 (Location in the quick log) can now add the field once, in `QuickLogModal`.
- Verified with `pnpm test:unit`, `pnpm test` (42 Playwright specs), `pnpm run typecheck`, `pnpm run build` and `make build`.
- **Follow-up fix**: an equipment that tracks hours but has no reading yet no longer gets an invented reading of `0` in a new log, a quick log or after picking the equipment (saving untouched used to set the meter to 0, mark it fresh and hide the Dashboard reminder). The Hours field stays empty until the user fills it. Failing Vitest cases first (`interventionForm.test.ts`), then the fix in `startingReading`. Showing such an equipment as incomplete is #103.

## 2026-10-19 — Expiry tasks (issue #99)

- Stacked on PR #100 (#74), itself on PR #98 (#73); branch `feat/issue-99-expiry-tasks`.
- **Spec first** (decisions from the issue's grilling session, approved): the repo's first root `CONTEXT.md` (Expiry task, Interval task, Expiry date, Current expiry date), `doc/data-model.md` (Task kinds, Expiry rule, expiry urgency), `doc/gui/tasks.md`, `interventions.md`, `dashboard.md`, and ADR `doc/adr/0001-expiry-task-kind.md` (a separate kind, fixed at creation).
- **API**: `Task.kind` (`interval` | `expiry`, default `interval`; another kind on update is a 400, none keeps it), `Task.current_expiry_date` and `Intervention.expiry_date` (`format: date`); `due_trigger` gains `expiry`. Schema v8 adds the three columns; existing tasks become interval tasks.
- **Due status**: the latest intervention's expiry date, else the current expiry date, else overdue with no date. Due soon 30 days before, overdue from the date itself (as the months rule). Urgency (today − fitted) ÷ (expiry − fitted); none with only a current expiry date; the largest double for a part fitted already expired, so it tops the overdue tasks.
- **Tests first** (TDD skill, agreed seams): table-driven `due_status_expiry_test.go` and ranking cases in `urgency_rank_test.go`; `httptest` contract tests in `backend/tests/expiry_task_test.go`; `interventionForm.test.ts` cases for the expiry date in the full form and the quick log; one Playwright happy path, `expiry-task-happy-path.spec.ts`.
- **Frontend**: the quick log, full form and edit form show a required Expiry date for expiry tasks; the task form picks the kind on create, shows it as text on edit, and asks for the current expiry date only while the task has no intervention. Timing text: "Expires in N days", "Expires today", "Expired N days ago", "no expiry date"; trigger summary "On expiry date".
- Verified with `go test ./...`, `go build`, `pnpm test:unit`, `pnpm test`, `pnpm run typecheck`, `pnpm run build` and `make build`.
- **Follow-ups** (after review): merged PR #100's no-reading fix. Logging a replacement (or editing an intervention onto an expiry task) now clears the task's current expiry date in the same transaction, so deleting every intervention leaves the task overdue with no date and the task form asks for the date again (user decision; showing it as incomplete is #103). Spec in `doc/data-model.md` and `doc/gui/tasks.md`, failing `httptest` cases first in `expiry_task_test.go`, then the fix in `internal/db/intervention.go`. The quick log and full form share one `expiryDateField` (`src/components/ExpiryDateField.ts`); `DueStatus` comments now cover the expiry rule.
- **More tests** (all passing at once): `httptest` cases for moving an intervention between task kinds and updating a missing task (404) in `expiry_task_test.go`; the repo's first migration test, `internal/db/migrations_test.go`, opens a schema v7 database and checks an existing task migrates to an interval task with no current expiry date and its intervention with no expiry date.

## 2026-10-19 — Location in the quick log (issue #97)

- Branch `fix/issue-97-quick-log-location`.
- **Spec first** (approved on the issue): `doc/gui/interventions.md` Quick log gets an optional Location between Hours and Done by; the "not asked in quick mode" line goes.
- **Test first**: `frontend/tests/non-regression/quick-log-asks-for-location.spec.ts` (Playwright, Dashboard "Done": labels in order Date, Hours, Location, Done by, Notes; the saved intervention carries the trimmed location), red on the old modal. No new Vitest case: `interventionForm.test.ts` already covers the trimmed location and a blank one omitted from a quick log.
- **Fix**: `QuickLogModal` renders the Location field; the module already sent it.
- Verified with `pnpm test:unit`, `pnpm run typecheck`, `pnpm run build`, `pnpm test` (44 Playwright specs) and `make build`.

## 2026-10-19 — Reject a negative hour reading (issue #102)

- Branch `fix/issue-102-reject-negative-hours`. Spec in `doc/data-model.md` ("A reading is never negative"), `minimum: 0` in `openapi.yaml`.
- **Tests first**: `backend/tests/negative_hours_test.go` (`httptest`), red on `main` for every path: log (standard and exceptional) and edit an intervention, create an equipment, turn the hour-meter on, "Update hours". Each asserts a 400 whose reason says the reading cannot be negative, and that nothing was stored.
- **Fix**: `hourmeter.CheckReading` / `ErrNegative`, used by every explicit reading and by `validateIntervention` for `hours_at`; equipment creation checks before the row is written.
- The intervention forms already show the backend's reason (`save()` in `interventionForm.ts`). The equipment create form and "Update hours" page still show a generic error message.
- Verified with `go test ./...`, `go build`, `pnpm test:unit`, `pnpm run build` and `make build`.
- **Follow-ups** (after review): the reason is exactly "Hours cannot be negative" on every path (no `hours_at:` prefix); equipment create and edit also refuse a negative `hours` they would ignore (no hour-meter, or an edit that does not turn it on). The equipment create modal and "Update hours" now show the backend's reason (`extractErrorMessage`); "Update hours" rendered its error flash statically, so it showed no error at all before. The equipment edit form already showed the reason. Tests first: new `httptest` cases in `negative_hours_test.go` and `frontend/tests/non-regression/equipment-hours-error-shows-reason.spec.ts` ("Update hours" cannot send a negative value from the UI, so it is pinned with a reading raised elsewhere while the page is open). Existing negative data is left as is. Verified with `go test ./...`, `pnpm test:unit`, `pnpm run build`, `pnpm test` (46 specs) and `make build`.

## 2026-10-19 — Never lower the hour-meter reading silently (issue #70)

- Branch `fix/issue-70-never-lower-reading-silently`; decisions from the issue's agent brief (maintainer grilling session).
- **Spec first**: `doc/data-model.md` ("What changes the reading", new "Reading in doubt" and "Correct reading"), `doc/gui/interventions.md` (delete copy, the question), `doc/gui/equipments.md` ("Correct reading" flow and header action), `doc/gui/history.md`; `openapi.yaml` adds `PUT /equipments/{id}/hours/correction`.
- **Design choice**: the frontend detects the doubt (`src/lib/readingDoubt.ts`), from the equipment and interventions the page already holds; the delete and edit endpoints are unchanged. The backend only gains the correction path (`hourmeter.Correct`, the one path allowed to lower).
- **Tests first** (TDD, agreed seams): `httptest` in `backend/tests/hourmeter_test.go` (delete keeps the reading; correction lowers, refreshes freshness, refuses negative / non-tracking / unknown); Vitest `readingDoubt.test.ts`; Playwright `delete-intervention-asks-about-reading.spec.ts`.
- **Frontend**: after a delete or an edit that leaves the reading in doubt, `ReadingDoubtModal` asks Keep (default, focused) or Correct; "Correct reading" page at `/equipments/{id}/edit/hours/correct?hours=`, also linked from the equipment header.
- **Follow-ups** (maintainer review, after merging #105): `hourmeter.Correct` uses #102's `CheckReading`, so a negative correction gets the same 400 and "Hours cannot be negative". No question when another intervention left on the equipment still recorded the current reading (rule changed in `doc/data-model.md`, "Reading in doubt"). Stale page guard: the question is asked only if the reloaded reading still equals the one in doubt (`stillInDoubt`). The question plumbing is shared (`readingQuestion()` in `ReadingDoubtModal.ts`). Tests first: Vitest cases in `readingDoubt.test.ts`, red before each fix; Playwright `edit-intervention-asks-about-reading.spec.ts` (edit 500 h down to 450 h asks, Correct prefilled with 450, on both pages) pins existing behaviour.

## 2026-10-30 — Done opens the full intervention form, prefilled (issue #107)

- Branch `feat/issue-107-done-opens-full-form`; decision and acceptance criteria from the issue.
- **Spec first**: `doc/gui/interventions.md` drops the "Quick log" entry mode. Done opens the one intervention form prefilled: the row's equipment and task, today, the current reading or empty, and an expiry date that is empty and required. The flow and the layout sketch are updated, and so are `dashboard.md`, `tasks.md`, `equipments.md` and a line in `data-model.md`.
- **Tests first** (TDD, agreed seams): Vitest `interventionForm.test.ts` quick-log cases now use the `done` source (red: unknown source). Playwright `done-opens-full-form-prefilled.spec.ts` covers the Dashboard (equipment, task, today and hours prefilled; location saved; row leaves) and Equipment detail (no picker, no reading invented, list refreshes). It replaces `quick-log-asks-for-location.spec.ts`. `dashboard-done-error-shows-reason.spec.ts` and `dashboard-done-defaults-to-local-date.spec.ts` are the renamed quick-log specs, and `mark-done-modal-stays-open.spec.ts` was moved to the full form. All were red before the change.
- **Implementation**: `FullInterventionModal` opens with `{ done: { taskId } }` from both pages. `QuickLogModal` and the `quickLog` source are removed. A new log leaves no reading in doubt, so the #106 question still comes only after an edit.
- **Surprise, fixed separately (issue #109)**: the Dashboard did not drop a task marked done while another equipment still had a due task (also on `main` with the quick log). The due list's blocks and rows were static arrays inside a reactive slot (Arrow.js Gotcha 9). Test first: `dashboard-refreshes-with-other-due-tasks.spec.ts`, red, then the fix in `DashboardPage.ts`.
- Verified with `go test ./...`, `pnpm test:unit`, `pnpm run typecheck`, `pnpm run build`, `pnpm test` (53 specs) and `make build`.

## 2026-11-18 — Equipment groups (issue #112)

- Branch `feat/issue-112-equipment-groups`; decisions from the issue's grilling session.
- **Spec first** (approved): `doc/data-model.md` (Group, "Group membership"), `doc/gui/equipments.md` (sections, section header, the Group picker, "Manage a group"), `doc/gui/history.md` (group filter). ADR 0002 records every decision of the issue; `CONTEXT.md` gains **Group**. Decisions added on approval: default icon 🗂️; an equipment edit replaces `group_id` (absent = no group), so the detail-header icon picker sends it back; ties sort a group before a same-named equipment; "+ New group" creates the group at once.
- **Tests first** (TDD, agreed seams): migration test `TestMigrateV8_ExistingEquipmentHasNoGroup`; `httptest` contract in `backend/tests/groups_test.go` (create, name rules on create and rename, `group_id` on equipments, delete ungroups); Vitest `src/lib/equipmentGroups.test.ts` (list order, card and header status, History filter); Playwright `equipment-groups.spec.ts`. Each slice was red first.
- **Backend**: migration v9 (`groups`, `equipments.group_id`); `internal/db/group.go`, `internal/handlers/group.go`; equipment create/edit refuse an unknown group before storing anything. Deleting a group nulls `group_id` in the same transaction. The seed adds a "Winches" group.
- **Frontend**: `src/lib/equipmentGroups.ts` holds the rules; `GroupPicker` component; the Equipments list renders sections as panels with a ⋯ menu; `IconPicker` takes a default icon and a menu-item variant; the History filter has Groups / Equipments headings (equipment option values unchanged).
- **Surprise, fixed with its test**: after "+ New group" and a cancelled form, the list re-rendered without a reload and duplicated cards: Arrow matched the list blocks by position and kept their static content (Arrow.js Gotcha 9). The blocks are now keyed by render generation. Test first: the "form cancelled" case in `equipment-groups.spec.ts`, red without the keys.
- The Playwright global setup now also deletes groups (an equipment delete leaves them).
- Checked in the browser (Chrome DevTools MCP): sections, collapse, rename, change icon, duplicate name, "+ New group" then cancel, History filter, phone width; no console errors.
- Verified with `go test ./...`, `pnpm test:unit`, `pnpm run typecheck`, `pnpm run build`, `pnpm test` (58 specs: 56 pass; `dashboard-refreshes-with-other-due-tasks` and `done-opens-full-form-prefilled` fail on dates where a month ahead is 30 days or less, unrelated to this branch) and `make build`.

## 2026-11-18 — Decommissioned equipment (issue #113)

- Branch `feat/issue-113-decommission-equipment`; decisions from the issue's grilling session, all recorded in ADR 0003 (with the alternatives rejected); `CONTEXT.md` gains **Decommissioned equipment**.
- **Spec first** (approved): `doc/data-model.md` (`decommissioned_at`, "Decommissioning" with its date rules, "Decommissioned equipment: never due", ranking), `doc/gui/equipments.md` (Show decommissioned, dimmed card, section count and message, header badge, Info tab, "Flow: Decommission an equipment"), `dashboard.md`, `history.md`, `interventions.md`, `tasks.md`. Decisions added on approval: the date is edited in the edit form (the Info tab is read-only) and not offered by the create form; Show decommissioned is remembered per browser; a task of a decommissioned equipment has none of the computed due fields; an edit without the date puts the equipment back in service, so the detail-header icon picker sends it back; "in the future" means after today in UTC+14, so the API never refuses the user's today.
- **Tests first** (TDD, agreed seams), each slice red first: Go logic `TestComputeDueStatusDecommissionedEquipment`; `httptest` `backend/tests/decommissioned_equipment_test.go` (round trip on every endpoint, back in service, date rules on edit and create); Vitest `equipmentGroups.test.ts` (hidden / shown, card and section status), `hourMeterFreshness.test.ts`, `interventionForm.test.ts` (picker order and labels), `decommissioning.test.ts` (labels, edit-form date rule); Playwright `decommissioned-equipment.spec.ts`.
- **Backend**: migration v10 (`equipments.decommissioned_at`); `ComputeDueStatus` returns no status for a decommissioned equipment; equipment create/edit check the date before storing anything.
- **Frontend**: `src/lib/decommissioning.ts` and `src/lib/hourMeterFreshness.ts` hold the rules. `equipmentList` takes `showDecommissioned` and counts the hidden ones per section. `equipmentStatus` gives no badge when no task has a due status: it used to say OK, and the Tasks tab defaulted a missing status to OK too. The seed adds a decommissioned outboard.
- **Specs touched**: `date-shifts-back-east-of-utc` and the two `confirm-tracks-modal-*` specs found "the" date input of the edit page, which now has two; they use the commissioning date's label.
- Checked in the browser (Chrome DevTools MCP, built binary on a scratch DB): hidden by default, Show decommissioned (dimmed card in its group, muted badge and date), header badge, Info tab, Tasks tab without indicator, edit form, phone width.
- Verified with `go test ./...`, `pnpm test:unit`, `pnpm run typecheck`, `pnpm run build`, `pnpm test` (59 specs: 57 pass; `dashboard-refreshes-with-other-due-tasks` and `done-opens-full-form-prefilled` still fail on dates where a month ahead is 30 days or less, also without this branch's changes) and `make build`.

## 2026-11-18 — Calendar-proof Dashboard Done specs (issue #116)

- Branch `fix/issue-116-calendar-proof-done-specs`. Not a product bug: by the 30-day due-soon margin, a monthly task done today is due soon at once whenever next month's date is 30 days away or less, so `dashboard-refreshes-with-other-due-tasks` and the Dashboard test of `done-opens-full-form-prefilled` failed in February, April, June, September and November.
- **Red**: the existing specs on `main` (CI run 44442860459, and locally today: both `toHaveCount(0)` received 1).
- **Fix (tests only)**: the task marked Done is yearly (`months_interval: 12`), through a parameter on each spec's helper: overdue before Done from its old intervention, OK right after in any month. The monthly due-soon task and the Equipment detail test are unchanged.
- Verified with `pnpm test` (59 specs, all pass), `pnpm test:unit`, `pnpm run typecheck` and `pnpm run build`.

## 2026-11-19 — Release v0.8.0

Tagged `v0.8.0` on `main` (4125b2d) and pushed the tag. The release pipeline (run 44451097736) passed every job, built the Linux and Windows binaries, and published the [GitHub release](https://github.com/vtellier/OpenMaintenance/releases/tag/v0.8.0) with auto-generated notes.

Changes bundled in this release (since v0.7.0):
- **Expiry tasks** (issue #99): a part is due on the expiry date printed on it.
- **Never lower the hour-meter reading silently** (issue #70): after a delete or an edit, the app asks whether to keep the reading; **Correct reading** added. Negative readings are refused (issue #102).
- **Done opens the full intervention form, prefilled** (issue #107), replacing the quick log; the Dashboard drops a task marked done while other due tasks remain (issue #109).
- **Equipment groups** (issue #112): sections on the Equipments list, a Group picker, and a History group filter.
- **Decommissioned equipment** (issue #113): it keeps its history, its tasks are never due, and it is hidden from the Equipments list unless "Show decommissioned" is checked.
- Intervention form refactors (issues #73, #74), an optional Location on Done (issue #97), the Windows build with cgo (issue #86), and calendar-proof Dashboard Done specs (issue #116).

The database schema goes from version 7 to 10 (migrations are forward-only): once v0.8.0 has opened a database, older binaries refuse it.

CI note: `build-frontend` downloads the OpenAPI generator JAR from Maven Central on every run, and the PR #117 run was refused twice ("Your ip has exceeded rate limits", HTTP 429) before a re-run passed.

## 2026-11-24 — Larger equipment documents, and the upload error says why (issue #119)

- Branch `fix/issue-119-large-document-upload`. A 28.7 MiB Victron manual was refused with a generic "Failed to upload document": documents were capped at 25 MB, and the Documents tab dropped the server's 413 reason.
- **Reproduced** with `curl` against a backend built into the scratchpad (its own DB): `413 {"error":"file exceeds the 25 MB limit"}`, nothing stored.
- **Spec first** (approved): `doc/file-storage.md` (documents 50 MB; the `error` text states the limit broken, built from the cap) and `doc/gui/equipments.md` (Documents tab: 50 MB, a refused upload shows the server's reason).
- **Tests first** (TDD, agreed seams), each slice red first: `httptest` `TestEquipmentFile_UploadsALargeManual` (40 MB → 201, listed) and `TestEquipmentFile_RefusesADocumentOver50MB` (51 MB → 413 "file exceeds the 50 MB limit", nothing listed); Playwright `equipment-upload-error-shows-reason.spec.ts`, with the upload POST stubbed to a 413 so no tens of MB go through the browser.
- **Fix**: `filestore.MaxDocumentSize` 50 MB; both 413s in `equipment_file.go` use a message built from it; the OpenAPI description says 50 MB (generated code unchanged); `onUploadChange` uses `extractErrorMessage`. Photos stay at 10 MB, and their 413 text is still a literal.
- Playwright ran against the scratchpad backend (reused by `webServer`), so the global setup's wipe never touched `backend/maintenance.db`.
- Verified with `go test ./...`, `pnpm test:unit`, `pnpm test` (60 specs, all pass), `make build`, and `curl` on the fixed backend (the 30,067,499-byte manual → 201; 51 MB → 413 with the new message).

## 2026-11-24 — Refuse to start when none of the attached files are found (issue #121)

- Branch `feat/issue-121-refuse-missing-files`. A database copied to a new `database.path` without its `files/` folder started normally: every document showed 0 B and the startup backup archived no files.
- **Spec first** (approved): `doc/configuration.md` gains "Moving your data"; `doc/file-storage.md` describes the startup check and rewrites the (still unimplemented) orphan cleanup so it is skipped when files are missing and moves orphans to `files/.orphans/` instead of deleting them.
- **Prefactor** (no behaviour change): `filestore.ResolveDBPath`, `BaseDir` and `FilesDir` are the one place the `files/` location is derived; `InitDB`, `BackupDB` and the handlers use them.
- **Tests first** at the agreed `db.InitDB` seam: all referenced files missing → error naming the DB path, the `files/` folder and the count, no archive written and an older backup untouched (red first); some missing → starts and warns with the count and first paths; none referenced → as before. The last two passed at once (the warning came with the refusal slice); a mutation dropping the warning made the first of them fail.
- **Fix**: `db.CheckFiles` (reads `equipment_files` and `intervention_files`, tolerates a DB from before attachments) runs in `InitDB` before the backup.
- Verified with `go test ./...`, `make build`, and the built binary on a scratchpad fixture DB: 2 referenced, 0 on disk → refused with exit 1 and no backup; 1 of 2 on disk → warning, backup, server up.
- **Review** (before merge): the startup check now takes the `files/` location from `filestore.BaseDir` like the backup and handlers; a single missing file reads "references 1 attached file, but it is not in …" (test first); the docs no longer describe #122 ("show as missing") and #123 (backup completeness) as if they were built; an unrelated research brief that had been swept into the docs commit was dropped (it stays in that commit's history, 9e7bd47).

## 2026-11-24 — A missing attached file says so in the app (issue #122)

- Branch `feat/issue-122-missing-file-in-app`. A document whose file was gone from disk showed **0 B** with a Download link that failed; a missing photo rendered as a broken image.
- **Spec first** (approved): the `File` table in `doc/file-storage.md` (`missing`, size 0 when missing), `doc/gui/equipments.md` (Documents tab) and `doc/gui/interventions.md` (photo placeholder).
- **API first**: `FileInfo.missing` (required boolean) in `openapi.yaml`, Go stubs and TS client regenerated (both gitignored).
- **Tests first** at the agreed seams, each red first where it could be: `httptest` `TestEquipmentFile_ListReportsAMissingDocument` and `TestInterventionFile_ListReportsAMissingPhoto` (missing true/false, real size, serve still 404); `TestMissingFile_CanStillBeDeleted` passed at once (deleting a missing file already worked; now pinned); Playwright `missing-file-says-so.spec.ts`, file lists stubbed with `page.route`, red on "0 B • …" and the broken `<img>`.
- **Fix**: `statFile` in the handlers sets `size` and `missing` (absent = `fs.ErrNotExist`, as the startup check of #121); the Documents tab shows "File missing on server" and drops Download; `InterventionPhotos` shows a placeholder tile and a placeholder in the delete confirmation, and does not open the viewer.
- Playwright ran against a scratchpad backend on :3001 (reused by `webServer`), so the global setup's wipe never touched `backend/maintenance.db`.
- Verified with `go test ./...`, `pnpm test:unit`, `pnpm run typecheck`, `pnpm test` (62 specs, all pass), `make build`, `curl` on a real missing document (`missing: true`, `size: 0`, serve 404) and a screenshot of the Documents tab.
- **Review** (before merge): merged `main` (#121); the list rows are reused by position, so after a delete a row kept the previous file's Download link, image or placeholder, or showed template source text. The missing/present branches are now reactive functions (arrow-js gotchas 8 and 9), pinned by four Playwright cases (test first). `doc/configuration.md` and the startup-check table in `doc/file-storage.md` now say missing files show as missing in the app and can be deleted. `pnpm test` 66 specs pass.

## 2026-11-24 — An incomplete backup never rotates a complete one away (issue #123)

- Branch `feat/issue-123-skip-rotation-incomplete-backup`, on `main` after #121 merged. A backup of a database whose attached files are partly missing lacked them, yet rotation still counted it and deleted the oldest backup, possibly the last one holding those files.
- **Spec first** (approved): the Backups section of `doc/configuration.md` (incomplete → log, rotation skipped, nothing deleted; the incomplete archive still counts toward `keep` later) and the startup-check section of `doc/file-storage.md`.
- **Tests first** at the agreed `db.BackupDB` seam with `keep: 2` and two older archives: incomplete (2 of 3 referenced files missing) → three archives, both older ones kept, log says "2 attached files" and "rotation skipped" (red first); complete → rotated to 2 (passed at once, current behaviour). Databases with no attached files are covered by the existing rotation tests.
- **Fix**: after writing the archive, `BackupDB` runs `CheckFiles` (the #121 check, no second implementation) on the snapshot it archived; any missing file, or a failed check, skips rotation with a log line.
- Verified with `go test ./...`, `make build`, and the built binary on a scratchpad fixture (`keep: 2`, two older archives): 1 of 2 files missing → three archives and the log line; file restored → next run rotated back to two.
- **Review** (before merge): merged `main` (#122). No code problem found: the check runs `CheckFiles` on the archived snapshot, a failed check skips rotation, `keep: 0` never checks or deletes. The Backups section now says that while files stay missing every start adds an archive, and that rotation resumes once the files are back or their entries are deleted in the app. Re-verified with the built binary (`keep: 2`, two older archives): 2 of 3 files missing → three archives and the log line; files restored → rotated to two. Left as specified: the incomplete archive still counts toward `keep`, so the first complete run after a restore keeps it and drops the older complete ones (the new archive holds every file).

## 2026-11-25 — Release v0.9.0, deployed on this computer

Tagged `v0.9.0` on `main` (536fad3) and pushed the tag. The release pipeline (run 45491677403) passed every job and published the [GitHub release](https://github.com/vtellier/OpenMaintenance/releases/tag/v0.9.0) with the Linux and Windows binaries.

Changes bundled in this release (since v0.8.0):
- **Larger documents** (issue #119): equipment documents up to 50 MB; a refused upload shows the server's reason.
- **Refuse to start when none of the attached files are found** (issue #121): a database moved without its `files/` folder stops startup before any backup is written.
- **A missing attached file says so in the app** (issue #122): `File.missing` in the API; "File missing on server" in the Documents tab, a placeholder for photos, and the entry can still be deleted.
- **An incomplete backup never rotates a complete one away** (issue #123).

No schema change: rolling back to v0.8.0 is safe.

Deployed to the local install (`openmaintenance.service`, `/opt/openmaintenance`, port 20100): binary installed as `openmaintenance-v0.9.0`, symlink repointed, service restarted. Before deploying, all 16 attached files the live database references were checked present. After the restart, `/api/version` answers `v0.9.0`, no missing-file warning was logged, and the startup backup (`database.20261125-082323.tar.gz`, 43.8 MB) holds the files.

## 2026-11-25 — One attachments module (issue #127)

- Branch `refactor/issue-127-attachments-module`, from an architecture review (candidate 1 of 5: deepen attached files into one module). A pure refactor: same routes, `File` object, status codes and messages.
- **Spec first** (approved): `doc/file-storage.md` describes the module, the deletion cascade and the check; task photos marked not implemented yet (#26); ADR 0004 records why the module sits below `db`; `CONTEXT.md` defines **Attachment**.
- **The module**, `backend/internal/attachments`: two kinds (document, photo) that differ only by data; callers name an owner; `Store` adds (cap, sniffed type, generated name, cleanup on failure), lists (with `missing`), opens for serving, deletes one, counts, deletes everything an owner has (rows through the caller's database or transaction, the directory once they are gone), moves an intervention's photos to another equipment (copy, then the caller's save and the path rewrite in one transaction, then delete the originals), and checks the referenced files for startup and the backup. Refusals carry their reason, built from the kind's cap.
- `db`'s equipment, task and intervention delete functions call the module; the handlers no longer remove directories. `filestore` keeps only where the data lives. Gone: the handlers' copies for documents and photos, `db/equipment_file.go`, `db/intervention_file.go`, `models.File`, `models.InterventionFile`, `filestore.CopyFile` and the path helpers.
- **Tests**: no assertion changed and none added; the existing `httptest` suites (upload, list, serve, delete, cascade, move and its rollbacks, missing files, startup check, backup) are the seam. Seven lines that read or seed attachment rows past the API now use the module's `List` or a raw `INSERT`.
- One error-path difference: a failure to read which interventions an equipment has, or to delete attachment rows, now answers 500 instead of being ignored. The rest of the cascade still ignores some errors and is not atomic (#128).
- Bugs found along the way, each its own issue: #128 (cascade not atomic), #129 (photo refusal not shown), #130 (Same hours records 0 h), #131 (intervention saved when its reading is not).
- Verified with `go test ./...` and `make build`.

## 2026-11-25 — Deleting an owner is all or nothing (issue #128)

- Branch `fix/issue-128-atomic-delete`, stacked on #127 and implemented by a subagent. Deleting an equipment, a task or an intervention ran its cascade one statement at a time, outside a transaction, and ignored most errors: a failure could leave rows behind while still answering 204, or answer 500 with part of the cascade already deleted.
- **Spec first:** "Entity deletion cascade" in `doc/file-storage.md`. Step 1 is one transaction: the owner, everything it owns and their attachment rows. Step 2 removes the directories after the commit. A failure rolls back everything and the API answers 500.
- **Test first** (`httptest`, `backend/tests/delete_cascade_atomic_test.go`):
  - Setup: an equipment with a document, a task with an intervention, and an exceptional intervention, each intervention with a photo.
  - A `RAISE(ABORT)` trigger makes one table's delete fail. There are 10 cases, one per owner and table.
  - Each case expects 500, with everything still served, listed and on disk.
  - 8 cases failed before the fix. The other 2 already passed, because the failing statement ran first; they stay as guards.
- **Fix:** `db/delete.go` runs each delete through `deleteInTx`, whose reads and writes all use the transaction, and removes files only after the commit. `DeleteInterventionsByTask` and `DeleteTasksByEquipment` are now unexported helpers that take the transaction.
- **Review:**
  - The built binary ran on seeded data.
  - A live `BEFORE DELETE ON interventions` trigger gave 500, with the equipment, its task, its document and its photo, and both files on disk, all still there.
  - Without the trigger the same delete answered 204 and left no rows and no directory.
  - One CI review note led to a comment on why the task loop finds no photo rows left.

## 2026-11-25 — A refused photo upload says why (issue #129)

- Branch `fix/issue-129-photo-refusal-reason`, implemented by a subagent. It is the photo twin of #119: `InterventionPhotos` caught every upload error and showed "Failed to upload photo", even when the backend had answered 413 or 415 with the reason.
- **Spec first:** the photo section of `doc/gui/interventions.md` now names the accepted images and the 10 MB cap, and says a refusal shows the server's reason.
- **Test first** (Playwright, `photo-upload-error-shows-reason.spec.ts`), with three cases:
  - a text file gets 415 from the real backend;
  - a 413 is stubbed, as #119 did;
  - a 502 with no reason keeps the generic message.
  
  The first two failed on the generic banner before the fix. The third guards the fallback.
- **Fix:** `onUploadChange` uses `extractErrorMessage(err, 'Failed to upload photo')`, as the Documents tab does.
- **Review:** merged `main` (#127, #128). Checked in Chrome against the built binary:
  - a text file shows "only JPEG, PNG, WebP and GIF images are allowed";
  - a real 10 MB+ PNG shows "file exceeds the 10 MB limit";
  - an upload that failed at the network level shows the fallback.
  
  The spec header now names the fix commit.

## 2026-11-25 — No "Same hours" for an equipment with no reading (issue #130)

- Branch `fix/issue-130-no-same-hours-without-reading`, implemented by a subagent. An equipment that tracks hours but has no reading yet showed in the Dashboard banner with a **Same hours** button. One tap recorded `0 h`, a reading the user never entered.
- **Spec first:** `doc/gui/dashboard.md` (the banner, and the "Dismiss the reminder" flow) and `doc/data-model.md` (freshness) now say Same hours confirms the current reading, so it is offered only when there is one.
- **Test first:**
  - Vitest on a new `sameHoursReading(eq)` in `lib/hourMeterFreshness.ts`, covering 1245 h, an entered 0 h, and no reading.
  - A Playwright spec, `dashboard-no-same-hours-without-reading.spec.ts`. It failed on the unfixed page because the Same hours button was present.
  - The #34 spec tapped Same hours on an equipment with no reading, so it relied on the bug. It now starts from a 120 h reading made to look 10 days old.
- **Fix:** the page offers Same hours only when `sameHoursReading` returns a reading, and sends that reading. The old `eq.hours ?? 0` is gone.
- **Review:**
  - Merged `main` (#127, #128, #129).
  - The button slot switches between `null` and a template, so it is now rendered through a function slot (arrow-js gotchas 8 and 9). This is safe either way today, because rows with no reading always sort first.
  - Both dashboard specs pass.
  - Checked in Chrome on seeded data plus an equipment with no reading. Its row shows only Update. Same hours on the Yanmar moved it to the fresh group, and the row with no reading kept only Update.

## 2026-11-25 — An intervention and the reading it raises are saved together (issue #131)

- Branch `fix/issue-131-intervention-and-reading-together`, implemented by a subagent and stacked on #127. Logging or editing an intervention stored it first, then raised the equipment's hour-meter reading. A failure of the second step was only logged, and the API still answered 201 or 200.
- **Spec first:** a bullet under the intervention side effects in `doc/data-model.md`.
- **Test first** (`httptest`, `backend/tests/intervention_reading_together_test.go`): a `BEFORE UPDATE OF hours ON equipments` trigger makes the reading write fail, in three cases:
  - log: 500, no intervention, and the reading and its freshness unchanged;
  - edit: 500, and the intervention unchanged;
  - move to another equipment: 500, and the intervention and its photo stay on the first equipment.
  
  All three failed before the fix, which answered 201 or 200.
- **Fix:**
  - `hourmeter.RecordIntervention` takes the caller's `*sql.Tx`, and any error aborts it.
  - `db` gains `InTx`, `CreateInterventionTx`, `GetEquipmentTx` and `SetEquipmentHoursTx`.
  - The handlers save the intervention and record its reading in one transaction. For a move, that is the attachments module's move transaction.
  - `db.UpdateIntervention`, which committed on its own, is gone, so an edit cannot be saved without its reading.
- **Review:**
  - Merged `main` (#128, #129, #130); `deleteInTx` from #128 is now built on `InTx`.
  - Checked on the built binary with seeded data and a live trigger on the reading write. Logging answered 500 with no intervention added and the reading unchanged.
  - Moving an intervention with a photo to another equipment answered 500. The intervention, its photo and the target's reading stayed put.
  - With the trigger dropped, logging added the intervention and raised the reading (512 → 532). The move put the photo under the new equipment and raised that equipment's reading (230 → 532).

## 2026-11-25 — `make seed` refuses a database that already holds data (issue #140)

- Branch `fix/issue-140-seed-refuses-seeded-db`, implemented by a subagent. A second `make seed` on the same database created the first equipments again, then stopped on a 409 for the Winches group. That left duplicates and half the demo data.
- **Decision:** seed refuses up front instead of reusing what exists.
- **Refactor:** seeding moved from `main` into `run(baseURL, client, out)`, which returns its first error instead of exiting.
- **Test first** (`backend/cmd/seed/main_test.go`): it runs the seeder against the real API on a temp DB over `httptest`. On an empty database it seeds 6 equipments and 1 group. A database that was already seeded, or holds only a group or only an equipment, must make it fail with the counts and send no POST. Before the fix, a second run sent 25 POSTs and then hit the 409.
- **Fix:** before creating anything, `run` lists the equipments and groups and refuses when either is not empty. No new endpoint.
- **Docs:** CONTRIBUTING, README, the run-openmaintenance skill and the review-pr command now say seed needs an empty database.

## 2026-11-25 — Attachment storage hardening (issue #138)

- Branch `fix/issue-138-attachment-store-hardening`, implemented by a subagent. Three weaknesses in `internal/attachments/store.go`, found by inspection.
- **Spec:** the upload and serve steps in `doc/file-storage.md`.
- **Test first** (in-package, `backend/internal/attachments/store_test.go`): two package-internal swap points, `createFile` and `randSource`, make the stored file's sync or close fail, or the random source fail. All three cases failed before the fix, because `Add` stored the attachment anyway.
- **Fix:**
  - `Add` syncs the stored file and checks its close, as `copyFile` does. On failure it removes the file and inserts no row.
  - `randomName` returns an error instead of the fixed name `file`, and `Add` fails with it.
  - Reading each attachment's type from disk in `List` and `Open` is kept as an accepted cost: an owner has few files, and storing the type would need a migration. A comment beside `attachment()` says so.

## 2026-11-25 — The 10 MB photo cap has a backend test (issue #137)

- Branch `test/issue-137-photo-cap-test`, implemented by a subagent. The document cap had a 413 test, the photo cap had none; #129's frontend spec stubs the 413.
- **Tests** (`httptest`, `backend/tests/intervention_file_test.go`), on PNGs padded to size so they are refused for size, not type:
  - 10 MB + 1 byte: 413, body exactly `{"error":"file exceeds the 10 MB limit"}`, an empty photo list and no file under `files/`;
  - exactly 10 MB: 201, listed at 10485760 bytes.
- Both pass on current code, so no fix was needed. Raising the cap to 11 MB by hand turned the first test red.

## 2026-11-25 — Deleting a photo logs no Arrow.js error (issue #139)

- Branch `fix/issue-139-arrow-expression-pool`, implemented by a subagent. Deleting a photo tile logged `TypeError: expressionPool[effect] is not a function` from Arrow.js. The Documents tab was not affected.
- **Test first** (Playwright, `missing-file-says-so.spec.ts`): the four row-reuse delete cases collect `pageerror` events and expect none. Both photo cases failed before the fix.
- **Root cause:** `InterventionPhotos` cleared `deletingName` in a `finally` after the reload. Each tile's Delete button watches it. The reload had already re-rendered the grid, but Arrow tears the dropped tile down a microtask later. Clearing the flag in between queued that tile's watcher. Arrow's `watch()` stop does not remove an already-queued rerun, so the watcher then ran on a released expression slot and threw.
- **Fix:** clear `deletingName` before the reload; the error path clears it and returns. New arrow-js gotcha 10 describes the pitfall and the upstream cause.
- **Follow-up:** #145 lists the other handlers that reset a flag in a `finally` after a reload, the same shape as this bug.

## 2026-11-25 — The Playwright suite passes five runs in a row (issue #147)

- Branch `test/issue-147-stable-suite`, implemented by a subagent. Step 0.1 of the React migration (epic #146): the suite must be trusted before it proves the port.
- **Five runs on `main`:** 70/70 passed each time, with no retries configured. No spec was found flaky.
- **`waitForTimeout` removed:** "a slow page-load status does not overwrite a newer check result" (`manual-update-check.spec.ts`) slept 300 ms to give the page time to apply the late GET it must ignore. It now waits for a sign that the page has handled that response: an init script wraps `fetch`, and once the page has read the JSON it marks `<html>` after a 0 ms timer, an animation frame and a `MessageChannel` message. The first hop covers Arrow's microtask re-render; the last covers React's scheduler, which renders in a posted-message task (review finding: a 0 ms timer alone could beat it). Removing the app's `checkStarted` guard by hand turns the test red, at the `toBeVisible` after the mark. A time-sliced or timer-deferred render could still land after the mark, so 1.3 (#157) must repeat that guard-removal check under React. `frontend/tests/` holds no `waitForTimeout` now, and gotcha 8 of the non-regression-test skill says why.
- **Two failed local runs had a cause outside the suite:** the laptop's Wi-Fi dropped and reconnected every few seconds. Chromium then aborts even `localhost` requests (`net::ERR_NETWORK_CHANGED`), so pages never loaded. Five later runs on a steady network passed, and the suite passed in five Pipeline runs on the branch. The PR lists both sets.
- **Pipeline runs on the branch:** six dispatched, one after the other. The suite ran in five of them and passed 70/70 each time. Three runs still failed, all at "Generate TypeScript API client": Maven Central answered 429 when the openapi-generator jar was downloaded. One of those three stopped `test-frontend` before the suite ran. #164 tracks caching the jar.
- **Review round:** the update-status mark now waits for a timer, an animation frame and a posted message, so it also holds for a React re-render (see above). On that commit (`a7653ba`), the PR's own Pipeline run and four dispatched after it, one after the other, all passed: every job green, the suite 70/70 each time, no 429. That is five consecutive CI runs of the suite. Later commits on the branch change docs only.

## 2026-11-25 — Any page error or console error fails a Playwright test (issue #148)

- Branch `test/issue-148-fail-on-console-errors`, implemented by a subagent. Step 0.2 of the React migration (epic #146): after the cutover, React's warnings and uncaught exceptions must fail the suite.
- **Fixture:** `frontend/tests/fixtures.ts` extends Playwright's `test`. It overrides `context` to collect every uncaught page error (`weberror`, the `pageerror` of any page in the context) and every console message of type `error`, and fails the test with the list at teardown. All 41 specs import `test` and `expect` from it; none imports `@playwright/test` any more.
- **Declared errors:** `expectErrors(...)` declares what a test provokes on purpose. `failedRequest(path, status)` matches Chromium's "Failed to load resource" console error for that request path only. Every declared error must be logged at least once (polled for up to 2 s at teardown), and any other error still fails the test.
- **What the app logged during the suite:** only failed requests, all on purpose: 12 tests across the `*-error-shows-reason` specs, `manual-update-check` (aborted check) and `update-status-not-shown-when-check-pending` (aborted status). They now declare them. No `console.error` call and no uncaught exception, so no issue was opened and no app code changed.
- **Test-data fix:** the two row-reuse photo cases in `missing-file-says-so.spec.ts` stubbed a "present" photo whose bytes were not on the backend, so its `<img>` 404'd. The stub now serves a 1×1 PNG. Their local `pageerror` collector is gone: the fixture does that job. Bringing the #139 bug back by hand still fails both cases, listing `expressionPool[effect] is not a function`.
- **Checks:** a deliberate `console.error` and a deliberate uncaught error in `entry-client.ts` each failed the specs and were listed (then removed); a declared error that never happens fails too. The full suite passed three runs in a row, 70/70. The specs type-check with a scratch tsconfig that adds `tests/` (one stale `createTreeWalker` argument fixed); `pnpm run typecheck` still covers `src/` only.
- **Review round:** the reviewer's full runs failed on Google Fonts requests (`net::ERR_NETWORK_CHANGED` on `fonts.gstatic.com`), which the fixture now counts as errors. The fixture keeps the suite off the internet: it answers the Google Fonts stylesheet with an empty one, so no font file is requested, and blocks any other request off `localhost`/`127.0.0.1` (a blocked request fails the test every time instead of only when the network flaps). Requests to the app are not routed. Before the check it also waits one frame and one task on each open page, so an error thrown just after the last step is caught; a never-logged declaration and undeclared errors are now reported together; matchers are normalised once. The skill and the test README say so, plus how React warnings arrive (`%c%s` unapplied). Local: full suite 70/70 twice, about 30 s a run instead of 1.1 min; a deliberate `console.error` still fails `smoke` and a declaring error spec.

## 2026-11-25 — Specs find elements by role, label or text (issue #149)

- Branch `test/issue-149-role-selectors`, implemented by a subagent. Step 0.3 of the React migration (epic #146): the specs must check behaviour, not Arrow.js's markup.
- **Locators:** the tag-name and descendant locators on 48 lines of 18 specs now use `getByLabel`, `getByRole`, `getByPlaceholder` or a single class, scoped by chaining (`page.locator('.modal').getByLabel('Date', { exact: true })`). `select.nth(0)`/`nth(1)` became the Equipment and Task labels; `img` and `option` became `getByRole('img')` and `getByRole('option')`; `'.a, .b'` became `.or()`; `html` became `:root`. Both progress-page `git grep` patterns, run over every file under `frontend/tests`, return nothing (after the review round; before it, the bare-tag pattern caught the test README's own `locator('select')` example). The one tag left is `body` in `smoke.spec.ts`, the document itself.
- **App:** `aria-label`s, no visible change: Equipment, Task, Date and Hours in `FullInterventionModal`; Date of commissioning and Initial hours in the add-equipment modal; Current hours on the edit page; New hours on the hours page. The two file inputs already had a name from their wrapping label (`+ Add photo`, `+ Upload document`).
- **Skill:** the non-regression-test skill's "Locators" section states the rule (role, label or text first; a single class when there is no role; no tag names, no nesting, no position) and the two grep patterns.
- **Checks:** every `expect` line keeps its matcher and arguments; only the locator inside changed. The full suite passed three runs in a row, 70/70. `pnpm run build`, `pnpm run typecheck` and a `tsc --strict` pass over `tests/` succeed.
- **Review round:** the test README describes its bad-selector examples in words, so the bare-tag pattern no longer matches it, and the skill says the patterns cover every file under `frontend/tests` (as the progress page counts them) and that prose must not write a bad selector as a `locator(...)` call. The intervention form's Location input got `aria-label="Location"` and the spec finds it by that label instead of its placeholder. The skill's chrome-devtools example now uses a locator that works in this app (`getByPlaceholder('e.g. Main Engine')`), and it notes that an image counted with `getByRole('img')` must keep a non-empty `alt`. `body` in `smoke.spec.ts` stays the one accepted tag. Full suite 70/70; both patterns at zero.

## 2026-11-25 — The Playwright suite covers the screens it missed (issue #150)

- Branch `test/issue-150-cover-missing-screens`, implemented by a subagent. Step 0.4 of the React migration (epic #146): a cutover silently drops any behaviour no test checks.
- **Flow map:** `frontend/tests/non-regression/README.md` maps every flow of the seven `doc/gui/` files to the specs that check it, or lists it as uncovered with the reason (not built yet: Localisation, task photos, the optional 5-year date warning; rules checked by Vitest instead: banner order, decommissioned task order, reading-doubt exceptions; the third-party emoji grid; two small corners of features otherwise covered). It also lists where the app and the doc word things differently; no spec relies on those words.
- **New specs (16 files, 51 tests, 5 of them `fixme`):** deleting an equipment, Update hours (header, banner, same value, lower value), Correct reading (header, `?hours=`, Cancel), the navigation, the mobile tab bar and phone layout, cards and detail tabs, adding and decommissioning an equipment, documents, group rename and icon, task edit and delete, History logging, date range and table layout, intervention photos and a lower reading, the hour-meter turned back on, Settings, and the empty states (lists stubbed, since the run shares one database).
- **Mobile project:** `playwright.config.ts` adds `mobile` (Pixel 7, on Chromium, the browser CI installs). It runs `smoke`, `navigation` and `mobile-*.spec.ts` only; the desktop project runs everything else, as before. `pnpm test` runs both, so CI needs no workflow change.
- **Bugs found, pinned as `test.fixme`, not fixed here:** #168 the floating + button never shows on a phone (a later `.fab { display: none }` rule wins); #169 the equipment delete confirmation does not mention attached files; #170 History says "No interventions match your filters" when nothing is logged; #171 turning the hour-meter off does not warn; #172 no inline warning for a lower intervention reading.
- **Checks:** the full suite passed three runs in a row: 126 tests, 120 passed, 6 skipped (the 5 `fixme` and the desktop-only brand link on mobile), about 56 s a run against 30 s for the 70 tests before. `pnpm run build`, `pnpm run typecheck` and a `tsc` pass over `tests/` succeed; both selector patterns are at zero over `frontend/tests`. One earlier run failed on `net::ERR_NETWORK_CHANGED` (local network), and one on a new spec's "Oil change" task name that an older spec's unscoped `getByText('Oil change')` also matched; the new specs' names were changed.
- **Review round:** the hour-meter toggle's checkbox is named "This equipment has an hour-meter" and covers its switch (transparent, no visible change), so every spec checks it by role instead of clicking the decorative `.toggle-slider`; the floating + button is named "Add equipment". The phone spec taps whichever add control shows, since the doc does not say whether a phone keeps the header button (asked on #168). The #171 `fixme` now checks the warning about the hours-interval tasks, that confirming saves and keeps the reading, and that Cancel keeps the hour-meter on; the #172 one ties the warning to the 200 h reading. The flow map gained the flows it missed (No equipments in service, the banner's equipment link, decommissioned task rows keeping their actions, the ⓘ tooltip, no date rule against decommissioning, exceptional entries like any other) and no longer over-claims the Group picker or the decommissioned rows. A new `group-picker.spec.ts` found that Cancel on "+ New group" shows "No group" while the form still saves the earlier group (#175); a portrait tablet getting the top navbar is #174, which may be a doc error. Setup goes through one checked `apiPost` in `fixtures.ts`; layout checks retry with `expect.poll`; the skill has a flow-spec template. Full suite twice: 136 tests, 127 passed, 9 skipped.

## 2026-11-25 — The Playwright suite runs against the production build (issue #151)

- Branch `test/issue-151-suite-on-prod-build`, implemented by a subagent. Step 0.5 of the React migration (epic #146): users run the Go binary with the built frontend embedded, and React's dev mode behaves differently from production (StrictMode runs effects twice in development only), so the cutover has to pass against both.
- **One setting:** `frontend/tests/target.ts` reads `OM_TEST_BASE_URL`. Unset, nothing changes: Vite on :5173, the backend on :3001, started or reused by `webServer`. Set to an origin, Playwright starts and reuses no server, and `baseURL`, the global setup's wipe, the fixtures' `API` and the new `BACKEND_URL` all point at it. The 35 specs that declared their own `API = 'http://127.0.0.1:3001/api'`, and the delete spec's `BACKEND`, now import them from `../fixtures`; no spec writes a host or a port. The global setup's old `API_BASE_URL` override is gone. The offline guard also lets the target's host through.
- **`pnpm test:prod`** (`frontend/scripts/test-prod.sh`): runs `make build`, copies the binary into a fresh `/tmp/om-test-prod.XXXXXX` with its own `config.yaml` (port 3201, `OM_PROD_PORT` to change it; its own database; backups off), refuses a busy port, checks `/api/version` answers the version just built, runs the suite, then stops the binary and deletes the directory. The binary's log is kept as `frontend/test-results/prod-server.log`. Playwright arguments pass through.
- **Bug found:** the first runs staged the binary under `backend/bin/test-prod/`. Settings then showed that long backup directory on one unbreakable line, which ran off the Pixel 7 screen (441 px in a 348 px column), the page zoomed out, and the two specs that tap a tab from Settings failed (`<main> intercepts pointer events`). Under `go run .` the directory is a short `/tmp/go-build…` one, so the dev run never showed it. #176 (`needs-triage`); the run now uses a short `/tmp` directory, and no spec changed.
- **CI:** a new `test-frontend-prod` job runs `pnpm test:prod` on every pull request, in parallel with `test-frontend`; `build-backend` waits for both.
- **Checks:** both projects pass against the production build (136 tests: 127 passed, 9 skipped, the same as the dev run) in about 40 s including `make build`; the default dev-server run still passes (127 passed, 9 skipped, about 58 s). `pnpm run build`, `pnpm run typecheck`, `make build` and a `tsc` pass over `tests/` and `playwright.config.ts` succeed. A busy port 3201 makes `pnpm test:prod` stop before building.
- **Review round:** pointing `OM_TEST_BASE_URL` at a seeded app wiped its demo data, and `make seed` then refused the non-empty database. The global setup now refuses a server at `OM_TEST_BASE_URL` that already holds an equipment or a group unless `OM_TEST_ALLOW_WIPE=1` is set (checked against a scratch binary: empty passes, one equipment refused and kept, opt-in passes); the default dev run and `pnpm test:prod` start empty and never hit it. The test README and the skill give 1.1 (#155) the order: run the suite on an empty reference app, then delete its `maintenance.db` and `files/` and run `OM_BASE_URL=http://127.0.0.1:3101 make seed`, or use a second copy. The busy-port message says to identify the process first. `pnpm test:prod` 127 passed, 9 skipped; `pnpm test` the same.

## 2026-11-25 — API objects become display rows in one tested module (issue #152)

- Branch `refactor/issue-152-display-rows`, implemented by a subagent. Step 0.6 of the React migration (epic #146): the pages converted the API's `Date`s themselves, 57 `fromApiDate(`/`fromApiDateTime(`/`toISOString(` calls typed `any`, and the copies had drifted.
- **Module:** `frontend/src/lib/rows.ts` has `toEquipmentRow`, `toTaskRow`, `toInterventionRow`, `toGroupRow`, `toFileRow` (documents and photos) and `toBackupFileRow`, typed from the generated models. A row holds every calendar date as a `YYYY-MM-DD` day (`fromApiDate`, or `fromApiDateTime` for the intervention date until #72) and every timestamp as an ISO string (new `fromApiTimestamp` in `timestamp.ts`), and keeps the other fields. `interventionForm.ts` takes its `InterventionRow` from there; `WithCalendarDates` is gone.
- **Pages and components:** Dashboard, Equipments, Equipment detail, edit, Update hours, Correct reading, History, Settings, the Group picker and the photo grid all load through it. The grep over `frontend/src/pages` and `frontend/src/components` finds no `fromApiDate(`, `fromApiDateTime(` or `toISOString(` (57 before), and `frontend/src` has no `any` type left. The `toApiDate` calls that build requests stay in the pages: 0.8 (#154) moves the forms' requests.
- **History's `nextDueDate`:** History converted it with `toISOString()`, but never shows it: its tasks only give a task's name and equipment, the form's task list and the reading-doubt check. No bug, no issue; the row now reads it with `fromApiDate` like everywhere else, and a test pins the day in every timezone.
- **Tests:** `rows.test.ts` parses JSON with the generated client and checks each function under the six Vitest projects (local, UTC, Paris, Kiritimati, New York, Pago Pago): the same day for DST and year-end dates, the local day of an intervention timestamp, absent dates, other fields kept, no `Date` left in a row.
- **Checks:** `pnpm test:unit` (66 files, 911 passed), `pnpm run typecheck`, `pnpm run build`; `pnpm test` and `pnpm test:prod` 127 passed, 9 skipped. One earlier `pnpm test` run failed two mobile specs that tap a tab from Settings, the #176 symptom (the dev backend's backup directory under `~/.cache/go-build/…` ran off the screen); they passed on `main` and on the branch when rerun, and in the next full run.
- **Review round:** a row field is now required when the generated model requires it (`FileRow.uploadedAt`, `BackupFileRow.createdAt`); if the API broke that contract the row holds `''`, which the timestamp helpers show as unknown, as before (a test pins it). The three raw reads left (the delete page's and the page title's equipment name, the edit page's `hoursInterval` check) go through `toEquipmentRow`/`toTaskRow`, so `doc/data-model.md` claims only what is true. `fromApiTimestamp` and `fromApiDateTime` point to each other, and rows hold timestamps as an `IsoTimestamp` alias. `pnpm test:unit` (917 passed), `pnpm run typecheck`, `pnpm run build`; `pnpm test` and `pnpm test:prod` 127 passed, 9 skipped.

## 2026-11-26 — The screen rules move out of the pages into src/lib (issue #153)

- Branch `refactor/issue-153-screen-rules`, implemented by a subagent. Step 0.7 of the React migration (epic #146): ADR 0005 has pages only render, with the rules in `src/lib/` as plain functions with Vitest tests, so the React port only renders their output.
- **Dashboard:** `dashboard.ts` has `isDue` and `dueTaskBlocks` (due tasks grouped by equipment, each block in urgency order, blocks by their most urgent task); `hourMeterFreshness.ts` gains `freshnessBanner`, which splits the banner's equipments into stale and fresh.
- **Equipments:** `equipmentCard.ts` has `cardStatusLine` (one due task, cropped by `cropText` to 30 characters, or "N tasks — most urgent…", or "All clear!"), `lastInterventionText` and `tasksByEquipment`; `equipmentsListPrefs.ts` keeps the collapsed groups and "Show decommissioned" behind a small `PrefsStorage` interface (`browserStorage` reaches `localStorage` on each call), tested with a fake and a refusing storage.
- **Equipment detail and shared:** `interventions.ts` has `equipmentInterventions` (through a task, or exceptional on the equipment), `latestIntervention`, `lastInterventionOfTask`, `latestEquipmentIntervention`, `taskName`, `interventionTaskLabel` and `newestFirst`, which the detail's History tab and History share.
- **History:** `history.ts` has `filterValue`/`parseFilterValue` (the `g:<id>` encoding), `inDateRange`, `historyList` (equipment filter, date range, newest first) and `historyItemLabel` (the "Equipment / Task" column).
- **Reactivity:** each page calls the functions where it computed the rule before, inside the same reactive slot or function, so what updated still updates.
- **Found, not fixed:** an equipment card ignores exceptional interventions in its "Last:" line, so one with only exceptional work reads "No intervention yet" (#179, `needs-triage`); a unit test pins today's rule and points at it.
- **Checks:** `pnpm test:unit` (16 files × 6 timezone projects, 1385 passed), `pnpm run typecheck`, `pnpm run build`; `pnpm test` and `pnpm test:prod` 127 passed, 9 skipped; `git diff origin/main -- frontend/tests` is empty.

## 2026-11-26 — The form rules and save flows move out of the pages into src/lib (issue #154)

- Branch `refactor/issue-154-form-rules`, implemented by a subagent. Step 0.8 of the React migration (epic #146), the last of Phase 0: ADR 0005 has pages only render, with what a form requires and what a save sends in `src/lib/` as plain functions with Vitest tests, as `interventionForm.ts` already was.
- **Task form:** `taskForm.ts` has `newTaskForm`, `taskFormOf` (Edit task's prefill), `intervalFromInput`/`intervalValue` (0 is none), `canSaveTask`, `kindFields` and `toTaskInput`; Equipment detail's Add task and Edit task call them.
- **Equipment forms:** `equipmentForm.ts` has Add equipment (`newEquipmentForm`, `canAddEquipment`, `toNewEquipmentInput`), the edit form (`editFormOf`, `turningOn`, `hoursTooLow`, `decommissioningInvalid`, `canSaveEdit`, `toEquipmentEditInput`) and the icon picked from the detail header (`iconChangeInput`).
- **Hour-meter confirmation:** `saveEdit` takes the two API clients it needs and resolves to saved, `needsConfirmation` (turning the hour-meter on while a task has an hours interval: nothing is saved, the page shows "Enable hour-meter tracking?" and saves again confirmed) or the backend's error; it goes ahead without asking when the tasks cannot be fetched. Tested with a fake client, as `save` in `interventionForm.ts` is.
- **Update hours and Correct reading:** `hoursForm.ts` has `prefilledReading` (`?hours=`), `readingFromInput`, `canCorrect` and `saveCorrection`, and `hoursUpdateFormOf`, `hoursFromInput`, `canUpdateHours` and `saveHoursUpdate`.
- **Requests:** no page or component calls `toApiDate` any more; the Add equipment, equipment edit, icon and task requests are built in these modules.
- **Reactivity:** the pages keep their flat state; where a rule takes a form, the page reads it from the state through a small function called inside the same slot, so what updated still updates.
- **Found, not fixed:** editing a task fails when its equipment's hour-meter was turned off and the task kept an hours interval: the form hides the field but still sends it, and the backend rejects it (#181, `needs-triage`); unit tests pin today's rule and point at it.
- **Checks:** `pnpm test:unit` (19 files × 6 timezone projects, 2075 passed), `pnpm run typecheck`, `pnpm run build`; `pnpm test` and `pnpm test:prod` 127 passed, 9 skipped, the `confirm-tracks-modal-*` specs included; `git diff origin/main -- frontend/tests` is empty.
- **After review:** one `DEFAULT_ICON` in `equipmentForm.ts` (the icon picker, the avatar and the pages import it); Current hours and Initial hours are read through `hoursFromInput`; `optionalApiDate` moves to `calendar-date.ts` and serves every optional date; Add task, Edit task and Add equipment save through `saveTask` (its fixed messages kept) and `saveNewEquipment`; the save functions all take `(form, equipment, api)`, as `interventionForm.save` does. `pnpm test:unit` 2117 passed; `pnpm test` and `pnpm test:prod` 127 passed, 9 skipped.

## 2026-11-26 — A long backup directory wraps on a phone (issue #176)

- Branch `fix/issue-176-settings-path-wraps`, implemented by a subagent. Fixed before the React migration freezes `style.css` and `frontend/tests/` (#155): the bug made the mobile specs that tap a tab from Settings flaky on dev runs, whose backup directory under `~/.cache/go-build/…` can be long.
- **Failing test first:** `mobile-settings-long-backup-path.spec.ts` (`mobile` project) stubs `/api/backups` with a long directory that has no hyphen or space and a long backup file name (which guards the name cell's ellipsis), and `/api/update-status` with a long, unbreakable version. It asserts the page is no wider than the phone and that the Dashboard tab still opens Dashboard. On the old code the page measured 631 px on the 412 px Pixel 7.
- **Fix:** `overflow-wrap: anywhere` on `.settings-about__line`, so the directory, the version line and the update lines wrap inside their column. Normal-length values look the same; class names are unchanged. The backup file names already fit: the name cell ellipsizes. `doc/gui/settings.md` says the directory wraps.
- **Workaround:** `pnpm test:prod` still runs the binary from a fresh `/tmp` directory, for isolation; its comment and the test README give only that reason.
- **Checks:** `pnpm run build`, `pnpm run typecheck`, the specs type-checked with a throwaway config over `tests/`, both selector greps at zero; `pnpm test` and `pnpm test:prod` 128 passed, 9 skipped.

## 2026-11-26 — Arrow.js is removed and React is set up (issue #156)

- Branch `feat/issue-156-react-setup`, from `feat/issue-146-react`, implemented by a subagent. Step 1.2 of the React migration (epic #146), the first commit of Phase 1: from here on the branch routes only the pages already ported, and none is yet.
- **Removed:** `@arrow-js/core`, `@arrow-js/framework`, `@arrow-js/skill`, the `postinstall` hook, Vite's `optimizeDeps` entry, every Arrow.js page and component (the `TodoCard`, `CounterCard` and `CodeExample` demos included) and `.agents/skills/arrow-js/`. Later steps read the old code with `git show pre-react:<path>`.
- **React:** `react` and `react-dom` 19.3, their types and `@vitejs/plugin-react` 6.3; TSX in `tsconfig.json`. `entry-client.tsx` renders the page into `#app` under `StrictMode` and keeps the theme handling; `page.tsx` routes by pathname and, with no page ported, shows Not Found for every path: the starter's NotFound content inside a minimal shell (`pre-react` showed a blank page with a page error, #184).
- **Hooks linter:** `eslint`, `typescript-eslint` (parser only) and `eslint-plugin-react-hooks` with only `rules-of-hooks` and `exhaustive-deps`, both errors; `pnpm lint` fails on any warning; a "Lint frontend" step in `build-frontend`.
- **Skill:** `.agents/skills/react/SKILL.md` (components and props, loading data, forms, modals, rules in `src/lib/`, the class and accessible-name contract, the reference app, gotchas); `AGENTS.md` points to it.
- **Checks:** `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `make build`; `pnpm test:unit` 2117 passed, 1 skipped; `pnpm install --frozen-lockfile` from an empty directory; `/no-such-page` and `/equipments` show Not Found under StrictMode with no console error; `git diff pre-react -- frontend/tests frontend/src/style.css` is empty. `pnpm test` (dev server): 3 passed (the two smoke runs and `update-status-not-shown-when-check-pending`, which only checks for an absence), 125 failed on unported pages, 9 skipped, with no page error or console error from the app.
- **Review fixes:** the linter first used the plugin's recommended preset, whose React Compiler rules (`set-state-in-effect`) rejected the skill's shared reload; it now runs the two hooks rules only. The skill shows a `useCallback` reload shared by the load effect and the save handler, and notes for 1.3 that the Not Found placeholder sits 16px off-centre at 390px (`style.css` is frozen). Vitest includes `*.test.tsx`; `AGENTS.md` lists `pnpm lint`. The stack table and the run-openmaintenance skill still name Arrow.js; 1.7 (#161) updates them.

## 2026-11-26 — The app shell, NavBar and Settings are ported to React (issue #157)

- Branch `feat/issue-157-shell-navbar-settings`, from `feat/issue-146-react`, implemented by a subagent. Step 1.3 of the React migration (epic #146): the reference page whose conventions every later port copies; the PR stays open for the maintainer's review of them.
- **Shell:** `App` renders `NavBar` (the desktop navbar and the mobile tab bar, `pre-react`'s markup, the active section from `isActiveSection`) above `main.app-content`. Not Found is its own `main.not-found` again, rendered as the shell's content through `AppShell`, so it is centred on a phone (16 px each side at 390 and 412 px); `pre-react` rendered a blank page there (#184).
- **Settings:** `/settings` is routed again. The theme picker sets, stores and applies the theme in its handler; Backup loads in an effect with an `AbortController` and stays quiet on failure, as before; `UpdateCheck` loads the update status in its own effect and keeps the `checkStarted` guard as a ref.
- **Rules:** `lib/navigation.ts`, `lib/backups.ts` and `lib/updateCheck.ts` hold what the old components decided inline (the highlight, the Backup lines, the status line and the check's messages), with Vitest tests.
- **Skill:** the "(1.3)" drafts of `.agents/skills/react/SKILL.md` are settled: file layout, routes and the shell, how a page calls `src/lib/`, loading and error states, one effect per request, event handlers. No lint rule added.
- **Checks:** `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `make build`; `pnpm test:unit` 2357 passed, 1 skipped. The Settings, navigation, tab bar, update-check and smoke specs, both projects, on the dev server and with `pnpm test:prod`: 18 passed, 2 skipped, 10 failed, each on a page not ported yet (the Dashboard, Equipments or an equipment page). Without the `checkStarted` guard, "a slow page-load status does not overwrite a newer check result" fails 10 times out of 10 at its `toBeVisible` after the mark, in dev and in prod; with it, it passes 10 out of 10. Settings and Not Found screenshots match the reference app except the version string; `git diff pre-react -- frontend/tests frontend/src/style.css` is empty.
- **Approved:** the maintainer approved the conventions on 2026-11-27, with two changes: `pnpm lint` also runs `react-hooks/static-components` (a component defined inside another component), and Not Found drops the starter's sentence about `src/App.ts` (#184).

## 2026-11-27 — The small equipment pages are ported to React (issue #158)

- Branch `feat/issue-158-small-pages`, from `feat/issue-146-react`, implemented by a subagent. Step 1.4 of the React migration (epic #146).
- **Pages:** Delete equipment, Update hours, Correct reading and Edit equipment (with its "Enable hour-meter tracking?" modal) are routed again with `pre-react`'s patterns, order, titles and descriptions. Same markup, text, accessible names, loading and error states; every other unported path still shows Not Found.
- **Components:** `EquipmentAvatar`, `IconPicker` (all three variants; `<emoji-picker>` with its `data-source` attribute and an `onemoji-click` listener, typed through `JSX.IntrinsicElements`) and `GroupPicker`. `GroupPicker` keeps #175 on purpose: after the inline form's Cancel it shows "No group" while the form keeps the group.
- **Rules:** `lib/groupForm.ts` (`newGroupForm`, `canCreateGroup`, `saveNewGroup`), and `currentReadingText`, `lastReadingHint`, `shownIcon`, `deleteEquipment`, `groupOptionLabel`, with Vitest tests.
- **Skill:** API clients stay module-level in each file that calls them; new sections on the pickers, custom elements, a form that is null until loaded, and each `pre-react` modal's own markup and closing.
- **Found:** the binary answers 405 to `HEAD` on static files, so the icon picker logs a page error when opened a second time on a page (#189, `pre-react` too). `pre-react`'s Delete page rendered the text `e=>at(n,e)` instead of "Failed to delete equipment" (an Arrow slot bug); the port shows the message its template meant.
- **Checks:** `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `make build`, `pnpm test:unit`; the 16 specs that reach these pages, on the dev server and with `pnpm test:prod`: 5 pass, the others fail only on a page not ported yet (Equipment detail, Equipments, Dashboard, History); a hand-check replays their steps from the ported pages (23 checks, same result on the reference app except the two findings above). Screenshots of the four pages and the pickers open match the reference app pixel for pixel, but for a 2 px column on two desktop shots; `git diff pre-react -- frontend/tests frontend/src/style.css` is empty.

## 2026-11-27 — History, Dashboard and Equipments are ported to React (issue #159)

- Branch `feat/issue-159-history-dashboard-equipments`, from `feat/issue-146-react`, implemented by a subagent. Step 1.5 of the React migration (epic #146).
- **Pages:** `/`, `/equipments` and `/history` are routed again with `pre-react`'s titles and descriptions. The Dashboard (freshness banner, Same hours, due tasks, Done), the Equipments list (sections and cards, Show decommissioned and collapsed sections kept per browser, Add equipment, a group's Rename, Change icon and Delete) and History (filters, log and edit, delete, the reading question) render with `pre-react`'s markup, text, loading and error states. Equipment detail still shows Not Found.
- **Components:** `FullInterventionModal`, `ReadingDoubtModal`, `InterventionPhotos` and `ExpiryDateField` (ported here because the form renders them), plus `HistoryList` and `DeleteInterventionModal`, which Equipment detail reuses in 1.6.
- **Rules:** `lib/interventionPhotos.ts`, and `dueLine`, `bannerRowClasses`, `saveSameHours`, `statusBadge`, `emptyGroupText`, `listBlocks`, `cardClassName`, `cardHoursClassName`, `decommissionedCount`, a group's menu in `groupForm.ts`, `historyEmptyText`, `formTitle`, `taskChoices`, `showsHours`, `withExceptional`, `doubtLeftByEdit`, `deleteIntervention`, with Vitest tests.
- **Kept:** #168, #170 and #179, and `pre-react`'s reload quirks ("Loading equipments..." on every reload, a load error never cleared). Not kept: an Arrow artifact, where the Add equipment modal opened a second time rendered its fields as `undefined`; the port keeps what was typed before Cancel.
- **Skill:** lists and keys, a shared row component, state kept per browser, modals opened from a list and the shared ones that own their save, a reload that resolves to fresh data, the fifth Arrow artifact, and `aria-expanded` written as a boolean.
- **Checks:** `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `make build`, `pnpm test:unit` (2789 passed, 1 skipped). The 46 spec files that reach these pages, or failed in 1.3 and 1.4, both projects, with `pnpm test:prod` and on the dev server: 79 passed, 9 skipped (`test.fixme`), 34 failed, the same tests at the same line in both runs, each at an Equipment detail step; a hand-check replays the steps on these pages that come after one (10 checks, all passing on the binary and the dev server; the reference app fails only the Add equipment reopen above). The DOM of every state matches the reference app once Arrow's artifacts are set aside; screenshots match pixel for pixel except relative times; `git diff pre-react -- frontend/tests frontend/src/style.css` is empty.

## 2026-11-27 — Equipment detail is ported to React (issue #160)

- Branch `feat/issue-160-equipment-detail`, from `feat/issue-146-react`, implemented by a subagent. Step 1.6 of the React migration (epic #146): every route is ported.
- **Page:** `/equipments/:id` and its `/history`, `/documents` and `/info` tabs are routed again, with `pre-react`'s title naming the equipment. The header (the icon saved at once and restored if the save fails, the hour-meter, the actions), the four tabs, the task add, edit and delete modals, and the document upload, download and delete render with `pre-react`'s markup, text, loading and error states. The page reuses `FullInterventionModal`, `DeleteInterventionModal`, `ReadingDoubtModal` and `HistoryList` from 1.5, unchanged.
- **Rules:** `lib/taskRow.ts`, `lib/equipmentDetail.ts`, `lib/equipmentDocuments.ts`, and `taskKindText`, `asksCurrentExpiryDate`, `deleteTask`, `iconChanged`, `saveIcon`, with Vitest tests.
- **Kept:** #181 (editing a task whose equipment's hour-meter was turned off sends its hidden hours interval and fails); a reload's load error is never cleared; the "Add the first task" link keeps `href="#"`.
- **Skill:** tabs kept in the URL, a file upload and download, an optimistic save, page-only modals that own their state, and a page that composes several modals; the two lines written ahead for 1.6 now describe the code.
- **Checks:** `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `make build`, `pnpm test:unit` (3035 passed, 1 skipped). The whole suite, both projects: 128 passed, 9 skipped (the 8 `test.fixme` and the phone's navbar `test.skip`), 0 failed, with `pnpm test:prod` and on the dev server; the 49 tests that failed on 1.5's head all pass. The DOM of 35 Equipment detail states matches the reference app once Arrow's artifacts are set aside, desktop and Pixel 7; 97 of 104 screenshot pairs are pixel-identical, the others differ only in a relative time or anti-aliasing; a hand-check of 12 behaviours (failures, reopening, the overlay, #181) gives the same result on the reference app, the binary and the dev server; `git diff pre-react -- frontend/tests frontend/src/style.css` is empty.
- **Review:** one should-fix, on text only: the interval fields' Decision. On `pre-react`, Arrow's glitch on a decimal or negative entry reaches the saved value ("1.5" saves 51); the port saves what the template meant ("1.5" saves 1). It is now a known divergence, listed on #162 for the cutover checks, and the `pre-react` bug is #195. The skill's Arrow-artifact rule says so for any artifact that reaches the saved state. Overlapping reloads (the same on `pre-react`) wait for after the cutover in #196. Nits: the task form relies on `asksCurrentExpiryDate` alone, the page types its props inline, the skill's "Files" names the empty state's unguarded upload, and the optimistic save is a bullet under "Event handlers". The whole suite still gives 128 passed, 9 skipped, 0 failed, with `pnpm test:prod` and on the dev server.

## 2026-11-27 — The docs describe the React app (issue #161)

- Branch `chore/issue-161-cleanup-docs`, from `feat/issue-146-react`, implemented by a subagent. Step 1.7 of the React migration (epic #146). No behaviour change.
- **Arrow.js mentions:** none left outside the history (the ADRs, this file, the bug descriptions of the spec headers and the test README), except two lines left for the maintainer in files agents may not touch: `.claude/skills/run-openmaintenance/SKILL.md:6` ("Go + Arrow.js web app") and a body comment of `frontend/tests/non-regression/manual-update-check.spec.ts:108` ("such as Arrow's re-render"). The stack tables of `AGENTS.md` and `CONTRIBUTING.md` say React 19 (TSX) + Vite; `ROADMAP.md` names "the old UI library".
- **Skills:** the React skill describes the code as it is: the porting steps, the comparison with the reference app, the freeze paragraph and the Arrow-artifact rule are gone; behaviours kept from `pre-react` (the reload quirks, the error shown in place of the form, #175) are stated as the app's behaviour. The non-regression-test skill no longer speaks of the port.
- **Code:** comments and two Vitest test names that cited `pre-react` say what the code does; #175 and #184 keep their citation. The build writes to `frontend/dist` (the `dist/client` directory was left from Arrow's SSR starter) and `make build` copies it from there.
- **CI, on the migration branch only:** #164 (PR #188) caches the openapi-generator jar in `~/.cache/openapi-generator-cli`, so a Maven Central 429 no longer fails "Generate TypeScript API client"; #191 (PR #192) drops the Microsoft apt source before the Playwright install. Both reach `main` with the cutover (#162).
- **Found:** #197, builds take their version from the `pre-react` tag (`git describe` picks the nearest tag of any name).
- **Review:** one should-fix, on text only: this entry and the ROADMAP line said no Arrow mention was left outside the history, and now name the two left for the maintainer. #197 blocks the cutover and is fixed on the branch before 1.8, in its own PR. Nits: the skill's state-flag names and route matching now match the code, its file pointers are sorted by what a reader looks for, the "as before React" comments say the behaviour is kept on purpose, five comments are reflowed, `AGENTS.md` lists `pnpm run typecheck`, and `CONTRIBUTING.md` says `make test-backend` runs `go test ./...`.
- **Checks:** `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `make build`, `pnpm test:unit` (3035 passed, 1 skipped). The whole suite with `pnpm test:prod`, both projects: 128 passed, 9 skipped, 0 failed. `git diff pre-react -- frontend/tests frontend/src/style.css` is empty.

## 2026-11-27 — Builds are named after the latest v* tag (issue #197)

- Branch `fix/issue-197-version-from-v-tags`, from `feat/issue-146-react`, implemented by a subagent. Fixed on the migration branch before the cutover (#162), like #164 and #191.
- **Bug:** `git describe --tags` takes the nearest tag of any name, so builds from `main` and the branch were named after `pre-react` (`pre-react-8-g1cb1647`). `/api/version` and Settings → About showed that name, and the update check could never compare it: `parseSemver` fails on it, so no update notice would ever appear.
- **Fix:** the `Makefile`'s `VERSION` and `getVersion()` in `frontend/vite.config.ts` run `git describe --tags --match 'v[0-9]*' --always --dirty` (`v` and a digit, as the release trigger needs, so a tag like `vnext` is skipped too); Vite calls git without a shell (`execFileSync`), so the pattern is not quoted differently on Windows. The same build is now `v0.9.0-148-g8a1ea73`; Settings says "✓ Up to date", since a build after `v0.9.0` is not older than it, as builds made before the `pre-react` tag already did.
- **Test:** `frontend/build-version.test.ts` (Vitest, in `pnpm test:unit`, so CI runs it in `build-frontend`) builds a throwaway repository with `v0.9.0` then `pre-react`, and checks the version the Makefile and `vite.config.ts` compute. It failed on both before the fix (`pre-react-1-g…`).
- **Found:** #199, CI's `build-frontend` checks out without tags, so the bundle embedded in a pull-request run's binaries shows a bare SHA in Settings → About.
- **Checks:** `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `make build`, `pnpm test:unit` (3047 passed, 1 skipped), `go test ./...`. The whole suite with `pnpm test:prod`, both projects: 128 passed, 9 skipped, 0 failed. `git diff pre-react -- frontend/tests frontend/src/style.css` is empty.
- **Review:** two should-fix. `CONTRIBUTING.md` and `AGENTS.md` now name both Vitest globs and say a test of the build sits at the frontend root. The test clears inherited `GIT_*` variables, since with `GIT_DIR` set it committed and tagged into that repository; with a scratch `GIT_DIR` it now leaves that repository untouched. Nits: the Makefile half is skipped when `make` is missing; the pattern is `v[0-9]*`, so a tag like `vnext` (the test's new decoy) never names a build; `Test_isNewer` compares two `git describe` versions.
- **Review checks:** `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `make build`, `pnpm test:unit` (3047 passed, 1 skipped), `go test ./...`. `git diff pre-react -- frontend/tests frontend/src/style.css` is empty.

## 2026-11-28 — The run-openmaintenance skill names React

- Committed on `feat/issue-146-react`, with the maintainer's approval. The skill's first line said "Go + Arrow.js web app"; it now says "Go + React web app". The only mention of Arrow.js left outside the history is a body comment of the frozen spec `frontend/tests/non-regression/manual-update-check.spec.ts:108`, for after the cutover.

## 2026-11-28 — The web UI is React on main (issue #162)

- Step 1.8 of the React migration closes epic #146. PR #201 squash-merged `feat/issue-146-react` into `main` as `2ebb900`, with the maintainer's approval; #146, #162 and #184 are closed.
- **Before the merge:** `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `pnpm test:unit`, `go test ./...` and `make build` passed. The whole suite, both projects, passed against the production build (`pnpm test:prod`) and against the dev server in StrictMode: 128 passed, 9 skipped, 0 failed each time. `git diff pre-react -- frontend/tests frontend/src/style.css` was empty. Every CI check on #201 passed.
- **Bundle:** the JS grows from 46,199 to 105,198 bytes gzipped (React 19 and React DOM).
- **Screenshots:** 88 before-and-after pairs (`~/om-reference/shots-162/`): 44 pixel-identical, 34 differ by a relative time, 4 by the Settings environment, 4 are the Not Found page (#184, blank on `pre-react`), 2 by anti-aliasing. No real difference.
- **Manual pass:** the maintainer checked the React build on the desktop. The phone servers on the S24 hotspot (`10.29.37.2`, a subnet the phone picks itself) were not reached from a phone.
- **After the merge:** the reference app and the phone servers are stopped. The last Arrow.js comment (`manual-update-check.spec.ts`), the test README's steps for the reference app, and two comments that cited the reference app of #155 are gone, now that `frontend/tests/` is no longer frozen.
- **Follow-ups:** #168–#172, #174, #175, #179, #181, #187, #189, #195, #196, #199.

## 2026-11-28 — Follow-up bugs after the React cutover

- The maintainer asked for the follow-up bugs to be fixed by an unattended workflow. Each bug ran implementer → reviewer → fixer agents (Opus), one PR each, test first then fix (two commits), merged with a merge commit once every CI check passed. Five lanes of related bugs ran at once, each bug in its own worktree under the session scratchpad; a shared `flock` serialised every Playwright run, since the suite binds :3001, :5173 and :3201 and wipes the database of the backend it reaches. The bug PRs left `STATUS.md`, `ROADMAP.md` and `README.md` alone (this entry covers them all).
- **Merged:** #175 (PR #204), #169 (#205), #168 (#208), #189 (#207), #170 (#212), #195 (#209), #196 (#213). The skipped Playwright tests went from 9 to 5 as their `test.fixme` specs became plain tests: CI on #213 ran 138 passed, 5 skipped in both modes.
- **Decisions taken in the PRs (each under Decisions):**
  - #168: wherever the tab bar shows, the floating + button replaces the header's "+ Add equipment" (the maintainer's call); the Equipments list gets 152 px of bottom room on a phone so the button never covers the last card.
  - #195: an interval is refused unless it is digits only, 1 or more and a safe integer; the fields hold the typed text, since a controlled number input let React rewrite `1.05` to `15` while typing (found in review).
  - #170: with equipments but nothing logged, History uses the doc's wording; with no equipment, it keeps the app's wording, now in the doc.
  - #189: the static route setup moved to `backend/internal/spa`, so a Go test can reach it; `HEAD` under `/api` still answers 405.
  - #196: a `useRef` counter per reload, not an `AbortController`, so `reloadAndAsk` still reads the equipment fetched after its own save.
- **Speed:** the first bugs took 30–45 minutes each, mostly local full-suite runs queued on the lock. The maintainer chose to trim them: the implementer runs its own spec and one `pnpm test`, the reviewer and fixer only the specs they touch, and CI runs both full suites on every push (about 5 minutes). The agents also stopped once at the 5-hour usage limit and were resumed.
- **Stopped early:** after seven fixes the maintainer asked not to start the rest. Not started, issues open: #171, #172, #174, #179, #181, #187, #199. Found on the way, issues open: #203 (the API accepts an interval of 0 or below), #206 (an unknown `/api` path answers `index.html`), #210 (picking a group while "+ New group" is open), #211 (no `ETag` on the web UI's files), #214 (the #196 race on History, photos, Dashboard and Equipments). #181 has a comment on a stored negative hours interval behind a hidden field.
- **Cleanup:** the four stale wait loops from the migration are stopped. Deleting the `feat/issue-146-react` branch and `~/om-reference` was refused by the permission check and is left to the maintainer.

## 2026-11-29 — Follow-up bugs, second round (#181, #203, #206, #214)

- The maintainer sorted the open issues by priority, then asked for #181, #203, #206 and #214 to be fixed by an agent workflow, with each agent's model and effort picked to save tokens. Each bug had an implementer (failing test, then fix, then PR) and a separate reviewer that fixed what it found and squash-merged once every CI check passed. Two lanes ran at once; #181 waited for #203, since both touch the task update.
- **Models:** Sonnet at low effort for the backend bugs (#203, #206) and their reviews; Sonnet at medium for #214 and the reviews of #214 and #181; Opus at medium only for the #181 implementer, the bug that spans frontend and backend (the maintainer's call). No lane hit the usage limit.
- **Merged:** #203 (PR #216), #214 (#217), #206 (#218), #181 (#219).
- **Decisions:**
  - #181 (the maintainer's call): the task keeps its hours interval while the hour-meter is off, hidden in the form; Save checks only the intervals the form shows, and `PUT` keeps the stored hours interval when it is left out and the task's (new) equipment does not track hours. The OpenAPI description of `PUT` says so (added in review).
  - #214: the #196 counter, applied on each page rather than as a shared hook. The `reloadAndAsk` reading question in History and Equipment detail can still come from an overtaken reload; left out, as it needs its own hour-meter scenario.
  - #206: the 404 body is Echo's default `{"message":"Not Found"}`, while handlers answer `{"error": ...}`. `HEAD`, `POST`, `PUT` and `DELETE` on an unknown `/api` path still answer 405, as before.
- **Worktrees:** a fresh agent worktree needs `pnpm install`, `pnpm run generate:api` and `make build` before a full backend build; the brief now says so. `gh pr merge --delete-branch` from a detached HEAD left remote branches behind, deleted by hand.
- **Checks:** CI passed on every PR, both Playwright jobs included. Locally: `go test ./...` on #206 and #181; `pnpm test` 143 passed, 5 skipped on #214.

## 2026-11-29 — Release v1.0.0, deployed on this computer

Tagged `v1.0.0` on `main` (7fb9246) and pushed the tag: the major release for the move from Arrow.js to React (epic #146), with the follow-up fixes of Milestone 26. The release pipeline (run 46299630781) passed every job and published the [GitHub release](https://github.com/vtellier/OpenMaintenance/releases/tag/v1.0.0) with the Linux and Windows binaries; a short summary was added above the generated notes.

No schema change since v0.9.0: rolling back to v0.9.0 is safe.

Deployed to the local install (`openmaintenance.service`, `/opt/openmaintenance`, port 20100), with the maintainer running the sudo step: binary installed as `openmaintenance-v1.0.0`, symlink repointed, service restarted; `openmaintenance-v0.9.0` is kept for a rollback. Before deploying, a separate backup of the live database (`sqlite3 .backup`, integrity check ok), its 16 attached files and `config.yaml` went to `~/openmaintenance-backup-pre-v1.0.0-20261129-151302`, and all 16 attached files the database references were checked present. After the restart, `/api/version` answers `v1.0.0`, the web UI and `/api/equipments` answer 200, no missing-file warning was logged, and the startup backup (`database.20261129-153717.tar.gz`, 43.8 MB) holds the database and the 16 files.

- **Pitfall:** the binary has no `--version` flag; running it with one starts the app on its config, which writes a startup backup (and rotates the oldest one away) before failing on the busy port. That happened once here (`database.20261129-151210.tar.gz`). Read the version with `go version -m <binary>` instead.

## 2026-11-29 — Task export (#221), release v1.1.0

- The maintainer asked for an Export button on the Tasks tab that copies the chosen tasks, with their last intervention, as a Markdown table. The spec was settled with them first: a dialog that opens with every task selected; All / Overdue / Due soon / None shortcuts that replace the selection (exact status); every column, with all-empty columns dropped; and a fallback that downloads a `.md` file when the clipboard is unavailable (plain `http` on the LAN). The spec is the "Export tasks" section of `doc/gui/tasks.md`.
- **Workflow:** issue #221, then implementation by a TDD agent on Sonnet. A two-axis review (standards and spec) ran on Opus, and its 7 findings were fixed by the same agent:
  - non-Latin equipment names kept in the file name
  - the URL revoke delayed for iOS
  - counts derived from the exported list
  - the tasks sorted once
  - the notice cleared on reload
  - column flags and a guarded key
  
  Two points from the CI bot were fixed by hand: backslashes escaped in cells, and Copy no longer stuck after a failed download. Squash-merged as PR #222 once CI was green.
- **Known limits:** dates use `formatCalendarDate` (ISO) and hours `formatHours`, as elsewhere. The app has no date-format setting yet, so the export follows those helpers. The dialog has no Escape-to-close, like the other modals.
- **Release:** tagged `v1.1.0` on `main`. Frontend only, no schema change since v1.0.0, so rolling back is safe. It is not deployed to the local install.

## 2026-12-06 — Plan: safe on a public server, accounts and shared spaces

- **Asked:** make the app safe to deploy on a publicly reachable server. No code in this session; the outcome is a set of GitHub issues.
- **Review of today's state:** anyone who reaches the port can read, change and delete everything, over plain HTTP. On top of that: no server timeouts (`new(http.Server)`), no request size limit (an upload is parsed before its cap is checked), no security headers, `RealIP()` believes `X-Forwarded-For` from any client, about 50 handlers send raw `err.Error()` in their `500`s, and fonts load from Google. Already fine: bound SQL parameters, random attachment names behind a database row check, sniffed photo types, documents served as `attachment`, React escaping.
- **Decided with the maintainer:**
  - Accounts instead of one shared password. Sign-in stays optional: an instance with no account is open, which is allowed only on loopback or with an opt-in.
  - The first admin is created by a server command; others join by invite link. The operator resets forgotten passwords. No email.
  - Passwords: at least 12 characters, hashed with argon2id. Sessions in SQLite, 90 days, renewed on use. Guessing is slowed down, never locked.
  - HTTPS comes from a reverse proxy. New installs listen on `127.0.0.1`, and the binary refuses to start when open on a reachable address.
  - Phase 1 ships as v2.0.0. Phase 2 adds shared spaces with owners and members.
- **Issues:**
  - #45 rewritten to "Accounts and sign-in".
  - Phase 1 tracking issue #224, with #226–#232.
  - Phase 2 tracking issue #225, with #233 and #234, and the bugs #237, #238 and #239 found while sizing it (deletes answer `204` for unknown ids, updating an unknown intervention answers `200`, tasks accept a missing equipment).
  - Later: open sign-up #235, optional second factor #236.
  - Sub-issues and "blocked by" links are set. Feature issues carry no readiness label until their spec is approved.
- **Docs:** ROADMAP Milestones 28 and 29 added.
- **Later the same day:**
  - The spec for #45 was approved. It is ADR 0006, `doc/accounts.md`, `doc/gui/sign-in.md`, and the Account section in Settings, plus new terms in `CONTEXT.md`. It is on `feat/issue-45-accounts-sign-in`, not on `main`.
  - The commands are `openmaintenance account …`, and each prints a one-time set-password link.
  - #45 is `ready-for-agent`; #226, #228, #231 and #236 follow the new wording.
  - `doc/agents/afk-workflow.md` is a reusable brief for implementing one issue while the maintainer is away:
    - a Sonnet orchestrator;
    - a Sonnet `tdd-implementer` per slice;
    - a two-axis review on Opus;
    - a fixer;
    - one PR at the end, to spare the review bot's usage.
  - #45 lists its four slices. The maintainer starts the run from a fresh session.

## 2026-12-06 — Accounts and sign-in (#45), AFK run, PR #240

- **Run:** the first run of `doc/agents/afk-workflow.md`, while the maintainer was away.
  - Four slices, each by a Sonnet `tdd-implementer`, test-first:
    - accounts and commands (schema v11, argon2id, `account add` / `reset-password`);
    - sessions and the 401 gate;
    - protections (429 with `Retry-After`, the plain-HTTP rule, `CrossOriginProtection`);
    - the web UI (sign-in, set-password, Settings → Account, Change password).
  - Then a two-axis Opus review (19 standards and 9 spec findings), and one Sonnet fixer round on 20 of them.
- **Review fixes worth knowing:**
  - Parallel sign-ins could all pass the wait check before any failure counted. `GuessLimiter.Reserve` now checks and counts in one step, before the hash.
  - Over-long passwords are refused before hashing.
  - `openapi.yaml` documents the `om_session` cookie and the public routes, and a test ties them to the gate.
  - The sign-in specs also run on a phone viewport.
- **Tests:** the sign-in Playwright suite (`pnpm test:sign-in`) runs against its own binary, port 3201 and database. CI runs it in `test-frontend-prod`. The open-instance suite is unchanged.
- **CI:** green on the first push. The review bot found no blocking issue; its notes are in the PR body.
- **Decisions, settled with the maintainer the same evening:**
  - A successful sign-in releases only its own attempt; earlier failures keep counting.
  - The hash queue is capped (2 running, 8 waiting, then `429`). The guess counters are capped at 10,000, oldest evicted.
  - A wrong current password carries `code: "wrong_current_password"`.
  - The 401 loop guard, the cross-site 403 text and the per-username wait trade-off are written into the spec.
  - The issue now says the first 4 failures are free.
  - One CI round fixed a clock-dependent test (`Retry-After` 59 vs 60).
- **State:** PR #240 green, not merged. One open point: Change password releases its own attempt (added so a correct password isn't counted as a failure).

## 2026-12-08 — AFK night: v2.0.0 on `release/v2.0.0` (#227, #228, #229, #230, #226, #232, #231)

- **Run:** `doc/agents/afk-night.md`, the seven phase 1 issues of #224 in queue order, each through the lane of `afk-workflow.md` on `release/v2.0.0`: 3 to 5 Sonnet slices test-first, a two-axis Opus review, one Sonnet fixer round, a PR into `release/v2.0.0`, squash-merged once green.
- **Landed:** #227 (#241), #228 (#242), #229 (#243), #230 (#244), #226 (#245), #232 (#246), #231 (#247). None stopped or skipped.
- **CI:** GitHub Actions failed at startup or queued from about 19:28 to 21:29. #242 (#228) was merged on a full local run (go test, build, lint, typecheck, unit, `pnpm test`, `test:sign-in`, `test:prod`), the maintainer's call; every later PR's CI ran on top of it. One CI fix round on #243: the sign-in specs now claim a per-test client address, so their deliberate bad links do not make `127.0.0.1` wait on the new link counter.
- **Review fixes worth knowing:**
  - Slow uploads extend their write deadline too, or a 2-minute upload lost its answer (#229).
  - The CSP allows the emoji picker's `<style>` by hash and only style attributes inline, not `style-src 'unsafe-inline'` (#230).
  - Waivers fail once a fix ships; Go moves to 1.26.11 and echo to v4.16.6, which cleared 20 reachable advisories (#232).
  - The hardened install keeps the binary and `config.yaml` root-owned and only `/var/lib/openmaintenance` writable; the backup pull is a read-only `rrsync`, not `sudo rsync` (#231).
- **Waiting for the maintainer:** the release PR into `main`, the decisions listed in it, turning on private vulnerability reporting, `caddy validate` on the guide's `Caddyfile`, an upgrade test on a copy of a real database, and the tag.

## 2026-12-07 to 2026-12-08 — v2.0.0 specs, night setup, release follow-up

- **#240 (#45) merged.** The review bot's four points that nobody had handled went into #229 as a checklist.
- **Specs for #226–#232**, approved by the maintainer and committed on `release/v2.0.0` (d8b698c):
  - `doc/server.md`: listening address, trusted proxies, host names (`421` for an unknown name, even when none is listed), refuse to start, timeouts per route, body limits, generic `500`s, security headers;
  - ADR 0007: the server fails safe on the network;
  - `doc/accounts.md`: admins, invites, managing accounts, `accounts.last_seen_at` (schema 12);
  - Settings → Instance, the invite page, and the dependency checks in `CONTRIBUTING.md`.
- **Night setup** (a574163):
  - `doc/agents/afk-night.md` runs `afk-workflow.md` once per issue, on a base branch;
  - green issue PRs are squash-merged into `release/v2.0.0` only; this is the one merge exception;
  - the review bot reviews only PRs into `main`.
- **Release:** v2.0.0 was tagged on 2026-12-08 from the release PR #248, after #249 (#251) and the maintainer's decisions (#250). Its release page now opens with a summary and the upgrade notes from #248, linked to the docs at the tag.
- **Dependabot** opened 9 PRs on its first run. `ef9cd4b` groups every GitHub Actions update, majors included, into one PR, and ignores `@types/node` majors (CI runs Node 22).
- **Waiting for the maintainer:**
  - Dependabot PRs: merge #252–#258 (green); close #259 (TypeScript 6, red) and #260 (`@types/node` 26);
  - upgrade the maintainer's own install and create the admin account.
- **Next:** phase 2 (#225), in a fresh session. First triage #237–#239, then the #233 spec.

## 2026-12-08 — The maintainer's own install upgraded to v2.0.0

- **Done:** v1.1.0 → v2.0.0 (schema 10 → 12), with an admin account and `server.host: 127.0.0.1`. Row counts and attached files match the copy taken before the upgrade. No repo change besides this entry.
- **Rehearsed first** on a throwaway copy of the data, with its own config, port and backup folder.
- **Lesson for agent runs:** the service had been down since 11:06 because a test session's cleanup fell back to `pkill -x openmaintenance`. Stop a test instance by its PID, never by name.

## 2026-12-08 — Phase 2: triage of #237–#239, spec of #233

- **Triage**: #237, #238 and #239 reproduced on `main` and labelled `ready-for-agent`.
  - #238 also raised the hour-meter and cleared an expiry date with no intervention stored.
  - #239 now covers exceptional interventions too, answering `400 "equipment not found"`.
- **#233 spec**, approved and committed (7c3937d): `doc/spaces.md` and ADR 0008, with `CONTEXT.md`, `doc/data-model.md`, `doc/accounts.md`, `doc/security.md` and `doc/file-storage.md`. The maintainer's choices:
  - lists and creates name their space by slug in the path; rows by id keep their routes;
  - the slug is made from the name, unique, and owners can edit it; web addresses use `/s/<slug>/`;
  - invites into a space can create accounts;
  - an open instance has one space.
- **#233** got its `## Slices` and `ready-for-agent`. #234 has its spec inputs in a comment, but its GUI spec is still to write.
- **Branch**: `release/v2.1.0` holds the spec. The bugs, #233 and #234 land there, as v2.0.0 did.
- **Next:** spec #234 with the maintainer, then an AFK run of phase 2 on `release/v2.1.0`.

## 2026-12-08 — #234 screen spec

- **Approved and committed** (24d6c41): `doc/gui/navigation.md`, a new `doc/gui/spaces.md`, `doc/gui/settings.md`, `doc/gui/sign-in.md`. The maintainer's choices:
  - the space page is its own page, `/s/<slug>/space`, reached from the switcher and from a Spaces section at the top of Settings;
  - the switcher shows only from two spaces on;
  - deleting a space counts what goes and asks for the space's name;
  - the invite page lets someone with an account sign in and join on the page.
- **#233 changed**: `POST /api/invite/join` answers the space (`200 {slug, name, role}`), and its `409` carries `slug`.
- **#234** got its spec, 4 `## Slices` and `ready-for-agent`.
- **Next:** the AFK run of phase 2 on `release/v2.1.0`, from `/tmp/openmaintenance-phase2-handoff.md`.

## 2026-12-08 — AFK run of phase 2 on `release/v2.1.0`

- **Landed**, each squash-merged into `release/v2.1.0` once green:
  - #237, #238 and #239 in one PR (#263): missing rows answer `404`/`400`, and nothing is written.
  - #233 (#264): schema 13 and its upgrade; the spaces, members and invites API; lists and creates under `/api/spaces/{slug}/`; by-id routes answer `404` outside the caller's spaces.
  - #234 (#265): `/s/<slug>/` addresses, the switcher, the Spaces section, the space page, the delete page, and the invite page for a space.
- **Safety net**: `backend/tests/two_space_test.go` reads every operation of `openapi.yaml` and fails on a data route, or a request-body `*_id` field, that has no two-space case. `sign-in/space-isolation.spec.ts` covers the same in the browser.
- **Review**: each lane had one Standards and one Spec review on Opus. Neither found a leak between spaces. The fixes went in test-first.
- **Lesson**: the sign-in suite sits near the instance's limits on wrong passwords and invalid invite tokens, so its specs stub those failures.
- **Next:** the maintainer reviews the release PR "release: v2.1.0" and its decisions, tests the upgrade on a copy of their own database and on an open instance, then merges with a merge commit and tags v2.1.0.

## 2026-12-08 — Phase 2 decisions settled

- **How**: at the maintainer's request, two Opus reviewers (xhigh) settled every "Decision for the maintainer" of #263–#265. Most were kept.
- **Changed** (#267):
  - the upgrade deletes pending invites whose creator was removed or is no longer an admin (they could never work), and the document rows of equipments that no longer exist;
  - Leave's confirm button is in the danger style;
  - "Could not load your spaces. Try again." replaces a false "no space";
  - the switcher and member menus drop their incomplete ARIA menu roles;
  - Delete and Leave show "Only an owner can do this." on a `403`, and Space not found on a `404`.
- **Upgrade rehearsal**: the v2.0.0 binary, then v2.1.0, on synthetic data shaped like the maintainer's (admin `vincent`, 32 interventions with no `equipment_id`, dangling rows), and on an open instance. Every check passed:
  - the backup is taken before migrating;
  - the 32 rows are backfilled, and the dangling rows deleted;
  - every file's sha256 is unchanged;
  - a restart migrates nothing.

  The script lives in the session scratchpad, not in the repo.
- **Left for the maintainer**: the upgrade test on a copy of their own database, merging #266 with a merge commit, and the v2.1.0 tag.

## 2026-12-09 — Equipment report (#223), AFK lane

- #223 implemented on `feat/issue-223-equipment-report` in four slices (rules and strings, page with tasks, order/history/memory, print and narrow screens) by Sonnet implementers, reviewed on two axes by Opus, findings fixed. Spec written to `doc/gui/report.md`, at the space address `/s/<slug>/equipments/<id>/report`.
- Same session: Dependabot #259 (TypeScript 6) fixed by dropping the deprecated `baseUrl` from `frontend/tsconfig.json`; stale PRs #111 and #108 closed; 15 needs-triage issues triaged (8 ready-for-agent, #145 closed as obsolete, #103 and #118 ready-for-human, #179/#85/#82/#84 wait for a decision).

## 2026-12-10 — Equipment report UX improvements (#223), AFK lane

- Hands-on UX pass over the running demo instance (headless Chromium, since the DevTools MCP browser cannot launch here): every control, all four languages, persistence, Reset, the decommissioned equipment, print CSS, real A4/Letter PDFs, dark theme, 375 px. The feature held everywhere probed; three measured defects became improvements, specced first in `doc/gui/report.md`.
- Implemented on `feat/issue-223-report-ux` (stacked on `feat/issue-223-equipment-report`), test-first, one commit per slice plus a review round: the note line prints only the notes the document shows (boiler and outboard documents no longer explain absent symbols); Overdue and Due soon are disabled when they would select nothing; the shortcut and sort buttons are 32 px on narrow screens. The shared Export dialog, `shortcutDisabled` and the global `.btn--small` are untouched.
- Reviewed on two axes (Standards, Spec): no spec violations, no scope creep; the findings (sole-trigger note tests, six timing keys covered, the timing-keys list shared with the Overdue cell) were fixed test-first. Local gates green: lint, typecheck, build, `test:unit` 5981 passed, `pnpm test` 187 passed, `pnpm test:prod` 188 passed.
- The demo instance at `127.0.0.1:3001` was rebuilt from this branch and restarted, so the improved report can be tried at once.
- Decisions await the maintainer in the PR body, the main one being whether the bundled test-and-fix commits should be split per the two-commit bug-fix rule.

## 2026-12-10 — The ready-for-agent batch (8 small issues), AFK lane

- All eight `ready-for-agent` issues ran the AFK lane end to end — implementer (test-first), two-axis review, findings fixed test-first: #211 (web-UI cache headers), #199 (CI checkout depth so the version shows again), #83 (file sizes that round to a boundary display in the next unit), #187 (the navigation heading checks match exactly, Not Found can no longer pass them), #174 (the tab bar reaches portrait tablets, up to 1023 px), #210 (the group picker closes its inline form when a group is picked), #172 (the intervention form warns on a reading lower than the equipment's), #171 (turning the hour-meter off asks about hours-interval tasks first).
- #211 and #199 are merged with green CI as PRs #271 and #270 (a transient Maven Central 429 on #270's `build-frontend` was settled by re-running the failed job). The six other lanes are complete — branches pushed, PR bodies written — but the session's permission gate then denied every further `gh pr create` (smart-approve kept asking for a confirmation nobody was there to give, while edits, comments and the two merges above passed). The six commands sit in the session report; each branch carries everything CI needs.
- Review rounds: #211's cache-policy table moved into the black-box SPA suite and gained the missing-asset boundary rows; #174's phone-width comment cites only the docs that pin its claims; #171's `confirmed` comment now says "on or off". #187, #199, #210 and #172 reviewed clean. Open product calls are recorded in each PR body under "Decisions for the maintainer" (the #171 and #172 warnings' edge behaviour, #174's width-based rule, #210's No-group case, #83's two-tier scope, #211's root-file cache policy).
- Docs pass (this commit): the ROADMAP follow-ups line is ticked for the batch, README carries lines for the five user-visible changes, and this STATUS entry rides #171's branch per the batch plan.

## 2026-12-11 — Triage of 13 old issues and release v2.2.0, AFK run

- **Triaged and decided** (one batch of questions, then AFK): #11 closed (the update notice is enough); #82 skipped by the maintainer; #235 kept open with only its blocker line updated; #279 filed ("today" in the user's timezone); #12/#20, #26, #72, #84, #85 and #179 built; #103, #118 and #236 specced only, as docs PRs.
- **Landed on `release/v2.2.0`** (each squash-merged from a "Part of #N" PR with green CI): #281 (#85, a task's equipment change is a 400), #280 (#179, exceptional interventions count on the card's "Last:" line), #282 (#12, #20, linux-arm64 and darwin-arm64 builds with a smoke test), #286 (#84, orphan files move to `files/.orphans/` at startup), #287 (#72, calendar dates are plain dates, schema 14), #288 (#26, task photos, schema 15).
- **#72 migration-rule finding**: the upgrade check on a copy of the real database showed that the approved rule `+12 hours` would have moved 331 of 357 interventions, because they are stored at 12:00Z, a day later. The rule became `'+11 hours','+59 minutes'`: no Europe/Paris date moves. The cost is that local midnight in UTC+12 reads a day early. This is decision number one of the release PR.
- **Spec PRs waiting for approval** (base `release/v2.2.0`, not merged): #283 (#236), #284 (#103), #285 (#118; its replacement does not reset the reading).
- **Left open**: the backup walk (`addFilesTree`) is not covered by the unreadable-directory skip (pre-existing).
- **Next:** the maintainer reads the release PR "Release v2.2.0", merges with a merge commit, tags v2.2.0 and checks the release assets (linux-arm64 and darwin-arm64 are published for the first time).

## 2026-12-15 — The optional second factor (#236), AFK lane

- **The spec was approved and merged**: the maintainer approved all 17 decisions of PR #283 and merged it; the implementation branch, stacked on the spec branch, opened PR #291 carrying only the five feature commits.
- **Implemented on `feat/issue-236-second-factor`**, one commit per slice of the approved plan, each test-first:
  - **Slice 1** — TOTP with the standard library (RFC 6238 vectors, ±1 window, once-only, constant-time), recovery codes (`k7qm2-x9cfd`, SHA-256, case/dash/space-insensitive), schema v16 (`second_factors`, `recovery_codes`, `sessions.pending`, `sessions.wrong_codes`), startup cleanup of unconfirmed setups; the account's factor and codes go with the account.
  - **Slice 2** — the turn-on API (`setup` with `rsc.io/qr` on the server, `confirm`, `recovery-codes`) and the Settings UI: the Account line (`Off` / `On · N recovery codes left`, warning from 3), the Second factor page's three steps (password → QR + key + code → codes with Copy/Download), New recovery codes.
  - **Slice 3** — the sign-in code step: the pending session (5 min, opens nothing but the code step, ends at 5 wrong codes), `POST /api/session/second-factor` (app code or recovery code in one field), shared guessing counters with `step=code` in the log line, sign-out ends a pending session, the code step on the sign-in page and the invite page's "I already have an account", and a set-password link that saves the password but no longer signs in (the page hands the sign-in page the username).
  - **Slice 4** — `disable` (password + code, no session ended, danger style), `openmaintenance account remove-second-factor` (removes the factor and ends every session, pending ones included; "has no second factor." and exit 0 without one), the admin's accounts list marking ` · second factor`.
- **Merged main into the branch** (PR #291 opened CONFLICTING: release v2.2.0 had taken schema v14 for plain dates and v15 for task photos after the spec was written): the second factor's schema moved from v14 to v16, `CurrentSchemaVersion = secondFactorSchemaVersion` carried every version assertion along, the migration test takes main's stricter end-version assertion, and doc/accounts.md, ROADMAP and this entry say v16. Post-merge gates green: `go test ./...`, `make vulncheck`, `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `test:unit` 6293 passed, `pnpm test` 197 passed, `pnpm test:sign-in` 161 passed and one failure whose cause the flake bullet below explains.
- **Tests**: table-driven Go tests in `internal/accounts` and `internal/db`, black-box `httptest` suites in `backend/tests` (turn-on, code step, disable, set-password link), lib Vitest suites, and `tests/sign-in/second-factor.spec.ts` (11 flows, desktop + mobile) with a TOTP helper in `instance.ts`. Local gates green: `go test ./...`, `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `test:unit` 6239 passed, `pnpm test` 193 passed, `pnpm test:sign-in` 157 passed.
- **Deviations from the spec, for the maintainer**: (1) the GUI's "On since YYYY-MM-DD." cannot be rendered — no API carries `confirmed_at` (the approved accounts.md pins GET /session to `second_factor` + `recovery_codes_left`); the on-state shows the codes-left line only. (2) The fifth wrong code answers 400 "Wrong code." like any wrong code; the 401 comes on the next attempt (the accounts.md answer table reads either way; this one keeps "the same answer for a wrong code").
- **The "instance-section flake" was no flake**: the page-wide `getByLabel('Link')` after the invite dialog matches by substring, and the Accounts list holds an "Actions for factor-link-…" button once this branch's second-factor suite has created that account in the shared sign-in database — the desktop project creates it before the mobile project's instance-section runs, so every full two-project run failed while single-project runs passed. The two page-wide assertions (instance-section.spec.ts, space-invites.spec.ts) now use `getByLabel('Link', { exact: true })`; the suite passes 162/162.
- **Next**: watch CI on PR #291, then the two-axis review round the lane calls for.

## 2026-12-23 — Second factor corrections (#293) and the backlog

- **#293**: the review findings of PR #291 were merged without their corrections. Each write now refuses what another request did at the same time: `RecordAcceptedStep` accepts only a later step, `ConfirmSecondFactor` only an open setup, `StartSecondFactorSetup` never replaces a second factor that is on. The code step and the confirmation call `refusePlainHTTP`.
- **Tests**: `internal/db/secondfactor_once_test.go`, and `tests/second_factor_race_test.go`, which runs the competing request inside a clock read, so the order is the same on every run.
- **Approved by the maintainer**: the specs of #103 (PR #284) and #118 (PR #285); for #279, the browser sends its own date; for #82, "due soon" is the last 20% of the interval, 30 days or 10 h at most. #235 closed as not needed now. Dependabot #292 merged.
- **Next:** short specs for #279 and #82, then #103, #118, #279 and #82 on `release/v2.3.0`.

## 2026-12-23 — Release v2.3.0: the four due-status and hour-meter issues

- **Landed on `release/v2.3.0`** (each squash-merged from a "Part of #N" PR with green CI): #296 (#82, the due-soon window is the last 20% of the interval, 30 days or 10 h at most), #297 (#279, the client sends its own "today"), #298 (#103, missing values are Incomplete, never invented), #299 (#118, hour-meter replacement and total hours, schema 17). The second factor (#236, #293, schema 16) was already on `main` and is released here for the first time.
- **#118**: `models.Replacements` holds the counter periods and the totals; `db` reads them with every equipment, so `ComputeDueStatus` and `hours_total` use the same sums. `hourmeter.CheckCounterPeriods` checks a save in its own transaction. Small differences from the spec: a "Not now" button when there is no reading, a report note for the "Total hours" column, header actions that wrap on a phone.
- **Upgrade rehearsal** on a copy of the former local database (357 interventions): schema 13 → 15 with the published v2.2.0, then → 17 with this branch. Every row of the compared tables is unchanged between 15 and 17, no intervention became a replacement, each start made a backup, and v2.2.0 refuses the upgraded database.
- **Spec corrected**: `doc/gui/settings.md` no longer says "On since": no API carries that date (approved by the maintainer).
- **Local clean-up**: the merged branches, the old worktrees and the 7 stashes are deleted.
- **Next:** the maintainer merges the release PR with a merge commit, tags v2.3.0 and upgrades the server. Milestone 11 (translation) has no issue.
