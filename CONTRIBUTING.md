# Contributing to OpenMaintenance

## Tech stack

| Layer | Location | Stack |
|-------|----------|-------|
| Backend | `backend/` | Go + Echo + SQLite |
| Frontend | `frontend/` | React 19 (TSX) + Vite |
| API spec | `backend/api/openapi.yaml` | OpenAPI 3.0 (single source of truth) |

The backend embeds the compiled frontend and serves it as static files. The TypeScript API client is generated from the OpenAPI spec.

## Prerequisites

- Go: the version on the `go` line of `backend/go.mod` (a `go` of 1.21 or later downloads it on first use, unless `GOTOOLCHAIN=local` is set; an older one needs Go installed from go.dev/dl)
- Node.js 22.12+ (required by Vitest) + pnpm
- A C compiler (`gcc`): the SQLite driver needs cgo. Cross-building the Windows binary also needs `x86_64-w64-mingw32-gcc` (Debian/Ubuntu: `gcc-mingw-w64-x86-64`)
- A Java runtime (`pnpm run generate:api` runs openapi-generator)
- `oapi-codegen` v1.16.3: `make generate-openapi` installs it when `$(go env GOPATH)/bin/oapi-codegen` is missing. It does not check the version: if you have another one there, delete it first.

## First time after cloning

Git does not hold the generated code, the dependencies or `backend/static`. From the repo root:

```bash
make generate-openapi     # Go server stubs
make static-placeholder   # a stand-in page in backend/static, which the binary embeds
(cd frontend && pnpm install --frozen-lockfile && pnpm run generate:api)
```

## Running locally

```bash
make dev        # starts backend (port 3001) and frontend dev server (port 5173)
```

