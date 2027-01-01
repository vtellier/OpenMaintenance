# OpenMaintenance

OpenMaintenance is a **minimalist**, self-hostable, free, and open-source web app to **track maintenance tasks** for any equipment — boats, cars, homes, appliances, and more.

Define your own maintenance program, log interventions, and see at a glance what is due, soon-due, or overdue.

![Home: the overdue tasks first, then what may be overdue and what is coming up](./doc/images/home.png)

| An equipment and its maintenance program | On a phone |
|---|---|
| ![The page of an equipment, with its photo, tasks and past work](./doc/images/equipment.png) | <img src="./doc/images/home-phone.png" alt="Home on a phone, with the bottom tabs" width="240"> |

## Features

- **Home** — the overdue tasks first, the ones that still lack a value (a reading, an expiry or commissioning date), a timeline of what is coming up, and a short tour on the first visit
- **Set aside** — a task that waits for a part, a professional or the right moment moves to "Can't do yet" until you bring it back
- **Log work** — log several jobs at once, with photos, and undo if you got it wrong
- **Search** — find tasks, equipment, past work and documents
- **Photos** — of an equipment, a task or a job, any of them as the equipment's main photo; HEIC and AVIF are converted to JPEG
- **Multiple equipments** — manage any number of devices in one place, each with a custom emoji icon
- **Equipment groups** — gather equipments into collapsible groups (e.g. "Winches") to keep a long list readable; a collapsed group still shows its worst status, and History can filter by group; the inline "+ New group" form closes when a group is picked
- **Decommissioned equipment** — mark gear that left service (sold, removed, replaced) with its date: its tasks are never due and it leaves Home, while its history stays and past work can still be logged
- **Custom maintenance program** — define tasks by time interval, hour-meter interval, or both
- **Expiry tasks** — track parts that carry a printed expiry date (e.g. a life jacket's CO2 cartridge), due on the date of the part fitted
- **Export tasks** — copy chosen tasks, with their last intervention, as a Markdown table to paste into a message or a work order (downloaded as a `.md` file when the clipboard is unavailable)
- **Equipment report** — print the work to do on an equipment, in the order you choose and with chosen past interventions, in English, French, Spanish or German, to hand to a professional
- **Intervention history** — log what you did, when, where, and who performed it, per equipment; "Log work" on a due task opens the form already filled in
- **Equipment documents** — attach manuals, invoices, or warranty papers to each equipment, up to 50 MB each; a file gone from the server is flagged as missing and can be removed; a size that rounds to a unit boundary displays in the next unit (1.0 MB, never "1024 KB")
- **Hour-meter tracking** — optional, for engine hours or similar metrics; Home's Hour meters block shows each meter's reading and the hours left before its next work, and reminds when a reading is older than 7 days or missing, with one form (Read it / Read them) for all the meters due; the reading is never lowered silently, and "Correct reading" fixes a wrong one; "Hour-meter replaced" records a new or reset counter, and tasks then count in total hours; the intervention form warns when a reading is lower than the equipment's (and still saves); turning tracking off asks first when tasks have hour intervals, and keeps their hours intervals hidden for when it comes back
- **Accounts** — the first admin is created on the server (`openmaintenance account add`), then every `/api` route but the public ones needs a session; admins invite people with one-time links. Sign-in over plain HTTP from a public address is refused (unless `auth.allow_insecure_sign_in`). A new install listens on `127.0.0.1`, and an install with no account refuses to start on a reachable address unless `server.allow_open_access` (an old config without `server.host` listens on every interface). Each account may turn on a second factor: a 6-digit code from an authenticator app, with ten recovery codes for a lost phone (`openmaintenance account remove-second-factor` is the way back in). See [doc/security.md](./doc/security.md)
- **English, French and Spanish** — the app follows the browser's language (English when it is none of the three) and its region, sign-in and invite pages included; Settings → Language and region chooses each apart, the region setting how dates and numbers are written. A choice applies at once and is kept in the browser and, when signed in, in the account, which follows you between devices. See [doc/localisation.md](./doc/localisation.md)
- **Shared spaces** — data lives in spaces (e.g. "Our boat", "Brother's house"); an account sees only the spaces it is a member of, and owners invite people into theirs from the space page, and a switcher in the navbar (from two spaces on) moves between them; each space's pages live under `/s/<slug>/`. Lists and creates in the API name their space (`/api/spaces/{slug}/…`). An open instance has one space. The upgrade to schema 13 puts existing data in "My space". See [doc/spaces.md](./doc/spaces.md)
- **AI agents** — an agent such as Claude or Mistral connects at `/mcp` with an access token: a level, chosen spaces and an end. Tokens are made and revoked in Settings → AI agents; an agent can read equipments, tasks and history, search, save the maintenance program of a manual, log work, update hour readings, change equipments, groups, tasks and interventions and, with delete access, delete them. `mcp.enabled: false` turns it off. See [doc/mcp.md](./doc/mcp.md)
- **Multi-device friendly** — works on desktop, tablet, and mobile; phones and portrait tablets get the bottom tab bar, wider screens the top navbar
- **Update notifications** — the Settings page notifies admins (and everyone on an open instance) when a new release is available on GitHub, and has a button to check again on demand
- **Automatic backups** — on every start, the database and all attached files are archived into a timestamped `.tar.gz`, with configurable retention (a backup missing attached files never pushes a complete one out); the Settings page shows where backups are stored and lists them
- **Safe data moves** — the app refuses to start when the database was moved without its `files/` folder of attachments, and says what to move where

## Self-Hosting

OpenMaintenance ships as a **single binary** — no runtime, no database server, no reverse proxy required on a home or boat network. To put an instance on the public internet, read [doc/security.md](./doc/security.md) first. To report a vulnerability, see [SECURITY.md](./SECURITY.md).

### Quick start

1. Download the binary for your platform from the [releases page](https://github.com/vtellier/OpenMaintenance/releases).
2. Make it executable and run it (on Windows, run the `.exe`):
   ```bash
   chmod +x openmaintenance-vX.Y.Z
   ./openmaintenance-vX.Y.Z
   ```
   Replace `vX.Y.Z` with the version you downloaded (e.g. `v1.2.3`).
   Downloads: Linux x86-64 (`openmaintenance-vX.Y.Z`), Windows x86-64 (`.exe`), Linux ARM64 (`-linux-arm64`, Raspberry Pi needs a 64-bit OS) and macOS Apple Silicon (`-darwin-arm64`, unsigned: run `xattr -d com.apple.quarantine <file>` once after downloading).
3. Open your browser at `http://localhost:3001`.

On first run, the binary creates two files next to itself, if they are missing:
- `maintenance.db` — your SQLite database
- `config.yaml` — configuration file with default values

The service install below writes `config.yaml` first and keeps the data in its own folder.

### No account yet

An install with no account starts only on loopback (`server.host: 127.0.0.1`, the default of a new `config.yaml`) or with `server.allow_open_access: true`. An existing `config.yaml` without `server.host` listens on every interface, and the server then refuses to start until you choose one of three ways out: create an account (`openmaintenance account add <username> --admin`), listen on this machine only, or stay open on purpose with `server.allow_open_access`. See [doc/server.md](./doc/server.md#refuse-to-start-228).

### Configuration

Edit `config.yaml` to change the port or database path, then restart the binary:

```yaml
server:
  port: 3001              # TCP port the HTTP server listens on

database:
  path: ./maintenance.db  # Path to the SQLite file (relative to binary or absolute)
```

### Limits

Requests are capped at 1 MB, except uploads: 50 MB for a document, 10 MB for a photo. Repeated wrong set-password links make that address wait before it can try again. Every response carries a strict Content-Security-Policy and other security headers, and the fonts ship with the app: a page load reaches no other site. See [doc/server.md](./doc/server.md).

### Deploy as a systemd service on Ubuntu

**1. Install build dependencies**

The build needs git, make, a C compiler (`gcc`), Go, Node.js 22.12 or later with npm, pnpm, and a Java runtime (it runs the API client generator). On Ubuntu:

```bash
sudo apt install git gcc golang-go default-jre-headless make
```

Then install Node.js 22.12 or later from [nodejs.org](https://nodejs.org/) or [NodeSource](https://github.com/nodesource/distributions) (Ubuntu's own `nodejs` package may be older), and pnpm:

```bash
sudo npm install -g pnpm
```

The build needs the Go version on the `go` line of `backend/go.mod`. Ubuntu 24.04 or later downloads it on first use (Go 1.21 and later fetch the toolchain `backend/go.mod` asks for, unless `GOTOOLCHAIN=local` is set). On an older Ubuntu, install Go from [go.dev/dl](https://go.dev/dl/) instead of `golang-go`.

**2. Build**

```bash
git clone https://github.com/vtellier/OpenMaintenance.git
cd OpenMaintenance
make generate-openapi
(cd frontend && pnpm install --frozen-lockfile && pnpm run generate:api)
make build
```

Git does not hold the generated code or the dependencies: the two lines before `make build` create them.

**3. Install**

The program and its settings belong to `root`, so the service cannot change them. The data is in its own folder, private to the service's user: the database holds password hashes.

```bash
sudo install -D -m 0755 backend/bin/openmaintenance /opt/openmaintenance/openmaintenance
sudo useradd --system --no-create-home --home /var/lib/openmaintenance --shell /usr/sbin/nologin openmaintenance
sudo install -d -m 0700 -o openmaintenance -g openmaintenance /var/lib/openmaintenance
sudo install -m 0640 -g openmaintenance /dev/null /opt/openmaintenance/config.yaml
sudo tee /opt/openmaintenance/config.yaml <<'EOF'
server:
  host: 127.0.0.1
database:
  path: /var/lib/openmaintenance/maintenance.db
backup:
  path: /var/lib/openmaintenance/backups
EOF
```

You write `config.yaml` yourself here, so the service never has to create it. Change it later as `root`.

**4. Create the systemd unit**

Put the unit of [Run it as a service](./doc/security.md#run-it-as-a-service) in `/etc/systemd/system/openmaintenance.service`. It lets the service write only in `/var/lib/openmaintenance`, hides `/home`, and creates files readable by the service's user only. That page explains each line, and how to put the instance behind HTTPS.

**5. Create the first admin, then start**

```bash
sudo -u openmaintenance /opt/openmaintenance/openmaintenance account add alice --admin
sudo systemctl daemon-reload
sudo systemctl enable --now openmaintenance
```

The app is now running at `http://localhost:3001`, and the link printed by the first command sets the password. The database is in `/var/lib/openmaintenance`. Before opening it to other machines, read [doc/security.md](./doc/security.md).

### Run on Windows

1. Download `openmaintenance-vX.Y.Z.exe` from the [releases page](https://github.com/vtellier/OpenMaintenance/releases) (replace `vX.Y.Z` with the actual version, e.g. `v1.2.3`).
2. Open a terminal (PowerShell or Command Prompt) in the directory where you saved the file and run:
   ```
   .\openmaintenance-vX.Y.Z.exe
   ```
3. Open your browser at `http://localhost:3001`.

The database and config file are created next to the executable on first run.

### Add a desktop icon on Ubuntu

Create a `.desktop` launcher so OpenMaintenance appears in your app grid:

```bash
cat > ~/.local/share/applications/openmaintenance.desktop << 'EOF'
[Desktop Entry]
Type=Application
Name=OpenMaintenance
Comment=Track maintenance tasks
Exec=xdg-open http://localhost:3001
Icon=preferences-system
Terminal=false
Categories=Utility;
EOF
```

The icon will appear in the GNOME Activities overview after the next login (or run `update-desktop-database ~/.local/share/applications` to apply immediately).

To use a custom icon, replace `preferences-system` with the absolute path to a `.png` or `.svg` file.

### Supported platforms

- Linux (x86-64, ARM64 — Raspberry Pi with a 64-bit OS)
- macOS (Apple Silicon)
- Windows

## Development

The backend is Go and SQLite; the web UI is plain React, built by Vite and embedded in the binary ([ADR 0005](./doc/adr/0005-react-web-ui.md)). `cd frontend && pnpm lint` checks the React hooks rules, as CI does.

Run the backend test suite, formatting check and vet — the same gates CI enforces:

```bash
make test-backend
make fmt-check-backend
make vet-backend
```

Run the Playwright non-regression suite (it starts the backend and the dev server itself, or reuses them if they are already running). Warning: it deletes every equipment and group of the backend it uses, so a running `make dev` loses its data:

```bash
cd frontend && pnpm test
```

A test fails when the page throws an uncaught error or logs a console error it did not declare. The suite needs no internet access: it blocks any request that leaves the app (the fonts ship with it). It runs on a desktop browser and, for the navigation and phone-layout specs, on a phone viewport. `frontend/tests/non-regression/README.md` maps every flow of `doc/gui/` to the specs that check it.

Run the same suite against the production build: it runs `make build`, then starts the binary from a temporary directory with its own config and database on port 3201, so your data is untouched and it can run next to `make dev`:

```bash
cd frontend && pnpm test:prod
```

The sign-in specs need an instance with accounts, so `pnpm test:sign-in` runs them against their own binary, port and database.

Populate a running instance with a demo dataset (overdue / incomplete / due-soon / OK statuses, a task set aside and a photo). It only runs on an empty database, and creates nothing on one that already holds data:

```bash
make seed
```

Run the frontend unit tests (no server needed):

```bash
cd frontend && pnpm test:unit
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the full development setup.

## License

MIT — see [LICENSE](./LICENSE).
