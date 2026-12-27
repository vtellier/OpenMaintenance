# Deployment Configuration

Operator-facing configuration for the deployed binary. Not a user feature.

## Mechanism

At startup, the backend looks for `config.yaml` in the same directory as the binary. If the file does not exist, it is automatically created with all default values.

## config.yaml

```yaml
# OpenMaintenance configuration
# This file is auto-created with defaults if missing.

server:
  host: 127.0.0.1     # Address to listen on; "" for every interface
  port: 3001          # TCP port the HTTP server listens on
  trusted_proxies:    # Proxies whose X-Forwarded-For / -Proto are believed
    - 127.0.0.0/8
    - ::1
  hostnames: []       # Names the instance answers to, e.g. maintenance.example.com
  check_host: true    # Refuse requests for names not listed above
  allow_open_access: false  # Start with no account on a reachable address

database:
  path: ./maintenance.db  # Path to the SQLite file (relative to the binary or absolute)

backup:
  enabled: true         # Set to false to disable automatic backups
  path: ./backups       # Directory for backup files (relative to the binary or absolute)
  keep: 7               # Number of backups to retain (0 = unlimited)

auth:
  allow_insecure_sign_in: false  # Allow passwords and access tokens over plain HTTP from public addresses

mcp:
  enabled: true       # Let AI agents connect at /mcp with an access token
```

## Fields