`make dev` and `go run -tags noasm .` run the backend from a temporary directory with a fresh `config.yaml`, which listens on `127.0.0.1`, so they start with no account. A built binary (`backend/bin/openmaintenance`) keeps its own `config.yaml`: if an older version wrote it, it has no `server.host` and the server refuses to start with no account. Add `host: 127.0.0.1` under `server:`, or `allow_open_access: true` to reach it from a phone ([doc/server.md](./doc/server.md#refuse-to-start-228)).

Or separately:

```bash
# Backend
cd backend && go run -tags noasm .

# Frontend
cd frontend && pnpm dev
```

## Frontend unit tests

Pure frontend logic (formatters, date helpers, form rules) is unit-tested with [Vitest](https://vitest.dev/). It reuses `frontend/vite.config.ts`, so the `@` and `@generated` imports resolve as in the app. Neither server needs to be running.

```bash
cd frontend
pnpm test:unit                       # run once, as CI does
pnpm exec vitest                     # watch mode
TZ=America/New_York pnpm test:unit   # use another timezone as "local"
pnpm exec vitest run --project Europe/Paris   # one timezone only
```

Every test runs once in your own timezone (the `local` project) and once in each timezone listed in `TEST_TIMEZONES` in `vite.config.ts`: UTC, two zones east of it and two west. Date code therefore cannot pass only where it was written. Each timezone runs in its own process (the `forks` pool), because `TZ` applies to a whole process.

Put each test next to the module it covers, named `<module>.test.ts` (e.g. `src/lib/format.test.ts`), and test through the module's exported functions. A test of the build itself (the `Makefile`, `vite.config.ts`) sits at the frontend root instead, like `build-version.test.ts`. Vitest collects `src/**/*.test.{ts,tsx}` and `*.test.ts` at the frontend root; the Playwright specs in `frontend/tests/` keep running with `pnpm test`.

## Common commands

| Task | Command | Working dir |
|------|---------|-------------|
| Build everything | `make build` | repo root |
| Build backend only | `make build-backend` | repo root |
| Build frontend only | `make build-frontend` | repo root |
| Regen OpenAPI Go stubs | `make generate-openapi` | repo root |
| Regen TS API client | `pnpm run generate:api` | `frontend/` |
| Lint frontend (React hooks rules) | `pnpm lint` | `frontend/` |
| Typecheck frontend | `pnpm run typecheck` | `frontend/` |
| Run frontend unit tests | `pnpm test:unit` | `frontend/` |
| Run frontend tests | `pnpm test` | `frontend/` |
| Run frontend tests against the production build | `pnpm test:prod` | `frontend/` |
| Run the sign-in specs on their own instance | `pnpm test:sign-in` | `frontend/` |
| Run backend tests | `go test -tags noasm ./...` | `backend/` |
| Seed demo data into a running, empty backend | `make seed` | repo root |
| Check the backend dependencies for vulnerabilities | `make vulncheck` | repo root |
| Check the frontend dependencies for vulnerabilities | `make audit-frontend` | repo root |

## Translations (i18n)

OpenMaintenance uses [Lingui 6](https://lingui.dev) with Vite's native macro transform for internationalization. English is the source language; French and Spanish translations live in PO catalog files.

### Adding or changing a translatable text

1. **In React components (JSX):** Use the `<Trans>` macro from `@lingui/react/macro`:
   ```tsx
   import { Trans } from '@lingui/react/macro'
   
   <h1><Trans>Dashboard</Trans></h1>
   ```

2. **In plain JavaScript/TypeScript:** Use the `i18n._()` method from `@lingui/core`:
   ```ts
   import { i18n } from '@lingui/core'
   
   const title = i18n._('Delete {0}?', { 0: space.name })
   ```

3. **For messages with placeholders (ICU MessageFormat):**
   ```tsx
   import { Trans } from '@lingui/react/macro'
   
   <Trans>{count} item</Trans>
   // or with explicit plural forms:
   <Trans>{count, plural, one {# item} other {# items}}</Trans>
   ```

4. **For explicit message IDs:**
   ```tsx
   import { t } from '@lingui/core/macro'
   
   const msg = t({ id: 'confirm.delete', message: 'Are you sure?' })
   ```

### Extracting and updating catalogs

After adding or changing messages in the code:

```bash
cd frontend
pnpm lingui:extract   # Extract messages from source files to PO catalogs
pnpm lingui:compile   # Compile PO catalogs to TypeScript/JSON for runtime
```

The extractor writes messages to `src/locales/{locale}/messages.po`:
- `en/messages.po` — source language (English), auto-populated from code
- `fr/messages.po` — French translations
- `es/messages.po` — Spanish translations

### Verifying catalogs are in sync

```bash
pnpm lingui:check    # Fails if catalogs are not up to date with code
```

This runs in CI to prevent half-translated releases.

### Lingui configuration

The Vite plugin with native macro transform is configured in `frontend/vite.config.ts`. The Lingui configuration lives in `frontend/lingui.config.js`. Only the detected language is loaded at runtime, so the content security policy is unchanged.

### Translator workflow

PO files can be opened directly in standard translation tools (Poedit, Lokalise, Crowdin, etc.). Translators only need to edit the `.po` files; they never touch the source code. Each message in the PO file includes:
- `msgid` — the source language message (English)
- `msgstr` — the translation
- Context from `/* lingui-set */` directives or `comment` in message descriptors

See the [Lingui documentation](https://lingui.dev) for the full message format reference (ICU MessageFormat).

`make seed` only runs on an empty database. If the database already holds an equipment or a group, it creates nothing and exits with an error. To start again, stop the backend, delete its database file (`database.path` in `config.yaml`, `./maintenance.db` by default), and start it again.

## Repository structure

```
OpenMaintenance/
├── backend/
│   ├── api/                  # OpenAPI spec (source of truth)
│   ├── cmd/                  # seed (demo data), vulncheck (dependency check)
│   ├── internal/
│   │   ├── accounts/         # Account rules: username, password, hashing, guess limiter
│   │   ├── apierror/         # Coded refusals: code, params, English sentence
│   │   ├── attachments/      # Documents and photos: rows and files
│   │   ├── cli/              # Server commands: `account …`
│   │   ├── clientip/         # Client IP and HTTPS, through trusted proxies only
│   │   ├── config/           # Deployment config loader
│   │   ├── db/               # SQLite init and queries
│   │   ├── filestore/        # Where the database and files/ live
│   │   ├── generated/        # Auto-generated — do not edit
│   │   ├── handlers/         # Echo route handlers
│   │   ├── hostcheck/        # Host header check: 421 for names that are not listed
│   │   ├── hourmeter/        # Hour-meter readings
│   │   ├── logic/            # Business logic (due status, etc.)
│   │   ├── models/           # Go data models
│   │   ├── spa/              # Serves the embedded web UI
│   │   ├── spaces/           # Space rules
│   │   └── updater/          # Update check
│   ├── static/               # Auto-generated — do not edit
│   ├── tests/                # Black-box HTTP tests (package tests)
│   └── main.go
├── frontend/
│   ├── generated/            # Auto-generated — do not edit
│   ├── src/                  # App code, with Vitest unit tests beside it (*.test.ts)
│   ├── tests/non-regression/ # Playwright non-regression specs
│   └── tests/sign-in/        # Sign-in specs, run on their own instance (pnpm test:sign-in)
├── doc/                      # Product specs (source of truth for behaviour)
│   ├── README.md             # Index of the specs
│   ├── overview.md
│   ├── data-model.md
│   ├── configuration.md
│   ├── localisation.md
│   └── gui/                  # Per-screen UI specs
├── AGENTS.md                 # Guide for coding agents
├── ROADMAP.md                # Development progress
└── STATUS.md                 # Session-by-session activity log
```

## Workflow

### Spec first

Before writing any code, update the relevant file in `doc/` to describe the new behaviour. Get agreement on the spec before touching implementation.

### Modifying the API

1. Edit `backend/api/openapi.yaml`
2. `make generate-openapi` — regenerates Go stubs
3. `pnpm run generate:api` in `frontend/` — regenerates TS client

### Do not edit generated files

- `backend/internal/generated/openapi.gen.go`
- `frontend/generated/`
- `backend/static/`

### Bug fixes — test at the right layer

Every bug fix must be accompanied by a test that fails on the unfixed code. Pin the bug at the **lowest layer that can produce it**:

| Where the bug lives | Failing test goes in | Style | Run with |
|---|---|---|---|
| Business logic (`internal/logic/`, `internal/db/` query behaviour) | `backend/internal/<pkg>/*_test.go`, next to the code | table-driven, no HTTP | `cd backend && go test -tags noasm ./...` |
| API contract / handler (status codes, validation, response shape, cascades) | `backend/tests/*_test.go` | `httptest` via the existing `newTestServer(t)` harness | `make test-backend` |
| Frontend rendering / interaction / reactivity | `frontend/tests/non-regression/*.spec.ts` | Playwright | `pnpm test` from `frontend/` |

Add a Playwright spec on top of a backend test only when the UI can regress independently of the backend.

`backend/tests/` is a black-box `package tests`; the shared harness `newTestServer(t)` and the `seedEquipment` / `seedHourEquipment` helpers live there already — reuse them rather than writing a new one. Every go command of the project carries `-tags noasm` (#363): the image decoders read members' files and are built without their assembly, so Go's bounds checks cover all of the decoding. `make test-backend` runs `go test -tags noasm ./...` from `backend/`, so it covers both kinds of backend test.

All existing tests must still pass before you commit.

### Git

- One commit per logical change
- Update `ROADMAP.md` when completing a milestone item
- Append a short summary to `STATUS.md` at the end of a working session; older months move to `doc/status-archive.md`

### Schema migrations

The SQLite database carries its own `schema_version` in a `meta` table. When you change the schema, append a numbered migration in `backend/internal/db/migrations.go` and bump `CurrentSchemaVersion`. See [`doc/db-migration.md`](./doc/db-migration.md) for the bootstrap rules and startup flow.

### Dependency checks

CI checks the dependencies against known vulnerabilities on every pull request (#232). A finding fails the build. Run the same checks locally from the repo root:

- **Backend**: `make vulncheck` runs `govulncheck` (pinned) through `backend/cmd/vulncheck`. It reports only vulnerabilities in code the binary can reach, the Go standard library included. The usual fix is a dependency bump, or a newer Go version in the `go` line of `backend/go.mod`: CI's `actions/setup-go` installs exactly that version (it ignores a `toolchain` line), and the pinned `govulncheck` itself needs Go 1.26 or later.
- **Frontend**: `make audit-frontend` runs `pnpm audit --prod` through `frontend/scripts/audit-check.mjs`. It checks the shipped dependencies only (React, the emoji picker), at high severity or above.

A finding that has no fixed version yet can be waived: add one line to `.github/vulnerability-waivers.txt`, `<advisory ID> <YYYY-MM-DD> <reason>`, for example `GO-2026-1234 2026-12-08 no fixed version yet`. The ID is `GO-…` or `GHSA-…`, the date is the day of the waiver, and the reason runs to the end of the line. A malformed line fails the check. Remove the line once a fix ships: CI enforces it, because a waived advisory that has a fixed version fails the check until you update the dependency and delete the waiver.

Report a vulnerability privately, as [SECURITY.md](./SECURITY.md) describes, not in a public issue.

Dependabot proposes updates every week for `gomod` (`backend/`), `npm` (`frontend/`) and `github-actions` (`.github/dependabot.yml`), with minor and patch updates grouped into one pull request per ecosystem. A major update gets its own pull request.

### Releases and versioning

Versions follow [Semantic Versioning](https://semver.org/) with a `v` prefix (`v1.2.3`). The version is derived at build time from the latest release tag (`v` and a digit) via `git describe --tags --match 'v[0-9]*' --always --dirty` (the `Makefile`'s `VERSION` and `getVersion()` in `frontend/vite.config.ts`) — no `VERSION` file to maintain. Tags of any other name, such as `pre-react`, never name a build.

A release that gathers several issues uses a branch `release/vX.Y.Z`. Each issue's pull request targets it, says `Part of #N` and is squash-merged. One release pull request into `main` then carries the `Closes #N` lines, and is merged with a merge commit, so `main` keeps one commit per issue.

To cut a release, from `main`:
```bash
git tag v1.2.3
git push origin v1.2.3
```

CI/CD picks up the tag and produces versioned release binaries named `openmaintenance-vX.Y.Z` (Linux x86-64), `openmaintenance-vX.Y.Z-linux-arm64`, `openmaintenance-vX.Y.Z-darwin-arm64` and `openmaintenance-vX.Y.Z.exe` (Windows). Between releases, local builds show `v1.2.3-N-gSHA` (N commits after the tag) in the filename. Uncommitted changes append `-dirty`.

## Coding agents

See [`AGENTS.md`](./AGENTS.md) for the full agent guide, skill map, and rules.
