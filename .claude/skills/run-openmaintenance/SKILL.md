---
name: run-openmaintenance
description: Build, run, seed, and drive OpenMaintenance. Use when asked to start the app, run it, seed it with demo data, take a screenshot of its UI, interact with the running app, or verify a frontend or backend change.
---

OpenMaintenance is a Go + React web app served from a single binary on port 3001. Drive it with the Chrome DevTools MCP — start the backend, then navigate and interact via `mcp__chrome-devtools__*` tools. No separate driver file needed.

All paths below are relative to the repo root.

## Prerequisites

Go, Node.js, pnpm and a Java runtime (for the API client generator) must be installed (already present in this repo's dev environment). No additional `apt-get` needed.

## Build

```bash
make build
```

This compiles the frontend (Vite), copies the dist into `backend/static/`, and builds the Go binary at `backend/bin/openmaintenance`. On a fresh clone or worktree, first run the steps of [First time after cloning](../../../CONTRIBUTING.md#first-time-after-cloning).

## Run (agent path)

Start the backend as a **Claude-tracked background task** — use the Bash tool
with `run_in_background: true`, **not** a shell `&`. A shell `&` detaches the
process and its logs are lost; `run_in_background` keeps the server alive across
turns and lets you read its logs at any time with `BashOutput`.

```
Bash  command="cd backend && ./bin/openmaintenance"  run_in_background=true
```

Wait until it answers, then seed a realistic dataset:

```bash
timeout 30 bash -c 'until curl -sf http://localhost:3001/api/version >/dev/null; do sleep 1; done'
make seed                                   # demo data: overdue / incomplete / due-soon / OK (empty DB only)
```

The built binary listens on `127.0.0.1` only (`server.host` in
`backend/bin/config.yaml`), so a phone cannot reach `:3001` until you set
`server.host: ""` and `server.allow_open_access: true` in that file (the
instance has no account, #228), then restart. Or serve the phone with
`cd frontend && pnpm dev --host`: Vite forwards `/api` to the backend on loopback.
A `backend/bin/config.yaml` written by an older version has no `server.host`
key, so the binary listens on every interface and refuses to start with no
account: add `host: 127.0.0.1` under `server:`.

Once `pnpm dev --host` runs, print the URL for the phone:

```bash
echo "Phone: http://$(hostname -I | awk '{print $1}'):5173"
```

Check logs any time with `BashOutput` against the background task id.

Then drive via Chrome DevTools MCP:

```
mcp__chrome-devtools__new_page  url=http://localhost:3001
mcp__chrome-devtools__wait_for  text=["Dashboard"]
mcp__chrome-devtools__take_screenshot  filePath=/tmp/om-screenshot.png
```

Navigate between pages:

```
mcp__chrome-devtools__navigate_page  type=url  url=http://localhost:3001/equipments
mcp__chrome-devtools__wait_for  text=["Equipments"]
mcp__chrome-devtools__take_snapshot          ← get UIDs for clicking
mcp__chrome-devtools__click  uid=<uid>
```

Stop when done by killing the background task (use the task id from the
`run_in_background` call), or `kill $(lsof -ti:3001)` as a fallback.

## Run (human path)

```bash
make dev   # starts backend on :3001 and frontend dev server on :5173
```

Open `http://localhost:5173` (`:3001` serves the last `make build`, not your changes). Vite listens on every interface, so a phone on the same network can open `http://<LAN IP>:5173`. Ctrl-C to stop.

## Test

```bash
cd frontend && pnpm test
```

`pnpm test` starts the backend (:3001) and Vite (:5173) itself, or reuses what already listens there. **Warning: it deletes every equipment and group of the backend it uses.** Stop your own server on :3001 first, or run `pnpm test:prod`, which builds the binary and runs it on port 3201 with its own database.

## Gotchas

- **`make dev` vs `make build`**: `make dev` runs the frontend dev server separately and does not embed it in the binary. For verifying a production build, always use `make build` then run `backend/bin/openmaintenance`.
- **Where the data is**: `go run .` and `make dev` keep config.yaml and the database in a throwaway directory of the Go toolchain, not in `backend/`: count on an empty database at each start. A built binary uses `backend/bin/maintenance.db`, which keeps its data from one run to the next.
- **Backup on startup**: The backend creates a timestamped backup in `backend/bin/backups/` at each start and keeps the newest 7 (`backup.keep` in `backend/bin/config.yaml`).
- **Port conflicts**: If port 3001 is busy, find the PID with `lsof -ti:3001` and kill it — don't switch ports.
- **Readiness probe**: there is no `/api/health` endpoint. Use `GET /api/version` (returns 200 + JSON) to confirm the server is up before seeding or navigating.
- **Seeding**: `make seed` POSTs a demo dataset (every status: Overdue, Incomplete, Due soon, OK, and one decommissioned equipment; the command prints the counts) into the **running** backend via the REST API, with dates relative to today. It needs an **empty database**: if the backend already holds an equipment or a group, it creates nothing and exits non-zero with the counts it found. To start again, stop the server, delete `backend/bin/maintenance.db` (built binary; with `go run .` a restart is enough), restart, then seed. Source: `backend/cmd/seed/main.go`.
