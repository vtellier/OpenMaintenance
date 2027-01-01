# Session Summary

Oldest first. Entries before December 2026 are in [`doc/status-archive.md`](./doc/status-archive.md).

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

## 2026-12-23 — Quality check of the docs against the application (#301)

- **Method**: six auditors compared every spec, ADR, skill and guide with the code, and a second reader tried to refute each finding: 99 of 100 confirmed, about 80 in the docs and 20 in the code.
- **Docs** (PR #309): corrected, with the build steps for a fresh clone; entries before December moved to `doc/status-archive.md`; `make check-docs` now runs in CI.
- **Code**: seven bug issues, #302 to #308, each fixed test-first.
- **Decided while the maintainer was away**: an equipment or a task needs a name in the API too, as in the forms; the header does not emphasize an old reading on a decommissioned equipment, as on its card; `README.md` changes only with a feature, the installation or the configuration.
- **Next:** these fixes are on `main`, not in a release: v2.3.1 is the maintainer's to tag.

## 2026-12-24 — v3.0.0: the redesigned interface, specs (#313)

- **How**: an audit of v2.3.0, three visual directions, then a clickable prototype that the maintainer tried and approved. No app code yet.
- **Specs**: every page of `doc/gui/`, with new `design.md`, `search.md` and `photos.md`; the data model, `CONTEXT.md`, ADR 0014 (set aside is not a due status) and ADR 0015 (the server makes small copies of photos, with `golang.org/x/image`).
- **Decided**: read pages with a separate Edit; Home is Do next, tasks that may be overdue, one line for the old hour meters, a timeline, Can't do yet; several jobs logged at once, with undo; one photo per equipment; simpler words on screen only.
- **Left out**: part numbers, photo captions, importance levels, a whole-space report, the guided start (#312).
- **Next:** the issues listed in #313, built on `release/v3.0.0` with `doc/agents/afk-night.md`.

## 2026-12-25 — Night run: the v3.0.0 redesign (#313)

- **Landed:** all 13 issues (#315–#327, PRs #328–#340) squash-merged into `release/v3.0.0`; the release PR into `main` is open.
- **How:** Vibe wrote and fixed, Opus reviewed each issue against its spec, a Sonnet agent did the visual last pass; full suites run per issue.
- **Decided:** choices where the specs were silent are listed per issue in the release PR.
- **Watch:** CI's generator download from Maven Central sometimes answers 429 (rerun the job); `expiry-task-happy-path` fails just after local midnight.
- **Next:** test the schema 18 upgrade on a copy of a real database, merge with a merge commit, tag v3.0.0.

## 2026-12-25 — v3.0.0: data loss and double saves (#342–#349)

- **Landed on the branch** `fix/issue-342-v3-data-loss`, one PR into `release/v3.0.0`, each bug test-first: forms lock while saving and ask before being left, lost answers and ended sessions keep what was typed and say so, photo retries send only what is missing.
- **Review:** 13 findings, all fixed before the push.
- **Decided:** choices where the specs were silent are listed in the PR.
- **Watch:** `due-status-uses-local-today` fails in a full run after 12:00 UTC, on `release/v3.0.0` too (it counts the folded tasks before Home has loaded).
- **Next:** the maintainer reads the decisions, merges into the release branch and closes the issues.

## 2026-12-25 — A reading corrected elsewhere is not put back (#352)

- **Landed on the branch** `fix/issue-352-log-work-reading`, one PR into `main`, test-first.
- **Decided:** just before saving, an untouched prefilled reading is read again; if it changed, nothing is saved and the field takes the new one. Log work, Update hours, Read the hour meters, replacement and past work moved to another equipment.
- **Not changed:** editing a job sends its stored reading, and the server raises the equipment to it, even after "Correct the reading". That is a server rule, for its own issue.
- **Next:** the maintainer reads the PR and merges it.

## 2026-12-25 — Review fixes of #356 (photos and Done before)

- **Landed on the branch** `fix/issue-356-photos-and-done-before`: the equipment page's unreachable `ReadingDoubtModal` removed (its intervention form opens only for a replacement, so only the counter question can show), a sentence in `doc/gui/equipments.md` on what a Done before row holds, and a spec that a long title wraps there, never cut.
- **Verified:** the wrap spec fails when the title is cut (nowrap and ellipsis tried by hand on `.history-item__title`) and passes otherwise; `pnpm lint`, `pnpm run typecheck`, `pnpm run build` and `make check-docs` pass.
- **Blocked:** the write to `.agents/skills/react/SKILL.md` (its stale `HistoryList` references) was denied by a policy hook; left for the maintainer.
- **Next:** the maintainer applies the skill fix, reads the branch and opens the PR for v3.0.2.

## 2026-12-26 — #355 slice 4: the Coming up timeline holds dated tasks only

- **Done on `feat/issue-355-hour-meters-block`**: the "By hour meter: …, N h left" links under Home's Coming up timeline are removed, with their code (`hoursLines` in `lib/comingUp.ts`), styles and specs; a task counted in hours shows under the Hour meters block instead (doc/gui/dashboard.md, "Coming up").
- **The old reminder's specs updated** (the row stays in the block, the reminder line goes away): equipment-update-hours, reading-changed-elsewhere, home-may-be-overdue, incomplete-equipment, dashboard-no-same-hours-without-reading, freshness-reminder-dismiss-immediate; refused-values-still-ask needed no change.
- **Choices where the spec was silent**: an equipment whose reading the Tasks that may be overdue block asks for keeps its row in the Hour meters block, only the reminder skips it; the incomplete-equipment phone test scopes the shared-DB lists, its row being folded away otherwise; no file needed `git rm`, the links' code lived inside the modified files.
- **Gates green**: `pnpm test:unit`, lint, typecheck, build, `make check-docs`, and the 37 Playwright specs that mention Home (183 tests, two batches).
- **Next**: review, then #357.

## 2026-12-26 — #357 slice 5: History, phone margins, outlines and notes

- **Landed on `feat/issue-357-prototype-differences`**: History's equipment filter, From and To aligned on a computer, the page's own + Log work a secondary button, and on a phone the date ending at the row's right edge and the check mark centred on its tile; 20 px side margins on every phone page and the page title's tight leading; field and select outlines at the 3:1 design.md asks (`--muted`, not `--line`); the equipment page's notes muted secondary text under its name. With slices 1–4 already on the branch, #357 is complete.
- **Test fixed**: mobile-page-margins measured the loading title's h1 (PageLoading shows the task's name too), whose node the loaded page swaps out, so boundingBox() returned null; the locator is scoped to `section.page` and the measurement retried with `toPass`.
- **Gates green**: look.test.ts, history-against-prototype, mobile-history-row, mobile-page-margins (five consecutive runs), lint, typecheck, build, make check-docs.
- **Choices where the spec was silent**: retry the measurement rather than wait a fixed time; README.md untouched, no feature, installation or configuration changed.
- **Next**: review, then the PR.

## 2026-12-26 — #361 answers 6–9: tiles, line height, titles, top bar

- **Landed on `feat/issue-361-approved-ui-answers`**, test-first, one test commit and one fix commit per answer: the task page's facts tiles take the width of their text from 1024 px up (6); the base line height is 1.45 (7); every section title is 21 px and page and section titles weight 800 (8); the top bar's first item lines up with the page on a computer, the switcher case unmoved (9).
- **Tests:** look.test.ts pins 1.45; section-titles.spec.ts extended (Home's five titles, the page titles, the Can't do yet and search pages); task-page.spec.ts gains the tiles test; new top-bar-alignment.spec.ts with its README index and flow-map rows. Each observed red, then green.
- **Choices where the spec was silent:** the Can't do yet and search pages' section titles matched no rule at all — sized and weighted, their browser margins kept; the equipment group name, a span, takes weight 800 as a section title; modal titles left alone; Home's empty-variant titles are fixed by the same rules but only the variants with data are browser-tested.
- **Left undone:** answer 12 (the React skill) was applied afterwards; answers 2 and 10 change nothing by decision.
- **Next:** review, then the PR; #355, #357 and #361 ship as v3.1.0, #356 as v3.0.2 (ROADMAP milestones 36–39).

## 2026-12-26 — Spec: HEIC and AVIF photos (issue #363)

- **Asked:** a phone photo was refused ("only JPEG, PNG, WebP and GIF images are allowed"), almost certainly a HEIC file. Specify HEIC support and the other formats phones commonly give. No code in this session.
- **Decided with the maintainer:** HEIC and AVIF, converted to JPEG on upload, only the JPEG kept; tests on the photo routes and Log work; one issue, #363, `ready-for-agent`.
- **Found on the way:** decoding a 50 MP HEIC the simple way peaks at 521 MB, so the spec caps a conversion at 300 MB; **Try again** in Log work compares bytes, so it would store a converted photo twice, hence `upload_key`.
- **Not a bug of the app:** Firefox for Android offers the camera and the files, not the gallery, whatever the page asks.
- **Next:** weigh the HEVC patent note, try a photo straight from an iPhone and a Samsung phone, then implement #363.

## 2026-12-26 — #363 slice 2: HEIC photos accepted and converted to JPEG

- **Landed on `feat/issue-363-heic-avif-photos`**, test-first (red commit, then green): the `noasm` build tag on every go command of the project (Makefile, workflow, Playwright config, docs); HEIC/HEIF told from its `ftyp` box and converted to JPEG (quality 90) on the three photo routes, with `gen2brain/h265` v0.3.4; decoding on the request's goroutine, one thread, one at a time under the small copies' lock, a panic refused as "this photo could not be read"; orientation applied exactly once, main picture only, name kept with `.jpg`, `mime_type`/`size` of the JPEG; documents and JPEG/PNG/WebP/GIF untouched byte for byte.
- **Docs**: ADR 0016 (amends ADR 0015), `doc/file-storage.md`, `doc/gui/photos.md`, OpenAPI descriptions; the frontend tests quoting the old refusal reason updated.
- **Gates green**: `go test -tags noasm ./...`, the 17 new route tests, `pnpm test:unit` (312 tests), typecheck, lint, build, `make check-docs`. No Playwright run.
- **Choices where the spec was silent**: AVIF still refused this slice though the new reason already names it (slice 3); rotation carried by irot/imir boxes not applied (EXIF orientation only); the go commands quoted in `.agents/skills/*/SKILL.md` left untagged (environment block).
- **Next**: slice 3, AVIF with `gen2brain/gav1d`.

## 2026-12-26 — #363 slice 3a: HEIC rotation and colours

- **Landed on `feat/issue-363-heic-avif-photos`**, test-first (red tests from the previous run, then green): the `clap`/`irot`/`imir` boxes of the main item read out of the meta box and applied exactly once on the colour planes, the EXIF orientation only as a fallback; the declared matrix and range applied, Display P3 (colour codes or ICC profile) converted to sRGB, more than 8 bits reduced to 8, an HDR transfer code left as it is, transparency composited on white; grids stitched; the JPEG written without metadata. No RGBA copy anywhere on the path.
- **Test fix, justified**: `samePixels` compares at 8 bits per channel — `color.YCbCr.RGBA()` and `color.NRGBA64.RGBA()` answer 16-bit precise values where the RGBA `oriented()` builds replicates 8 bits, so full 16-bit equality could never hold between identical colours.
- **Gates green**: the in-package plane tests, the 17 in-scope route tests, all slice-2 route tests, `go build`; full `go test -tags noasm ./...` fails only the 50 MP and tile-count tests reserved for the limits slice. `make check-docs` green.
- **Choices where the spec was silent**: unknown matrix codes read as BT.601; an ICC profile wins over the colour codes for Display P3; primaries 11 and 12 both read as P3; a clap never suppresses the EXIF fallback; the output is always 4:2:0 (Go's encoder); a crop at an odd offset shifts the chroma phase by half a sample.
- **Next**: the limits slice (50 MP, 10 MB on the header, grid tile count, memory), then AVIF with `gen2brain/gav1d`.

## 2026-12-26 — #363 finished: limits, AVIF, the Log work tile

- **Landed on `feat/issue-363-heic-avif-photos`** (not pushed): HEIC and AVIF within 300 MB, hostile files bounded, AVIF with `gen2brain/gav1d` v0.4.1, the tile for a photo the browser cannot display.
- **Limits**: 50 MP; 30 MP for full colour with transparency; above 8 bits 14 MP (every HEIC, AVIF only with full colour or transparency). Figures in ADR 0016.
- **Decided**: only gav1d's AV1 decoder is used (its `avif` package starts goroutines); colour is converted before rotating; `moov` is hidden from h265.
- **Next**: full Playwright suite, review and merge; try a photo straight from an iPhone and a Samsung before the release.

## 2026-12-26 — v3.2.0 released and deployed (issue #363)

- **Landed:** HEIC and AVIF photos (PR #364, `dfa6238`), tagged v3.2.0 and deployed to maintenance.tellier.me; rollback `openmaintenance.v3.1.0` on the server.
- **Review:** found a lost JPEG write reported as saved, a small HEIC that exhausted memory, film grain over the memory limit and a grid that held the lock; all fixed before the merge.
- **Left as is:** conversions share the lock of the small copies, and decoding has no timeout.
- **Next:** try photos straight from an iPhone and a Samsung.

## 2026-12-26 — Several photos per equipment (issue #365), v3.3.0

- **Landed:** any number of photos per equipment, Arrange, an optional main photo and its chooser; schema 20. Setting or removing the main photo deletes nothing any more.
- **Decided with the maintainer:** deleting the main photo promotes the next of the equipment's own; the user can have photos and no main one; only its own photos are ordered.
- **CI:** the browser tests are split over 3 runners, the production ones over 2 and the sign-in specs apart: 8 minutes instead of 12.5. Agents run only the relevant tests while they code.
- **Review (Opus):** a job's photo copied twice by two requests at once, dialogs lost when a save and its reload both fail, the page scrolling behind Arrange, the focus lost after a choice; all fixed.
- **Left as is:** a copy whose file is gone from the server still hides its intact original, and is still the one chosen.
- **Next:** decide on that case; try Arrange by touch on a real phone.

## 2026-12-26 — MCP server: spec and tickets (issue #369)

- **Asked:** connect AI agents (Claude, Mistral) to an instance, securely; first use: turn the manual an agent has read into tasks. No code in this session.
- **Decided with the maintainer:** access tokens created in Settings, no OAuth; a level per token (read; change, the default; delete), chosen spaces and a chosen end; the program is checked in the chat, then saved all or none; last use and a server log, no activity screen; the official Go library.
- **Decided in the spec, to challenge if needed:** tokens end when the password changes; a task name the equipment already has is refused to agents; an agent never lowers a reading.
- **Found:** unknown addresses under `/.well-known/` answer the web UI with `200`, which could pass for an OAuth offer; fixed in #370.
- **Next:** #370 first, then #371 and #372 in parallel, #373, #374, #375. #376, the try with the real Claude and Mistral, is for the maintainer, after #371 and #373.

## 2026-12-27 — MCP: access tokens and /mcp (issue #370)

- **Landed (PR):** token routes on the API, `/mcp` with the official Go library, one tool (`list_spaces`), `mcp.enabled`, schema 21, `doc/mcp.md`, ADR 0017.
- **How tools work:** they call the API's handlers in process, as the token's account; a tool declares its level and its routes; its cases go in `backend/mcp_test.go`.
- **Decided:** JSON-RPC batches and `subscriptions/listen` refused; `remove-second-factor` leaves tokens; name 1 to 100 characters.
- **Next:** review and merge; #371 and #372 in parallel. The log line per change and the instructions to agents come with the first tool that changes something.

## 2026-12-27 — AFK night: v3.4.0, AI agents over MCP (issue #369)

- **Landed (release branch):** #370-#375 (PRs #377-#382): access tokens and `/mcp`, the AI agents page in Settings, read, create, change, log and delete tools; schema 21; no issue stopped.
- **Decided, to confirm (listed in the release PR):** `update_*` tools are marked destructive; a comment edit can raise a reading; `delete_task` gives no reading-in-doubt warning.
- **Seen in CI:** `search-page.spec.ts` (100-character limit) failed once with React error #185, then passed; may be a real bug.
- **Next:** review and merge the release PR with a merge commit, test the upgrade on a copy of the database, then #376 (try the real Claude and Mistral).

## 2026-12-27 — v3.4.0 released and deployed

- **Landed:** PR #383 (MCP, #370-#375), tagged `v3.4.0`, live on maintenance.tellier.me.
- **At review:** an agent's unrelated edit no longer re-applies a job's old hour reading; `delete_task` warns of a reading in doubt.
- **Upgrade:** schema 21, tried first on a copy of the live database. Rollback needs `openmaintenance.v3.3.0` and the startup backup.
- **Next:** #376 (real Claude and Mistral), #384 (search page failure seen once in CI).

## 2026-12-27 — French and Spanish: spec (issue #385)

- **Asked:** define the scope of the app in French and Spanish with regional formats. No code in this session.
- **Decided with the maintainer:** browser's language on a first visit, else English; two settings, language and region, instead of the five planned; saved in the browser and in the account, which wins; Lingui (ADR 0018); "vous" and "tú"; one AI review per language; one release, several PRs; the three existing kinds of tests.
- **Found:** `Intl` does not know every pair (French with the United States gives France's formats), so numbers and times fall back on the region's own locale.
- **Also:** `LICENSE` is Apache 2.0, the README and Settings say MIT: #386, for the maintainer.
- **Next:** #387 (foundation) and #388 (glossary) can start; then #389 and #390, #391-#394, #395 and #396, and #397 last.

## 2027-01-01 — AFK night: v3.5.0 localisation, partial release (issue #385)

- **Landed:** #387 (PR #398, 2143634), #388 (PR #399, 697f159), and #390 (PR #402, 28b93bf), each squash-merged into `release/v3.5.0` after green CI. The release-base browser-clock repair is d40ddd3.
- **Stopped:** #389 remains unmerged in draft PR #400 after its plural-helper slice failed twice. #391-#397 are blocked by #389 directly or through #391-#396, so they were not implemented.
- **Verified:** #390's final CI run 53091053280 is fully green; local production browser coverage is 604/604, and the release-clock repair's focused coverage is 44/44.
- **Next:** review the partial release PR and its decisions, test schema 22 on a copy of a real database, approve resuming #389 if the full localisation queue is wanted, then merge with a merge commit and tag only when the intended scope is ready.

## 2027-01-01 — Slice 1 of #394: translatable task page and task form

- **Landed:** on `feat/issue-394-translatable-task-screens`, the task page and task form texts are whole Lingui messages (74f94389 tests, 45830507 logic, c3832116 screens, 2767d1c4 catalogs); fr/es fall back to English until translated.
- **Decided:** back-label names use plain `i18n._`, which duplicates six macro msgids (Home, Equipment, History, Search, Settings, Can't do yet) as flagged entries; extract runs twice to reach a fixed point, and both keys keep working.
- **Left to their slices:** set-aside, give-dates and shared photos/documents texts (#393), and the shared dialogs' own buttons (FormDialog, ConfirmDialog, LoadFailed).
- **Verified:** lingui:check, lint, typecheck, build, the full unit suite (12971 passed) and `make build` all pass; no Playwright run.
- **Next:** slices 2 and 3 of #394, then the fr/es translations.

## 2027-01-01 — Slice 2 of #394: translatable log work, history and past work

- **Landed:** on `feat/issue-394-translatable-task-screens`, the log work, history and past work texts are whole Lingui messages (e9e36ef5 tests, aa3419df logic, c57e46fd screens, 986b19cd catalogs); fr/es fall back to English until translated.
- **Decided:** text constants became functions resolved when shown (logWorkLoadError, historyLoadError, pastWorkLoadError, undoChangedSinceText, hoursFieldLabel); the Continue button's 0 case is a `=0` plural form; data joins with " · " stay data, not messages.
- **Left to their slices:** dates, set-aside and give-dates texts, shared photos/documents texts (#393; log work's own photo texts are translatable in #394), the shared dialogs' own buttons (FormDialog, ConfirmDialog, LoadFailed, LeaveWithoutSaving), and format.ts/writeFailure.ts shared messages.
- **Verified:** lingui:check, lint, typecheck, build, the full unit suite (13127 passed) and `make build` all pass; no Playwright run.
- **Next:** slice 3 of #394, then the fr/es translations.

## 2027-01-01 — Slice 3 of #394: translatable search, report controls and Markdown export

- **Landed:** on `feat/issue-394-translatable-task-screens`, the search screens, the report page's controls and the Markdown export's headings are whole Lingui messages (872cf554 tests, 4e873f64 logic, d5f12166 screens, 4e466192 catalogs); fr/es fall back to English until translated.
- **Decided:** the report's default language follows the app's language (via the locale module), a remembered choice still wins and German stays in the picker; the export's cell words and its dialog were left out of this slice and made translatable by the review fixes; SearchDocumentViewer's Download stays #393's.
- **Left to their slices:** the shared dialogs' own buttons (FormDialog, ConfirmDialog, LoadFailed, LeaveWithoutSaving), dates and set-aside texts, shared photos/documents texts (#393), outOfServiceSinceText.
- **Verified:** lingui:check, lint, typecheck, build, the full unit suite (13193 passed) and `make build` all pass; no Playwright run.
- **Next:** the fr/es translations of #394's messages.

## 2027-01-01 — AFK night: v3.5.0 French and Spanish, complete (issue #385)

- **Landed:** #387-#397 are all squash-merged into `release/v3.5.0` (PRs #398-#400, #402, #404-#411); this replaces the partial release noted above.
- **Next:** review PR #403 and its decisions, test the schema 22 upgrade on a copy of a real database, look at the screens #409 and #410 never saw, then merge with a merge commit and tag.
