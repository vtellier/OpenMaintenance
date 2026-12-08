# Accounts and sign-in

How access to an instance works. The decision is [ADR 0006](./adr/0006-accounts-and-sign-in.md). The screens are in [gui/sign-in.md](./gui/sign-in.md) and [gui/settings.md](./gui/settings.md#account).

## Open instance or sign-in

- **An instance with no account is open.** Anyone who reaches it uses it without signing in, as before v2.0.0. It refuses to start on a reachable address unless `config.yaml` opts in ([server.md](./server.md#refuse-to-start-228)).
- **Creating the first account turns sign-in on**:
  - **at once**: it takes effect even while the server runs;
  - **for good**: no setting turns it off, and the last admin can never be removed or lose the admin flag ([Admins](#admins-226));
  - **with the data**: the first account becomes the owner of the open instance's space ([spaces.md](./spaces.md#open-instance)).
- An account exists from the moment it is created, before its password is chosen. From then on, the instance asks everyone to sign in.

Once sign-in is on:

- Every `/api` route answers `401` (`{"error": "sign in required"}`) without a valid session, except the routes marked public under [API](#api).
- The web UI's files (HTML, scripts, styles, icons) stay public: they hold no data. The UI sends anyone who is not signed in to the sign-in page.
- Once signed in, an account sees and changes the data of the spaces it is a member of ([spaces.md](./spaces.md)). In v2.0.0, every account saw all the data.

## Accounts

| Field | Description |
|---|---|
| Username | 3 to 32 characters: letters `a`–`z`, digits, `.`, `_` and `-`. Unique whatever the case: `Alice` and `alice` are the same account. Stored and shown in lower case; signing in accepts any case. |
| Password | Chosen by the person, through a [set-password link](#set-password-links). Only its hash is stored. Empty until the first link is used. |
| Admin | Yes or no. The first account is always an admin. What an admin can do is under [Admins](#admins-226). |
| Created at | When the account was created. |
| Last seen | When the account last signed in or used a session, to the day: it is written with the session's renewal, at most once a day. Kept when the session ends. Empty until the first sign-in. |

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

- **Created** by the server commands (`account add` for a new account, `account reset-password` for an existing one) or by an admin in Settings ([Admins](#admins-226)). [Invite links](#invite-links) work the same way, except that they create the account.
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
- **Guessing a token**: a lookup or a use with a token that is not valid counts as a failure on a link counter for the client IP. It follows the waits of the [guessing protection](#guessing-protection), but is kept apart from the sign-in counters, so reloading an expired link never makes sign-in wait. While that IP waits, the link routes answer `429`. Tokens are too long to guess; the count bounds the database work an anonymous caller can force.

## Sessions

- **Signing in creates a session**: a random token of 32 bytes in the cookie `om_session`.
  - Cookie attributes: `HttpOnly`, `SameSite=Strict` and `Path=/`.
  - `Secure` is added when the request came over HTTPS, directly or through a [trusted proxy](./server.md#trusted-proxies-227).
  - Only a SHA-256 hash of the token is stored.
- **A session lasts 90 days from its last use.**
  - Using it pushes the end back, at most once a day, so a busy session does not write to the database on every request.
  - The cookie's `Max-Age` follows the session's end.
- **Sessions are kept in the database.**
  - They survive restarts and upgrades.
  - A server command, which writes the same database, takes effect on the next request.
- **A session ends** when:
  - the person signs out (that session only). Signing out always clears the cookie, even when the session had already ended;
  - the account's password changes through Change password (every other session of the account; the one in use stays);
  - a set-password link is used, or a password reset runs, from the server or by an admin (every session of the account);
  - an admin removes the account (every session of the account);
  - 90 days pass without use.
- **Expired sessions, set-password links and invites are deleted at startup.**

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
- **At most 10,000 counters are kept** (an IP or a username each take one). This bounds the memory that someone failing with endless usernames or addresses can take. When the table is full:
  - the counter that is not waiting and whose last failure is the oldest goes first;
  - if every counter is waiting, the one whose wait ends first goes.

  So a flood of new addresses cannot free a username that is being made to wait.
- **There is never a lockout.**
  - Devices already signed in are not affected.
  - The account can sign in again once the wait is over.
  - The price: someone who keeps guessing can keep one username waiting on new devices.
  - **A deliberate trade-off**: anyone who knows a username can make that user wait 1 to 15 minutes before signing in, by failing on it. The account is never locked.
- **Each failure is logged on one line** that tools such as fail2ban can match: `sign-in failed: username="alice" ip=203.0.113.7`.
- **The current password that Change password asks for is counted the same way.** A right current password gives back the count of its own attempt, as a successful sign-in does, and clears nothing else.
- **Password checks are bounded.** At most 2 hashes run at once, and at most 8 more wait for a slot. Past that, the request is refused with `429` and `Retry-After: 5`, before anything is counted, so a burst cannot pile up memory or time.

The client IP is the connection's address, or the one a [trusted proxy](./server.md#trusted-proxies-227) reports. **A reverse proxy that is not trusted** makes every client look like the proxy: all clients share one IP counter, the plain-HTTP rule below always passes, and the session cookie is never `Secure`. Loopback is trusted by default, so a proxy on the same machine works as is.

## Plain HTTP

A request that carries a password (signing in, a set-password link, an invite, Change password) over plain HTTP is accepted only from a private address:

- loopback: `127.0.0.0/8`, `::1`;
- private IPv4: `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`;
- link-local: `169.254.0.0/16`, `fe80::/10`;
- IPv6 unique local: `fc00::/7`;
- `100.64.0.0/10`, the shared address space that Tailscale uses; its traffic is already encrypted.

From any other address, it is refused with `403`: "Use HTTPS to sign in: your password would cross the network unencrypted." Setting `auth.allow_insecure_sign_in: true` in `config.yaml` lifts this ([configuration.md](./configuration.md)).

A request counts as HTTPS when it arrived over TLS, or when a [trusted proxy](./server.md#trusted-proxies-227) says so with `X-Forwarded-Proto: https`.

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

- **`account add`** creates the account, without a password, and prints its set-password link. `--admin` makes it an admin. The account is in no space, except the first one created, which becomes the owner of the open instance's space ([spaces.md](./spaces.md#open-instance)).
- **`account reset-password`** prints a new set-password link for the account. At once, it also:
  - clears the account's password;
  - ends all its sessions.

  The old password stops working even if the account was compromised.
- **The printed link**:
  - uses the first name in `server.hostnames` when there is one ([server.md](./server.md#host-names-227)), and is then printed whole, with no placeholder or example;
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

## Admins (#226)

An admin manages the accounts and the instance, in the Instance section of Settings ([gui/settings.md](./gui/settings.md#instance)). Being an admin gives no access to a space: an admin sees the spaces they are a member of, like any account ([spaces.md](./spaces.md)). Other accounts have no Instance section. On an open instance, everyone sees the backups and update notices, as before.

### Invite links

With the owners' invites into a space ([spaces.md](./spaces.md#invites-into-a-space)), the only way to join an instance in the app. There is no public sign-up (#235). This section is about the admin's invites.

- **An admin creates one** in Settings, copies it and sends it by any means.
- **Shape**: `<address>/invite#<token>`, a token of 32 random bytes in base64url, after `#` as for set-password links.
- **Valid for 7 days, and once.** Only a hash of the token is stored.
- **Pending invites** are listed for every admin, with who created them and when they expire. Any admin can cancel one.
- **Using it**: the page asks for a username and a password twice, under the same rules as `account add` and the set-password links. Submitting creates the account (not an admin, in no space), signs this browser in and opens the Dashboard. A session this browser already had ends.
  - A username already taken is refused with "This username is taken.", and the link stays valid.
  - A refused password gets the reason of the rule, and the link stays valid.
- **An expired, used or cancelled invite** shows "This invite has expired or was already used. Ask the person who sent it for a new one."
- **Guessing a token** counts as for set-password links.

### Managing accounts

The admin sees every account, by username: admin or not, created at, last seen, and whether its password is chosen. For each account other than their own, an admin can:

- **Make admin, or remove admin.** Takes effect on the account's next request.
- **Reset the password.** It does what `account reset-password` does: it clears the password, ends every session of the account and creates a set-password link (24 hours, once). The admin copies the link and sends it on. For one's own password, Change password is the way.
- **Remove the account**. It ends its sessions and its memberships, and deletes its set-password link. The spaces and their data stay with their other members. It is refused with `409` while the account is the last owner of a space ([spaces.md](./spaces.md#removing-an-account)). The admin's invites the account created stay valid; its invites into a space stop working.

An admin acts on their own account only through Change password and Sign out: never removing it or dropping the flag in the app.

**The instance always keeps an admin.** A change that would leave none (two admins removing each other at the same moment) is refused with `409` and "The instance needs at least one admin." The check runs in the same transaction as the change.

### Instance routes

`GET /api/backups`, `GET /api/update-status` and `POST /api/update-status/check` answer `403` (`{"error": "admin only"}`) to an account that is not an admin. On an open instance they answer as before.

## API

The contract goes into `backend/api/openapi.yaml` with the implementation. "Public" routes answer without a session.

| Route | Public | What it does |
|---|---|---|
| `GET /api/session` | yes | Open instance: `200 {"open": true}`. Signed in: `200 {"open": false, "account": {"username": "alice", "admin": true}}`. Otherwise `401`. |
| `POST /api/session` | yes | Sign in with `{username, password}`. `204` and the cookie on success. Errors: `401` for wrong credentials, `429` while waiting or when too many password checks are queued (`Retry-After`), `403` for plain HTTP from a public address. |
| `DELETE /api/session` | yes | Sign out: ends this session, if any, and clears the cookie. Always `204`. |
| `PUT /api/account/password` | no | Change password with `{current_password, new_password}`. `204` on success; it ends the account's other sessions. Errors: `400` with the reason when a rule fails, or when the current password is wrong (not `401`, which would send the UI to the sign-in page): that one carries `"code": "wrong_current_password"` beside `error`, and the UI checks the code, not the text; `429` while waiting or when too many password checks are queued (`Retry-After`); `403` for plain HTTP from a public address. |
| `POST /api/set-password/lookup` | yes | `{token}`: `200 {"username": "alice"}`; `404` when the link is expired, used or cancelled; `429` while the client IP waits after invalid tokens (`Retry-After`). |
| `POST /api/set-password` | yes | `{token, password}`: sets the password, ends the account's sessions and signs this browser in: `204`. Errors: `400` with the reason when a rule fails; `404` when the link is not valid; `429` while the client IP waits after invalid tokens, or when too many password checks are queued (`Retry-After`); `403` for plain HTTP from a public address. |
| `GET /api/accounts` | admin | `200` with every account, by username: `username`, `admin`, `created_at`, `last_seen_at` (or null), `password_set`. |
| `PUT /api/accounts/{username}/admin` | admin | `{admin}`: `204`. `409` for the last admin; `400` for one's own account. |
| `POST /api/accounts/{username}/password-link` | admin | Resets the password: `200 {"token", "expires_at"}`. `400` for one's own account. The UI builds the link from its own address. |
| `DELETE /api/accounts/{username}` | admin | `204`. `409` for the last admin, or for the last owner of a space; `400` for one's own account. |
| `GET /api/invites` | admin | `200` with the admin's pending invites, not those into a space: `id`, `created_by` (a username, or null once that account is removed), `created_at`, `expires_at`. |
| `POST /api/invites` | admin | `201 {"id", "token", "expires_at"}`. |
| `DELETE /api/invites/{id}` | admin, or an owner | Cancels it: `204`, or `404`. An admin cancels the admin's invites; an account that is not an admin gets `404` for them, not `403`. Owners cancel invites into their space here too ([spaces.md](./spaces.md#invites-into-a-space)). |
| `POST /api/invite/lookup` | yes | `{token}`: `200 {}`, or `200 {"space_name"}` for an invite into a space; `404` when the invite is expired, used or cancelled. |
| `POST /api/invite` | yes | `{token, username, password}`: creates the account and signs this browser in: `204`. An invite into a space also makes the account a member of it. Errors: `400` with the reason (username rules, taken username with `"code": "username_taken"`, password rules); `404` when the invite is not valid; `403` for plain HTTP from a public address. |

Unknown usernames on the admin routes answer `404`. "admin" routes answer `403` to an account that is not an admin, except `DELETE /api/invites/{id}`, which owners use too. On an open instance they answer `401`, like Change password: there is no account to act as, and the UI never calls them there.

`GET /api/version` stays public: Playwright, the seed command and `test-prod` use it to know the server is up.

## Data

Schema version 11 adds three tables:

| Table | Columns |
|---|---|
| `accounts` | `id`, `username` (unique, case-insensitive), `password_hash` (empty until chosen), `admin`, `created_at` |
| `sessions` | `id`, `account_id`, `token_hash` (unique), `created_at`, `last_used_at`, `expires_at` |
| `password_links` | `id`, `account_id`, `token_hash` (unique), `created_at`, `expires_at` |

Schema version 12 adds the table `invites` (`id`, `token_hash` unique, `created_by` an account id, `created_at`, `expires_at`) and the column `accounts.last_seen_at`.

- **Foreign keys are not enforced**, so the code removes an account's sessions and links together with the account. An admin's invite whose creator is removed stays valid; an invite into a space stops working ([spaces.md](./spaces.md#invites-into-a-space)).
- **Schema version 13** adds spaces and memberships, which point at `accounts`, and `invites.space_id` ([spaces.md](./spaces.md#data)).
- **Backups hold these tables**: hashes, never a password or a token in clear. Restoring a backup also restores the accounts, passwords and sessions it holds.

## Not in v2.0.0

- **Self-service reset**: no email and no "Forgot password" form; the operator or an admin resets.
- **Device management**: no list of signed-in devices and no "sign out everywhere"; a password change ends the other sessions.
- **Second factor**: #236.
