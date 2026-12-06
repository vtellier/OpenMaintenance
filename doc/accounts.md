# Accounts and sign-in

How access to an instance works. The decision is [ADR 0006](./adr/0006-accounts-and-sign-in.md). The screens are in [gui/sign-in.md](./gui/sign-in.md) and [gui/settings.md](./gui/settings.md#account).

## Open instance or sign-in

- **An instance with no account is open.** Anyone who reaches it uses it without signing in, as before v2.0.0. It may listen only on loopback unless `config.yaml` opts in (#228).
- **Creating the first account turns sign-in on**:
  - **at once**: it takes effect even while the server runs;
  - **for good**: no setting turns it off, and the last admin can never be removed (#226).
- An account exists from the moment it is created, before its password is chosen. From then on, the instance asks everyone to sign in.

Once sign-in is on:

- Every `/api` route answers `401` (`{"error": "sign in required"}`) without a valid session, except the routes marked public under [API](#api).
- The web UI's files (HTML, scripts, styles, icons) stay public: they hold no data. The UI sends anyone who is not signed in to the sign-in page.
- Once signed in, the app works exactly as on an open instance. In v2.0.0 every account sees and changes all the data. Shared spaces (#225) will keep owners' data apart.

## Accounts

| Field | Description |
|---|---|
| Username | 3 to 32 characters: letters `a`–`z`, digits, `.`, `_` and `-`. Unique whatever the case: `Alice` and `alice` are the same account. Stored and shown in lower case; signing in accepts any case. |
| Password | Chosen by the person, through a [set-password link](#set-password-links). Only its hash is stored. Empty until the first link is used. |
| Admin | Yes or no. The first account is an admin. What an admin can do beyond other accounts is #226. |
| Created at | When the account was created. |

An account has no email address, display name or picture.

### Password rules

A password is checked whenever it is chosen (set-password link, Change password):

- At least **12 characters**, at most 256. No rule about digits, capitals or symbols.
- Spaces count and are kept as typed: nothing is trimmed.
- Refused if it is the account's username (whatever the case), or one of the common passwords the app ships with: the passwords of 12 characters or more in a public list of the most common ones.

A refused password gets the reason of the rule it breaks.

### Password storage

- **Hashed with argon2id**: 19 MiB of memory, 2 iterations, parallelism 1 (one of OWASP's recommended settings), with a random salt.
- **Stored as a PHC string**, e.g. `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`, so the settings can be raised later. A password hashed with older settings is hashed again at its next successful sign-in.
- **At most 2 hashes are computed at once.** Further sign-ins wait their turn, so a burst cannot exhaust the memory of a small server.

## Set-password links

A set-password link is the only way to choose a password without knowing the current one.

- **Created** by the server commands: `account add` for a new account, `account reset-password` for an existing one. Invite links (#226) work the same way, except that they create the account.
- **Shape**: `<address>/set-password#<token>`, where the token is 32 random bytes in base64url.
  - The token sits after `#`, so the browser never sends it in a request line. It never reaches the server's request log, a proxy's log or a `Referer` header.
  - The page sends the token in a request body.
- **Valid for 24 hours, and once.**
  - Creating a new link for an account cancels its previous one.
  - Only a hash of the token is stored.
- **Using it**:
  - The page shows the account's username and asks for the password twice.
  - On success, it ends every session of the account and signs this browser in.
- **An expired, used or cancelled link** shows "This link has expired or was already used. Ask the person who runs this OpenMaintenance for a new one."

## Sessions

- **Signing in creates a session**: a random token of 32 bytes in the cookie `om_session`.
  - Cookie attributes: `HttpOnly`, `SameSite=Strict` and `Path=/`.
  - `Secure` is added when the request came over HTTPS, directly or through a trusted proxy (#227).
  - Only a SHA-256 hash of the token is stored.
- **A session lasts 90 days from its last use.**
  - Using it pushes the end back, at most once a day, so a busy session does not write to the database on every request.
  - The cookie's `Max-Age` follows the session's end.
- **Sessions are kept in the database.**
  - They survive restarts and upgrades.
  - A server command, which writes the same database, takes effect on the next request.
- **A session ends** when:
  - the person signs out (that session only);
  - the account's password changes through Change password (every other session of the account; the one in use stays);
  - a set-password link is used, or `account reset-password` runs (every session of the account);
  - 90 days pass without use.
- **Expired sessions are deleted at startup.**

## Signing in

- **Username, in any case, and password.**
- **Every failure gets the same answer**:
  - A wrong username and a wrong password both give "Wrong username or password", in the same time. An unknown username is checked against a dummy hash.
  - So does an account whose password was never chosen, or was cleared by `account reset-password`.

### Guessing protection

Failed sign-ins are counted in memory, per client IP and per username, whether the username exists or not.

- **The first 4 failures cost nothing.** From the 5th, the next attempt waits 1 minute. Each further failure doubles the wait (2, 4, 8 minutes), up to 15 minutes.
- **While waiting**, an attempt is refused with `429` and `Retry-After`, before the password is checked, so it computes no hash.
- **A successful sign-in clears nothing.** It only gives back the count of its own attempt (every attempt is counted when it starts, so that parallel attempts cannot all slip through). Earlier failures of that IP and that username keep counting, so someone who guesses and sometimes signs in with an account they own still waits on their next failure.
- **A counter is forgotten**:
  - after 24 hours without a failure;
  - by a restart, which clears them all;
  - when the table is full (see below).
- **At most 10,000 counters are kept** (an IP or a username each take one). When it is full, the counter whose last failure is the oldest goes first. This bounds the memory that someone failing with endless usernames or addresses can take; the price is that a flood can push out a counter of someone else.
- **There is never a lockout.**
  - Devices already signed in are not affected.
  - The account can sign in again once the wait is over.
  - The price: someone who keeps guessing can keep one username waiting on new devices.
  - **A deliberate trade-off**: anyone who knows a username can make that user wait 1 to 15 minutes before signing in, by failing on it. The account is never locked.
- **Each failure is logged on one line** that tools such as fail2ban can match: `sign-in failed: username="alice" ip=203.0.113.7`.
- **The current password that Change password asks for is counted the same way.** A right current password gives back the count of its own attempt, as a successful sign-in does, and clears nothing else.
- **Password checks are bounded.** At most 2 hashes run at once, and at most 8 more wait for a slot. Past that, the request is refused with `429` and `Retry-After: 5`, before anything is counted, so a burst cannot pile up memory or time.

The client IP is the connection's address, or the one a trusted proxy reports (#227).

Until #227 lands, nothing is trusted: **behind a reverse proxy, every client is the proxy's address** (often `127.0.0.1`). So all clients share one IP counter, and a few failures from one person make the others wait; the per-username counter still applies. The plain-HTTP rule below always passes (the proxy is a private address), and the session cookie is never `Secure` (the proxy terminates TLS). Serve the app directly over TLS, or behind a proxy that only your own network can reach, until then.

## Plain HTTP

A request that carries a password (signing in, a set-password link, Change password) over plain HTTP is accepted only from a private address:

- loopback: `127.0.0.0/8`, `::1`;
- private IPv4: `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`;
- link-local: `169.254.0.0/16`, `fe80::/10`;
- IPv6 unique local: `fc00::/7`;
- `100.64.0.0/10`, the shared address space that Tailscale uses; its traffic is already encrypted.

From any other address, it is refused with `403`: "Use HTTPS to sign in: your password would cross the network unencrypted." Setting `auth.allow_insecure_sign_in: true` in `config.yaml` lifts this ([configuration.md](./configuration.md)).

A request counts as HTTPS when it arrived over TLS, or when a trusted proxy says so with `X-Forwarded-Proto: https` (#227).

## Requests from other sites

On every instance, open or not, a `POST`, `PUT` or `DELETE` that a browser sends from another site is refused with `403`. The check is Go's `net/http.CrossOriginProtection`: it uses `Sec-Fetch-Site`, or else compares `Origin` with `Host`.

- **What it covers**: uploads (`multipart/form-data`) and body-less `POST`s, which skip the CORS preflight.
- **What it lets through**: requests with neither header, such as curl, scripts and the seed command.
- **The answer** is `403` with the text "Request refused: it comes from another site."

## Server commands

```
openmaintenance account add <username> [--admin]
openmaintenance account reset-password <username>
```

- **`account add`** creates the account, without a password, and prints its set-password link. `--admin` makes it an admin.
- **`account reset-password`** prints a new set-password link for the account. At once, it also:
  - clears the account's password;
  - ends all its sessions.

  The old password stops working even if the account was compromised.
- **The printed link**:
  - uses the instance's address when `server.hostnames` (#227) names one;
  - otherwise it is the path, with a `localhost` example to adapt:

  ```
  Account "alice" created (admin).
  To choose a password, open within 24 hours:
    <your address>/set-password#k3Jx…Q
    (e.g. http://localhost:3001/set-password#k3Jx…Q)
  ```

- **Run them on the server**, with the binary the service runs and as the service's user, so the database stays theirs.
- **They read the same `config.yaml`** (next to the binary) and open the database as the server does:
  - if the database does not exist yet, they create it;
  - if it needs migrating, they first take the startup backup ([configuration.md](./configuration.md#backups)), then migrate;
  - otherwise they take no backup. A server start backs up every time; a command does so only when it migrates.
- **They work while the server runs.** SQLite serialises the writes.
- **Errors** (unknown username, invalid or taken username) print a message and exit with status 1.
- **Any other argument** (`--version`, a typo) prints the usage and exits with status 2, without opening the database. Before v2.0.0, any argument was ignored and the server started, taking a startup backup.

## API

The contract goes into `backend/api/openapi.yaml` with the implementation. "Public" routes answer without a session.

| Route | Public | What it does |
|---|---|---|
| `GET /api/session` | yes | Open instance: `200 {"open": true}`. Signed in: `200 {"open": false, "account": {"username": "alice", "admin": true}}`. Otherwise `401`. |
| `POST /api/session` | yes | Sign in with `{username, password}`. `204` and the cookie on success. Errors: `401` for wrong credentials, `429` while waiting or when too many password checks are queued (`Retry-After`), `403` for plain HTTP from a public address. |
| `DELETE /api/session` | no | Sign out: ends this session and clears the cookie. `204`. |
| `PUT /api/account/password` | no | Change password with `{current_password, new_password}`. `204` on success; it ends the account's other sessions. Errors: `400` with the reason when a rule fails, or when the current password is wrong (not `401`, which would send the UI to the sign-in page): that one carries `"code": "wrong_current_password"` beside `error`, and the UI checks the code, not the text; `429` while waiting or when too many password checks are queued (`Retry-After`); `403` for plain HTTP from a public address. |
| `POST /api/set-password/lookup` | yes | `{token}`: `200 {"username": "alice"}`, or `404` when the link is expired, used or cancelled. |
| `POST /api/set-password` | yes | `{token, password}`: sets the password, ends the account's sessions and signs this browser in: `204`. Errors: `400` with the reason when a rule fails; `404` when the link is not valid; `403` for plain HTTP from a public address. |

`GET /api/version` stays public: Playwright, the seed command and `test-prod` use it to know the server is up.

## Data

Schema version 11 adds three tables:

| Table | Columns |
|---|---|
| `accounts` | `id`, `username` (unique, case-insensitive), `password_hash` (empty until chosen), `admin`, `created_at` |
| `sessions` | `id`, `account_id`, `token_hash` (unique), `created_at`, `last_used_at`, `expires_at` |
| `password_links` | `id`, `account_id`, `token_hash` (unique), `created_at`, `expires_at` |

- **Foreign keys are not enforced**, so the code removes an account's sessions and links together with the account (#226).
- **Shared spaces (#225)** will add spaces and memberships that point at `accounts`; nothing here changes then.
- **Backups hold these tables**: hashes, never a password or a token in clear. Restoring a backup also restores the accounts, passwords and sessions it holds.

## Not in v2.0.0

- **Self-service reset**: no email and no "Forgot password" form; the operator resets.
- **Device management**: no list of signed-in devices and no "sign out everywhere"; a password change ends the other sessions.
- **Second factor**: #236.
- **Managing accounts in the app** (list, remove, invites): #226.