| Key | Default | Description |
|-----|---------|-------------|
| `server.host` | `127.0.0.1` in a new file; every interface when the key is missing | Address to listen on: an IP address, or `""` / `0.0.0.0` / `::` for every interface. See [server.md](./server.md#where-it-listens-227) |
| `server.port` | `3001` | TCP port the HTTP server listens on |
| `server.trusted_proxies` | loopback (`127.0.0.0/8`, `::1`) | IP addresses or CIDRs whose `X-Forwarded-For` and `X-Forwarded-Proto` are believed. `[]` trusts nothing. See [server.md](./server.md#trusted-proxies-227) |
| `server.hostnames` | `[]` | Names the instance answers to. IP addresses and `localhost` are always served. See [server.md](./server.md#host-names-227) |
| `server.check_host` | `true` | `false` serves requests for any host name |
| `server.allow_open_access` | `false` | Start with no account while listening on a reachable address, and log a warning. See [server.md](./server.md#refuse-to-start-228) |
| `database.path` | `./maintenance.db` | Path to the SQLite database file. Relative paths are resolved from the binary's directory |
| `backup.enabled` | `true` | Take a backup on every startup (see [Backups](#backups)) |
| `backup.path` | `./backups` | Directory where backups are written. Relative paths are resolved from the binary's directory |
| `backup.keep` | `7` | Number of backups to retain; older ones are deleted. `0` keeps them all |
| `auth.allow_insecure_sign_in` | `false` | Accept a password (signing in, a set-password link, Change password, creating an access token) and, on every request to `/mcp`, an access token sent over plain HTTP from a public address. Leave it `false` unless something else encrypts the traffic. See [accounts.md — Plain HTTP](./accounts.md#plain-http) and [mcp.md](./mcp.md) |
| `mcp.enabled` | `true` | The MCP server for AI agents at `/mcp`. It opens nothing until someone creates an access token. `false` answers `404` there, and Settings says the operator turned it off. See [mcp.md](./mcp.md) |

## Behaviour

- If `config.yaml` is missing: created automatically with defaults, then startup continues normally.
- If a field is missing from an existing file: the default value is used for that field.
- Invalid values (e.g. non-integer port): startup fails with a clear error message.
- No account and a `server.host` that is not loopback: the server refuses to start (exit status 1, before any backup or migration) unless `server.allow_open_access` is `true`. A `config.yaml` written by an older version has no `server.host`, which means every interface. Three ways out: create an account, set `server.host: 127.0.0.1`, or set `server.allow_open_access: true`. See [server.md](./server.md#refuse-to-start-228).

## Accounts

Accounts are not set in this file. They live in the database, and are created and reset with commands run on the server ([accounts.md — Server commands](./accounts.md#server-commands)). The database and its backups therefore hold password hashes; keep both readable by the service's user only.

Behind a reverse proxy, list the proxy in `server.trusted_proxies` (loopback is trusted by default). Otherwise every client looks like the proxy: they share one guess counter, the plain-HTTP rule always passes and the session cookie is never `Secure` ([accounts.md](./accounts.md)).

## Moving your data

The database file and the `files/` directory next to it (attached documents and photos, see [file-storage.md](./file-storage.md)) form one unit. When you change `database.path`, move both together: the new location must hold `<db-dir>/maintenance.db` **and** `<db-dir>/files/`.

If the database references attached files and none of them are found in the `files/` directory next to it, the app refuses to start, before it writes anything (no backup, no migration), with an error like:

```
the database /data/maintenance.db references 42 attached files, but none of them are in /data/files: move the files/ folder that belongs with this database to /data/files, then start again
```

Move the `files/` directory next to the database (or point `database.path` back at the old location) and start again. If only some files are missing, the app starts and logs a warning listing the first few. In the app, those documents and photos show as missing on the server (Documents tab, intervention and task photos): they cannot be downloaded or viewed until they are put back, and their entries can be deleted.

## Backups

When `backup.enabled` is true, the backend takes one backup on every startup, before it opens the database and before any migration runs. Each backup therefore holds the state left by the previous run, and an upgrade can always be rolled back to the pre-migration data.

- **Format**: one gzip-compressed tar archive per startup, written to `backup.path` and named `<db-stem>.<YYYYMMDD-HHMMSS>.tar.gz` in the server's local time (e.g. `maintenance.20260101-120000.tar.gz`).
- **Contents**: the database file, under its own file name (e.g. `maintenance.db`), and the `files/` tree of attached files (see [file-storage.md](./file-storage.md)). Paths in the archive are relative to the database directory, so extracting it there puts everything back in place. Only regular files and directories are archived (anything else under `files/` is skipped with a log line); `files/` itself may be a symlink (e.g. to another volume), its target is archived.
- **No attachments yet**: a missing `files/` directory is fine; the archive then holds only the database.
- **First run**: when the database file does not exist yet, nothing is backed up.
- **Consistency**: the database is copied with SQLite's `VACUUM INTO`, which produces a clean, self-contained copy even if the previous run was killed in the middle of a write. Because the backup runs before the server starts, nothing can change the database or the files while the archive is written. The archive is built under a temporary name and renamed once complete, so an interrupted backup never leaves a truncated `.tar.gz` behind.
- **Disk space**: while it runs, a backup temporarily needs room for a copy of the database next to the archive being written, both in `backup.path`. Archives include every attached file, so size `backup.keep` accordingly.
- **Rotation**: after a successful backup, only the `backup.keep` most recent backups are kept (ordered by the timestamp in their name); older ones are deleted. `0` keeps everything. Only files named exactly `<db-stem>.<YYYYMMDD-HHMMSS>.tar.gz` or `.bak` are ever deleted. An old backup that cannot be deleted is logged and does not block startup.
- **Incomplete backups never cost a complete one**: when the database references attached files that are not on disk, the new archive lacks them. Rotation is then skipped for that run: the app logs how many files are missing and that rotation was skipped, and deletes no older backup, since an older one may be the last that still holds those files. The incomplete archive is still written and counts toward `backup.keep` on later runs. Until the missing files are put back in `files/`, or their entries are deleted in the app, every start adds one archive and none is deleted, so `backup.path` grows; rotation resumes on the first start whose backup is complete. A complete backup, or a database that references no attached file, rotates as described above. (When **none** of the referenced files are found, the app refuses to start before any backup, see [Moving your data](#moving-your-data).)
- **Failure**: if the backup cannot be written, startup aborts with an error instead of continuing (and migrating) without a backup.

### Legacy `.bak` backups

Older releases stored each backup as a plain copy of the database, `<db-stem>.<YYYYMMDD-HHMMSS>.bak`, without the attached files. They are **not** deleted on upgrade:

- They count toward `backup.keep` together with the new archives. Being the oldest, they are the first to go as new archives are created, exactly as they would have been rotated out before the format changed. With `keep: 0` they are never deleted.
- The Settings page lists them alongside the archives.

### Restoring a backup

There is no restore button; restoring is a manual operator task:

1. Stop OpenMaintenance.
2. Move the current database file, its `-journal` file if there is one (e.g. `maintenance.db-journal`), and the `files/` directory aside.
3. Extract the archive into the database directory, e.g. `tar -xzf backups/maintenance.20260101-120000.tar.gz -C /path/to/db-dir`. Extract as the user the service runs as, or it cannot read the files. With the install of [security.md](./security.md): `sudo -u openmaintenance tar -xzf /var/lib/openmaintenance/backups/maintenance.20260101-120000.tar.gz -C /var/lib/openmaintenance`.
4. Start OpenMaintenance. Migrations bring an older database up to date.

A legacy `.bak` file holds only the database. Stop OpenMaintenance, move the current database file and its `-journal` file aside, but leave `files/` in place, since the restored database still refers to the files in it. Then copy the `.bak` to the database path (e.g. `maintenance.db`) as that same user, and start OpenMaintenance.
