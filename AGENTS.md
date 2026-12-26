# OpenMaintenance Agent Guide

## Project Overview

- **Purpose**: Free, open-source web app for tracking maintenance tasks (boats, cars, homes, etc.).
- **Self-hostable**: Designed to be easily self-hosted.
- **Minimalist**: React for the UI ([ADR 0005](./doc/adr/0005-react-web-ui.md)), and as few dependencies as possible beyond it. The codebase stays independent and simple.

## Architecture

| Layer | Location | Stack |
|-------|----------|-------|
| Backend | `backend/` | Go + Echo + SQLite |
| Frontend | `frontend/` | React 19 (TSX) + Vite |
| API spec | `backend/api/openapi.yaml` | OpenAPI (single source of truth) |

The backend serves the frontend as embedded static files. The frontend TypeScript client is generated from the OpenAPI spec.

## Agent Map

### Starting a new feature
1. Read [`doc/overview.md`](./doc/overview.md) — product vision and principles
2. Read [`doc/data-model.md`](./doc/data-model.md) — Equipment, Task, Intervention, hour-meter rules
3. Read [`CONTEXT.md`](./CONTEXT.md) for the terms, and the ADRs in [`doc/adr/`](./doc/adr/) that touch the area
4. Read the specs of the area: its page in [`doc/gui/`](./doc/gui/), and the topic docs that [`doc/README.md`](./doc/README.md) lists (accounts, spaces, attachments, server, security)
5. Read `backend/api/openapi.yaml` — API contract
6. Load the React skill: `.agents/skills/react/SKILL.md`

**Spec first, code second**: before writing any implementation, update the relevant files in `doc/` to reflect the new behaviour. Present the spec to the user and wait for approval before touching any code.

### Fixing a bug
1. Load the bug-fix skill: `.agents/skills/bug-fix/SKILL.md`
2. Follow every step in order — do not skip the failing test step
3. Step 3.5 classifies the bug by layer (business logic / API / frontend); that choice decides which test skill to load and where the failing test goes — pin the bug at the lowest layer that can produce it

### Modifying the API
1. Edit `backend/api/openapi.yaml` first
2. Run `make generate-openapi` to regenerate the Go server stubs
3. Run `pnpm run generate:api` in `frontend/` to regenerate the TS client

### Do not touch (generated files)
- `backend/internal/generated/openapi.gen.go` — regenerate via `make generate-openapi`
- `frontend/generated/` — regenerate via `pnpm run generate:api` in `frontend/`
- `backend/static/` — regenerate via `make build`

## Commands

| Task | Command | Working dir |
|------|---------|-------------|
| Start both servers | `make dev` | repo root |
| Start backend | `go run -tags noasm .` | `backend/` |
| Start frontend (dev) | `pnpm dev` | `frontend/` |
| Build everything | `make build` | repo root |
| Build backend only | `make build-backend` | repo root |
| Build frontend only | `make build-frontend` | repo root |
| Regen OpenAPI (Go) | `make generate-openapi` | repo root |
| Regen API client (TS) | `pnpm run generate:api` | `frontend/` |
| Lint frontend (React hooks rules, fails on any warning) | `pnpm lint` | `frontend/` |
| Typecheck frontend | `pnpm run typecheck` | `frontend/` |
| Run frontend unit tests (Vitest, `src/**/*.test.{ts,tsx}`, plus build tests in `*.test.ts` at the frontend root) | `pnpm test:unit` | `frontend/` |
| Run frontend tests. **Deletes every equipment and group of the backend on :3001**, one you started included | `pnpm test` | `frontend/` |
| Run the same tests on the production build (its own binary, port 3201 and database) | `pnpm test:prod` | `frontend/` |
| Run the sign-in specs (`tests/sign-in/`, their own instance and database) | `pnpm test:sign-in` | `frontend/` |
| Run backend tests | `go test -tags noasm ./...` | `backend/` |
| Check the backend dependencies for vulnerabilities (waivers in `.github/vulnerability-waivers.txt`) | `make vulncheck` | repo root |
| Check the frontend dependencies for vulnerabilities | `make audit-frontend` | repo root |
| Check the links, anchors and commands named in the Markdown files | `make check-docs` | repo root |

