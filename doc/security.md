# Running OpenMaintenance safely

A guide for the person who runs the server: what the app protects, what it does not, and how to go from a fresh server to an HTTPS instance with accounts. The decisions behind it are [ADR 0006](./adr/0006-accounts-and-sign-in.md) (accounts) and [ADR 0007](./adr/0007-fail-safe-network-defaults.md) (network defaults). The settings are listed in [configuration.md](./configuration.md), [server.md](./server.md) and [accounts.md](./accounts.md). To report a vulnerability, see [SECURITY.md](../SECURITY.md).

## What is protected

- **Accounts.** Once one account exists, every `/api` route needs a signed-in session, except the public ones: sign-in, set-password, invite and version ([accounts.md](./accounts.md#api)). Passwords are hashed with argon2id, and the session cookie is `HttpOnly` and `SameSite=Strict` ([accounts.md](./accounts.md#sessions)).
- **An optional second factor.** Each account may add a 6-digit code from an authenticator app, asked after the password, with 10 recovery codes for a lost phone ([accounts.md](./accounts.md#second-factor-236)). A leaked or reused password is then not enough on its own.
- **AI agents** get an access token, never the password: a level (read, change or delete), chosen spaces and an end, revocable at once, and working only on `/mcp` ([mcp.md](./mcp.md)). Only its hash is stored.
- **Guessing.** Repeated wrong passwords and wrong codes make that address and that username wait, up to 15 minutes. Nobody is ever locked out ([accounts.md](./accounts.md#guessing-protection)).
- **Passwords are not accepted in the clear from the internet.** Sign-in over plain HTTP from a public address is refused (unless `auth.allow_insecure_sign_in` is set, which you should not do). Behind a reverse proxy with HTTPS, the session cookie also gets `Secure` ([accounts.md](./accounts.md#plain-http)).
- **Fail-safe defaults.** A new install listens on `127.0.0.1` only, and refuses to start on a reachable address while it has no account ([server.md](./server.md#refuse-to-start-228)). It answers only to the host names you list ([server.md](./server.md#host-names-227)).
- **Browser headers.** Every response carries a strict `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Cross-Origin-Opener-Policy`. Fonts ship with the app, so a page load reaches no other site ([server.md](./server.md#security-headers-230)). A request from another site that would change data is refused ([accounts.md](./accounts.md#requests-from-other-sites)).
- **Limits.** Short timeouts and request sizes keep a slow or oversized request from holding the server ([server.md](./server.md#limits-229)).
- **Server commands.** Creating the first admin and resetting a password need a shell on the server ([accounts.md](./accounts.md#server-commands)). Nobody can sign up on a public instance.

## What is not protected

- **The second factor is optional**, and an admin cannot require it. An account without one has its password as the only proof of identity.
- **The second factor's secrets are in clear** in the database and the backups: the server needs them to compute the codes. Whoever reads a backup can make the codes of every account. Treat backups like the server (below).
- **No protection from a fake site or a live relay.** A page that imitates your instance can ask for the password and the code and use them at once. Check the address before you sign in. Passkeys would cover this; they are not in the app.
- **No audit log.** Failed sign-ins are logged, one line each, and so is each change an AI agent made ([mcp.md](./mcp.md#log)). Nothing records who changed what in the app.
- **Data is not encrypted on disk.** The database, the attached files and the backups are plain files. Anyone who can read the server's disk can read them: the passwords are hashes, the rest is not hidden. Use an encrypted disk if that matters to you.
- **The admin cannot see into spaces, but the operator can.** An account sees only the spaces it is a member of, admins included ([spaces.md](./spaces.md)). The database and the backups hold every space, so whoever runs the server can read them all.
- **HTTPS is not built in.** The binary speaks plain HTTP. HTTPS comes from a reverse proxy in front of it, as below.
- **No protection from the machine itself.** Someone with a shell on the server, or with the service's files, can read everything. Keep the server up to date and its accounts few.

## AI agents

The [MCP server](./mcp.md) is on by default and opens nothing until someone creates an access token. `mcp.enabled: false` turns it off.

- **A token is a secret.** Whoever reads it has its access until it ends or is revoked. Give each agent its own, with the narrowest level and spaces, and an end.
- **What an agent reads goes to its provider** (Anthropic, Mistral), under their terms.
- **The check of a program in the chat is asked of the agent**: it is told to show what it will save and to wait for your agreement. The app cannot enforce it, and guarantees none of it:
  - an agent with change access can create and change equipments, groups, tasks and interventions, log work and raise hour readings without showing you anything first;
  - it cannot lower a reading or touch an hour-meter replacement, but a reading it raised by mistake stays until you correct it in the app;
  - what it saves can differ from what it showed: a misread interval, a wrong page, a date it should have asked for;
  - the app's rules refuse what you could not type yourself, not what is wrong: the only extra check is that a task name is not used twice on an equipment, which the agent can override;
  - nothing in the app marks what an agent added. Read the equipment's program after it saved, against the manual.
- **Delete access lets an agent destroy data.** It can delete equipments with their whole history, documents and photos, groups, tasks and interventions. It is told to get your agreement first, and the app cannot enforce it. Deleting an equipment needs its exact name beside its id, which catches a wrong id, not an agent set on deleting: it can read the name. There is no undo: only a backup brings the data back. Give it to a token only for the time you need it.
- **The server's log keeps one line per change** an agent made: account, token name, tool, kind and ids, no contents ([mcp.md](./mcp.md#log)). It tells which rows to check, not what they held before. Undoing is by hand, or by restoring a backup.
- **To let an agent only look**, give its token read access: it then has no tool that changes anything.
- **A hostile document can try to steer an agent**, such as a manual with hidden instructions. That is why delete access is off by default.
- **Restoring a backup brings back the tokens it holds**, revoked ones included. Change the passwords after restoring an old one, or revoke them again.

## Pick a setup

From safest to least safe.

### 1. A private network, with no open port

The safest setup: the app is not on the internet at all. Your devices reach it through a private network such as Tailscale or WireGuard.

- Install the VPN on the server and on each device.
- Open no port on the router or in the server's firewall. Forward nothing.
- Set `server.host` in `config.yaml` to the server's address **on the private network** (for example its Tailscale address), not to `""`. The app then does not listen on the public interface at all. That address must exist when the service starts: in the unit's `[Unit]` section, add `After=network-online.target tailscaled.service` and `Wants=network-online.target tailscaled.service` (use the VPN's own service for WireGuard, e.g. `wg-quick@wg0.service`), and `RestartSec=5` under `[Service]` so it retries while the interface comes up. The other way, `server.host: ""` with the firewall closed, starts without waiting, but a single firewall mistake then puts the app on the internet, so prefer the first.
- Open the app at that address, e.g. `http://100.64.0.7:3001`. Plain HTTP is accepted from `100.64.0.0/10` (the range Tailscale uses) and from the other private ranges, and the VPN already encrypts the traffic ([accounts.md](./accounts.md#plain-http)).
- To use a name instead of an address, list it in `server.hostnames`. If you reach it by a name that is not local (`boat.tailnet.ts.net`, say), the link printed by the server commands starts with `https://`: change it to `http://` and add the port.
- Still create an account. Without one, the server refuses to start on any address but loopback unless `server.allow_open_access: true` says it is on purpose. With an account, the private network is one layer and the password a second.

### 2. A public server, with accounts and Caddy in front

For an instance reached from the internet, by a name, over HTTPS. [Caddy](https://caddyserver.com) gets and renews the certificate by itself. The steps below take a fresh server to a working instance. The example name is `maintenance.example.com`: use your own.

You need:

- a server you can reach with SSH, and a user with `sudo`;
- a domain name you control;
- ports 80 and 443 reachable from the internet. Port 80 is for the certificate and for the redirect to HTTPS.

**1. Point the name at the server.** Create an `A` record (and an `AAAA` record for IPv6) for `maintenance.example.com` with the server's public address. Wait until it resolves.

**2. Open ports 80 and 443 only.** For example, with `ufw`:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80,443/tcp
sudo ufw enable
```

The app's port (3001) stays closed: only Caddy, on the same machine, talks to it.

**3. Install OpenMaintenance** with the steps 1 to 3 of [Deploy as a systemd service on Ubuntu](../README.md#deploy-as-a-systemd-service-on-ubuntu). The binary and `config.yaml` stay in `/opt/openmaintenance`, owned by `root`: the service cannot change them. The data is in `/var/lib/openmaintenance`, owned by the user `openmaintenance`. The next sections assume those locations.

**4. Edit `/opt/openmaintenance/config.yaml`**, as `root` (`sudo vim /opt/openmaintenance/config.yaml`), before any other command. The file is the one step 3 wrote:

```yaml
server:
  host: 127.0.0.1
  port: 3001
  trusted_proxies:
    - 127.0.0.1
    - ::1
  hostnames:
    - maintenance.example.com

database:
  path: /var/lib/openmaintenance/maintenance.db

backup:
  path: /var/lib/openmaintenance/backups
```

- **`host: 127.0.0.1`** keeps the app off the network: only Caddy on this machine reaches it.
- **`trusted_proxies`** lists the proxy: its `X-Forwarded-For` and `X-Forwarded-Proto` are believed, and nobody else's. Caddy runs on the same machine, so loopback is enough, and it is also the default (`127.0.0.0/8` and `::1`). Keep the key anyway, so the file says it. If the proxy is not trusted, every client would look like the proxy: they would share one guess counter, and the session cookie would never be `Secure` ([server.md](./server.md#trusted-proxies-227)).
  - **Never list `0.0.0.0/0` or `::/0`.** Anyone could then claim any address, and the guessing protection would count nothing.
  - If Caddy runs on another machine or in a container, list its address here, and set `host` to the one address the proxy reaches the app at, not to `""`. Then change the Caddy address in `reverse_proxy` too.
- **`hostnames`** lists the name the proxy forwards. Caddy passes the browser's `Host` through. A name that is not listed gets `421` ([server.md](./server.md#host-names-227)), so without this line the site shows only that refusal. The name only: no `https://`, no port. With it set, the link printed in step 5 is whole.
- **`database.path` and `backup.path`** put everything the service writes in `/var/lib/openmaintenance`, apart from the program and its settings. `files/` follows the database, in the same folder ([file-storage.md](./file-storage.md)).
- **Leave `auth.allow_insecure_sign_in` and `server.check_host` alone.** Both lower a protection.

**5. Create the first admin**, before the first start, as the service's user ([Accounts](#create-the-first-admin-and-reset-a-password)):

```bash
sudo -u openmaintenance /opt/openmaintenance/openmaintenance account add alice --admin
```

It prints the set-password link, whole because `server.hostnames` is set: keep it for step 8. It is valid for 24 hours. It creates the database in `/var/lib/openmaintenance`. It does not write `config.yaml`, which exists and which the user can only read.

**6. Start the service** ([Run it as a service](#run-it-as-a-service)). Check that it answers on the machine:

```bash
curl -i http://127.0.0.1:3001/api/session
```

It answers `401` once an account exists. From another machine, `http://maintenance.example.com:3001` must not answer at all.

**7. Install Caddy and write its `Caddyfile`.** Install Caddy 2 from its [packages](https://caddyserver.com/docs/install) (on Ubuntu, the Caddy apt repository), which also runs it as a service. Then put this in `/etc/caddy/Caddyfile`:

```
maintenance.example.com {
	encode zstd gzip

	reverse_proxy 127.0.0.1:3001
}
```

Reload it:

```bash
sudo systemctl reload caddy
```

- **The site address** is the name only. Caddy sees it, gets a certificate for it and redirects `http://` to `https://` by itself. Nothing else is needed for HTTPS.
- **`reverse_proxy 127.0.0.1:3001`** is the app's `server.host` and `server.port`. Write the address, not `localhost`, which may resolve to `::1`, where the app does not listen.
- **`X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host`** are set by Caddy's `reverse_proxy` on its own. It ignores any value a client sends for them, so nothing is added to the `Caddyfile`. The app believes them because step 4 trusts the proxy.
- **`Host`** goes through unchanged, which is why the name must be in `server.hostnames`.
- **HSTS is not in this file yet.** It comes after step 9, once HTTPS is confirmed to work.
- **Do not set the security headers again.** The app sends the others (`Content-Security-Policy`, `X-Frame-Options`…). Repeating them in Caddy would send each twice.
- **Do not add request or timeout limits.** The app has its own, with larger ones on the upload routes ([server.md](./server.md#limits-229)). Caddy adds none unless you ask.
- Replace `maintenance.example.com` in the whole file. Check the file before the reload:

  ```bash
  caddy validate --config /etc/caddy/Caddyfile
  ```

**8. Open the link** printed in step 5. It starts with `https://maintenance.example.com/set-password#…`. Open it and choose a password of 12 characters or more ([accounts.md](./accounts.md#password-rules)). You are signed in.

**9. Check it.**

- `http://maintenance.example.com` redirects to `https://`.
- ```bash
  curl -sI https://maintenance.example.com/
  ```
  shows `content-security-policy` and `x-frame-options` (and `strict-transport-security` after step 10).
- The cookie `om_session` carries `Secure` (the browser's developer tools show it).
- The sign-in page asks again after you sign out.

**10. Turn on HSTS**, once the checks above pass. Add this line in the site block of the `Caddyfile`, under `encode zstd gzip`, then `caddy validate` and `sudo systemctl reload caddy`:

```
	header Strict-Transport-Security "max-age=31536000"
```

It tells browsers to use only HTTPS for this name for a year (`31536000` seconds). The app does not send it ([server.md](./server.md#security-headers-230)). Once a browser has seen it, plain HTTP to the name no longer works there until the year ends, which is why it comes last. Subdomains and the browsers' preload list are not included on purpose. After this step, the `curl -sI` check of step 9 also shows `strict-transport-security`.

Add the other people with invite links from Settings, Instance ([accounts.md](./accounts.md#invite-links)).

### 3. Never: the bare binary on a public port

Do not listen on a public address with the binary alone: `server.host: ""` and a router or firewall that lets the port through.

- Traffic is plain HTTP. Passwords and the session cookie cross the internet readable, and the plain-HTTP rule refuses sign-in from public addresses, so the instance cannot even be used safely.
- Do not lift that rule with `auth.allow_insecure_sign_in: true` to make it work. That is the setting that makes it unsafe.
- With no account, the server refuses to start there. `server.allow_open_access: true` removes that guard and puts the data in the open: use it only on a network you trust.

If you cannot run Caddy, use setup 1.

## Run it as a service

The service runs as its own user, `openmaintenance`. The program and its settings are in `/opt/openmaintenance`, owned by `root`. The data is in `/var/lib/openmaintenance`, owned by `openmaintenance`. Install them with the steps 1 to 3 of [Deploy as a systemd service on Ubuntu](../README.md#deploy-as-a-systemd-service-on-ubuntu).

Why two places: a service that could write to its own binary or to `config.yaml` could replace the program it runs, or loosen its own settings, and a flaw in the app would then last past a restart. Here the service can only write its data.

Put this in `/etc/systemd/system/openmaintenance.service`:

```ini
[Unit]
Description=OpenMaintenance
After=network.target

[Service]
User=openmaintenance
WorkingDirectory=/var/lib/openmaintenance
ExecStart=/opt/openmaintenance/openmaintenance
Restart=on-failure

# Hardening: see doc/security.md
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict
ReadWritePaths=/var/lib/openmaintenance

[Install]
WantedBy=multi-user.target
```

Then `sudo systemctl daemon-reload` and `sudo systemctl enable --now openmaintenance`.

What each line does:

- **`UMask=0077`** makes every file the service creates readable by its user only: new files get `0600` and new folders `0700`, whatever mode the binary asks for (`0644`, `0666` or `0755`). That covers the database, `files/` and the backups, which hold password hashes ([accounts.md](./accounts.md#data)).
- **`NoNewPrivileges=true`** stops the process, and anything it starts, from gaining privileges (setuid programs, for example).
- **`PrivateTmp=true`** gives the service its own `/tmp`, which nobody else can read. The app does not use it for its data: a big upload that does not fit in memory is the only thing that lands there, and it is deleted afterwards.
- **`ProtectHome=true`** hides `/home`, `/root` and `/run/user` from the service. Nothing it needs is there.
- **`ProtectSystem=strict`** makes the whole file system read-only for the service, except `/dev`, `/proc`, `/sys` and the paths of `ReadWritePaths=`. The binary and `config.yaml` are therefore read-only to it, twice: by their owner and by this line.
- **`ReadWritePaths=/var/lib/openmaintenance`** is the one place the service writes: `maintenance.db` and the SQLite journal files beside it, `files/` and `backups/`. The app writes next to the binary only to create a missing `config.yaml`, which step 4 of the setup has already done. The update check only reads from the network. Nothing else is written, so nothing else is listed.

### If you keep the backups elsewhere

`backup.path` can point to another disk. It must then be in `ReadWritePaths=` and exist before the service starts, or the service fails to start: `ReadWritePaths=/var/lib/openmaintenance /srv/openmaintenance-backups` (paths are separated by spaces), owned by `openmaintenance` with mode `0700`. If you move the database, its folder replaces `/var/lib/openmaintenance`: `files/` and the journal files always follow it ([configuration.md](./configuration.md)).

### File permissions

| What | Mode | Owner |
|------|------|-------|
| `/opt/openmaintenance`, the binary | `0755` | `root` |
| `/opt/openmaintenance/config.yaml` | `0640` | `root`, group `openmaintenance` |
| `/var/lib/openmaintenance` (and `backups/`, `files/` and their folders) | `0700` | `openmaintenance` |
| `maintenance.db`, its journal files, the backup archives and the attached files | `0600` | `openmaintenance` |

- **The program side belongs to `root`.** The service reads the binary and `config.yaml` (through its group) and cannot change either. `config.yaml` holds no secret, but it holds the settings that protect the instance. Edit it as `root`, then restart the service.
- **Why the data folder matters most.** A folder at `0700` stops everyone else from reaching what is inside it, whatever the mode of the files. Keep it that way: it protects a file created by a command you ran with another umask.
- **`UMask=0077` applies to the service only.** The server commands you run with `sudo -u openmaintenance` use the umask of `sudo`, usually `0022`, so the first `maintenance.db` they write can be `0644`. The folder at `0700` still keeps it private. Make it tight once, after your first command:

  ```bash
  sudo chmod -R go-rwx /var/lib/openmaintenance
  ```

- **An install made before this layout** (everything in `/opt/openmaintenance`, owned by the service): stop the service, move `maintenance.db`, `files/` and `backups/` to `/var/lib/openmaintenance`, own them by `openmaintenance`, set `database.path` and `backup.path`, give the user no shell (`sudo usermod -s /usr/sbin/nologin openmaintenance`), make the binary and `config.yaml` owned by `root` as in the table, and restart.
- **Check it:**

  ```bash
  sudo find /var/lib/openmaintenance -perm /077
  stat -c '%a %U:%G %n' /opt/openmaintenance /opt/openmaintenance/openmaintenance /opt/openmaintenance/config.yaml
  sudo systemd-analyze security openmaintenance
  ```

  The `find` must print nothing: no file or folder of the data gives anything to the group or to others. The `stat` lines must read `755 root:root`, `755 root:root` and `640 root:openmaintenance`. (Do not use `ls -la /opt/openmaintenance`: its `..` line is `/opt`, which is `0755` on a correct install.) The last command prints the service's exposure score.
- **Reading the data yourself** (a copy for the off-server backup, below) needs `sudo` or the service's user. This is on purpose.

## Create the first admin and reset a password

Both are commands of the binary, run on the server ([accounts.md](./accounts.md#server-commands)):

```bash
sudo -u openmaintenance /opt/openmaintenance/openmaintenance account add alice --admin
sudo -u openmaintenance /opt/openmaintenance/openmaintenance account reset-password alice
```

- **Run them as the service's user** and with the binary the service runs. The database and its files then stay that user's. Run as `root`, they would create files the service cannot write.
- **They read the `config.yaml` next to the binary**, so they find the same database as the service, wherever you run them from. The port and the first `server.hostnames` name build the link.
- **`account add`** creates the account with no password and prints a link to choose one. `--admin` makes it an admin. The first account is always an admin, and creating it turns sign-in on for good.
- **`account reset-password`** is for a forgotten or stolen password. At once, the old password stops working and every session of the account ends. It prints a new link.
- **The link** is valid for 24 hours and works once. With `server.hostnames` set, it is printed whole (`https://maintenance.example.com/set-password#…`). Without, it is printed as `<your address>/set-password#…`: put your address in place of `<your address>`.
  - Send it to the person by a channel only they read. Whoever opens it first chooses the password.
  - It works while the service runs. No restart is needed.
- **If you lost every admin password**, run `account reset-password` for an admin: it is the only way back in, and needs only the shell.
- An admin can also reset another account's password, and invite people, in Settings, Instance. For one's own password, there is Change password.

### A lost phone

When someone loses the phone with their authenticator app and has no recovery code left:

```bash
sudo -u openmaintenance /opt/openmaintenance/openmaintenance account remove-second-factor alice
```

- It removes the second factor and the recovery codes of the account and ends all its sessions. The password stays, and the person can sign in with it alone, then turn the second factor on again with the new phone.
- **Check who is asking** before you run it, by a channel you trust: this is exactly what someone who has only the password would ask for.
- An admin cannot do this in Settings: only a shell on the server can.

## The server clock

The codes of the second factor depend on the time. If the server's clock drifts by more than about 30 seconds, every code is refused. Keep the clock synchronised: Ubuntu does it with `systemd-timesyncd`, on by default (`timedatectl` shows "System clock synchronized: yes").

## Keep a copy of the backups off the server

The backups are on the same machine as the data. A failed disk, a deleted server or an intruder takes both.

- **Where they are.** One `.tar.gz` per start of the service, plus one when a server command has to migrate the database, in `backup.path` (`/var/lib/openmaintenance/backups` here), with the database and the attached files. `backup.enabled: false` turns them off ([configuration.md](./configuration.md#backups)).
- **How fresh they are.** A backup is taken when the service starts, and holds the state left by the previous run. Work done since the last start is not in any backup yet. To capture today's data, restart the service (`sudo systemctl restart openmaintenance`), then copy.
- **Copy the folder to another machine** you control, on a schedule, with a tool that only reads it (rsync over SSH, restic, borg). Reading it needs `root` or the service's user. Do not give a backup account `sudo rsync` with free arguments: that amounts to root. Do not delete the archives on the copy: `backup.keep` only trims the server's.
- **Treat the copy like the server.** It holds every record and file, and the password hashes ([accounts.md](./accounts.md#data)). Keep it on an encrypted disk, or encrypt it before it leaves.
- **Restoring a backup restores the accounts and sessions it holds.** After restoring an old one, run `account reset-password` for anyone whose password changed since ([Restoring a backup](./configuration.md#restoring-a-backup)).
- **Try a restore once**, on another machine, before you need it.