Servers run on:
- Backend: `http://localhost:3001`
- Frontend (dev): `http://localhost:5173`

> See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for repo structure, workflow, and setup instructions.

## Skills

| Skill | File | When to use |
|-------|------|-------------|
| Bug fix | `.agents/skills/bug-fix/SKILL.md` | Entry point for every bug fix — classifies the bug by layer |
| React | `.agents/skills/react/SKILL.md` | Any frontend code change |
| Go tests | `.agents/skills/go-test/SKILL.md` | Backend branch: table-driven logic tests and `httptest` handler tests (called by bug-fix skill) |
| Run the app | `.claude/skills/run-openmaintenance/SKILL.md` | Build, run, seed and drive the app |
| Non-regression tests | `.agents/skills/non-regression-test/SKILL.md` | Frontend branch: Playwright test mechanics (called by bug-fix skill) |

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues for `vtellier/OpenMaintenance`, via the `gh` CLI. See `doc/agents/issue-tracker.md`.

### Triage labels

Uses the five default label strings: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `doc/agents/triage-labels.md`.

### Domain docs

Single-context: one root `CONTEXT.md` plus ADRs in `doc/adr/`. See `doc/agents/domain.md`.

### AFK runs

When the maintainer hands over an issue and leaves: `doc/agents/afk-workflow.md` for one issue, `doc/agents/afk-night.md` for a release branch of several.

## Rules

### Code quality
- After every frontend change: `pnpm run build` in `frontend/`
- After every backend change: `go build` in `backend/`
- After every documentation change: `make check-docs`
- **While you code, run only the tests of what you change**: `go test -tags noasm ./tests/ -run EquipmentPhoto`, `pnpm test:unit src/lib/photos.test.ts`, `pnpm test equipment-photo`. Run the full suite of the layer once, when the work is finished; CI runs all of them on the pull request
- Before modifying React code: re-read the **Gotchas / Pitfalls** section of the React skill. Before writing Go tests: the one of the Go tests skill
- Use `curl` to test backend changes; use Chrome DevTools MCP for frontend

### Bug fixes
- Always load `.agents/skills/bug-fix/SKILL.md` first — it owns the full workflow
- Never apply a fix before a failing test **at the right layer** is in place — Go test for business logic, `httptest` for the API contract, Playwright for frontend rendering/interaction
- Always two commits: one for the failing test, one for the fix — never combine them

### GitHub workflow
- **Features and bug fixes** must be linked to a GitHub issue — create or confirm one exists before starting work
- Branch name: `type/issue-N-short-slug` (e.g. `fix/issue-9-confirm-loop`, `feat/issue-12-add-equipment`)
- Open a PR once the work is ready; the PR description must reference the issue (`Closes #N`, or `Part of #N` when the base is a release branch)
- **Small chores** (docs, typos, minor formatting) may be committed directly to `main` without an issue or PR
- You may run `gh` commands, create branches, and push them without asking first
- **Never push to `main`** without asking first
- When I ask you to monitor a PR, use `gh pr checks <PR> --watch` to wait for the jobs to finish

### Git and documentation
- A change of behaviour updates its spec in `doc/` in the same pull request, and `CONTEXT.md` when it brings a new term
- Update `README.md` when a feature, the installation or the configuration changes (keep it short)
- Append a session summary to `STATUS.md` before ending a session, in 10 lines at most: what landed, what was decided and why, what is next. When a new month starts, move the older months to `doc/status-archive.md`
- Update `ROADMAP.md` after completing work (`/update-roadmap` command or manual)
- One commit per logical change; ask for confirmation before committing

### Behavior
- Ask when there is ambiguity — do not guess
- Medium sized answers — answer only what was asked
- Do not over-plan — match scope to the request
- Do not delete unrecognized files
- Do not compact context without asking for confirmation
- When a port is busy, identify the process and offer to kill it — do not switch ports

### Background tasks (OpenCode only)
- Use the `opencode-pty` plugin to run background tasks — never bypass it

## Prerequisites

- **chrome-devtools-mcp** (global npm): `npm install -g chrome-devtools-mcp`
