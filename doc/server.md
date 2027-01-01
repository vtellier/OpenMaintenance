# The HTTP server

How the binary listens, which requests it believes and which it refuses. The decision behind the defaults is [ADR 0007](./adr/0007-fail-safe-network-defaults.md). The keys are listed in [configuration.md](./configuration.md). Accounts and sign-in are in [accounts.md](./accounts.md), and the endpoint for AI agents, `/mcp`, in [mcp.md](./mcp.md).

## Where it listens (#227)

- **`server.host`** is the address the server listens on, with `server.port`.
  - A `config.yaml` created by v2.0.0 or later gets `127.0.0.1`: only this machine, or a reverse proxy on it, can reach the app.
  - An existing `config.yaml` without the key keeps listening on every interface, as before. [Refuse to start](#refuse-to-start-228) then decides whether the server may start.
  - Accepted values: an IP address, or `""` / `0.0.0.0` / `::` for every interface. Anything else, a host name included, stops startup with an error naming the key.
- To use the built app from a phone on the LAN, listen on the LAN address or on every interface. With no account, that also needs `server.allow_open_access: true` (#228).
- In development, the Vite dev server (`pnpm dev --host`) serves the phone and forwards `/api` to the backend on loopback. Its proxy targets `127.0.0.1:3001`, not `localhost`, which can resolve to `::1`.

## Trusted proxies (#227)

A reverse proxy (Caddy, nginx) passes the client's address and the scheme it used in `X-Forwarded-For` and `X-Forwarded-Proto`. Those headers are believed only from a trusted proxy.

- **`server.trusted_proxies`**: a list of IP addresses or CIDRs. If the key is missing, loopback (`127.0.0.0/8`, `::1`) is trusted. An empty list `[]` trusts nothing.
- **The client IP**:
  - If the connection comes from a trusted proxy, the client IP is the right-most address of `X-Forwarded-For` that is not a trusted proxy. When every address in it is trusted, or the header is missing, it is the connection's address.
  - Otherwise, it is the connection's address, and `X-Forwarded-For` is ignored.
  - `X-Real-IP` is always ignored.
  - Echo's `IPExtractor` is set explicitly. Neither Echo's fallback nor its trust of private networks applies.
- **HTTPS**: a request counts as HTTPS when it arrived over TLS, or when a trusted proxy sends `X-Forwarded-Proto: https`. Echo's `c.Scheme()` believes that header from any loopback, link-local or private address, not from the configured list, so nothing uses it.
- **What uses them**:
  - the request log, where an access token put in an address by mistake is replaced by `omt_[redacted]` ([mcp.md](./mcp.md#access-tokens));
  - the guessing protection;
  - the plain-HTTP rule;
  - the `Secure` flag of the session cookie ([accounts.md](./accounts.md)).

## Host names (#227)

The server answers only to the names it is meant to have. This stops a malicious website from reaching an instance on the visitor's network under the site's own domain name (DNS rebinding).

- **`server.hostnames`**: the names the instance answers to, e.g. `maintenance.example.com` or `boat.local`. Compared without case and without the port.
- **A request is served** when its `Host` is:
  - an IP address;
  - `localhost`;
  - a name in `server.hostnames`.
- **Any other name gets `421`**, with a plain-text body:

  ```
  This OpenMaintenance does not answer to the name "boat.local".
  If it should, add it to server.hostnames in config.yaml, then restart.
  ```

  Refusals are logged with the name, at most one line a minute. The request log still has its own line for each request, refused ones included.

  With no name listed, only IP addresses and `localhost` are served. An install reached by name before v2.0.0 needs that name added (release notes).
- **`server.check_host: false`** turns the check off.
- The check applies to every path, the web UI's files included.
- **The link printed by `account add` and `account reset-password`** uses the first listed name:
  - `http://<name>:<port>` for a local name: an IP address, a name with no dot, or one ending in `.local`, `.lan`, `.internal` or `.home.arpa`;
  - `https://<name>` otherwise, since a public name sits behind a proxy with HTTPS.

  With no name listed, it prints the path and a `localhost` example ([accounts.md](./accounts.md#server-commands)).

## Refuse to start (#228)

An instance with no account is open to whoever reaches it. So the server refuses to start when both are true:

- **no account exists**: the database is missing, older than schema 11, or has no account;
- **`server.host` is not loopback**: every interface, a LAN address or a public one.

It checks before it writes anything (except rolling back a save that a crash interrupted, as any open does), so no backup and no migration happen. It exits with status 1 and this message:

```
OpenMaintenance has no account, and it listens on every interface: anyone who reaches it could read and change all the data.
Choose one:
  1. create an account:  openmaintenance account add <username> --admin
  2. listen on this machine only:  server.host: 127.0.0.1 in config.yaml
  3. stay open on purpose:  server.allow_open_access: true in config.yaml
```

The first line names the address when it is a single one: "it listens on 192.168.1.20".

- **With `server.allow_open_access: true`**, the server starts. On every start, it logs: `warning: no account and server.allow_open_access is on: anyone who reaches <address> can use this OpenMaintenance`. The address is `host:port` (an IPv6 host in brackets: `[2001:db8::1]:8080`), or `port N on every interface` when the host is `""`, `0.0.0.0` or `::`.
- **Server commands** (`openmaintenance account …`) are not affected.
- **Development and tests** keep working through loopback or the opt-in in their own `config.yaml`:
  - `make dev` and `make seed`;
  - the `httptest` and Playwright setups, `test-prod` included;
  - testing from a phone on the LAN.
- **Upgrading**: every install from before v2.0.0 listens on every interface and has no account, so it stops after the upgrade until one of the three ways out is taken. The v2.0.0 release notes say so first.

## Limits (#229)

### Timeouts

| Timeout | Value | Why |
|---|---|---|
| Read header | 10 s | A client that sends its headers a byte at a time is cut off. |
| Read (whole request) | 1 min | Enough for any JSON body. |
| Read, on the upload routes | 10 min | A 50 MB document over a slow mobile link (about 1 Mbit/s) fits. |
| Write (whole response) | 2 min | Covers a sign-in waiting for a password check, or the update check waiting for GitHub. |
| Write, on the file download routes | 10 min | The same 50 MB document, downloaded. |
| Write, on the upload routes | 10 min | The response of an upload that took long to arrive can still be written (the write deadline runs from the headers). |
| Idle (keep-alive) | 2 min | |

The server sets the short values. The upload handlers extend both the read and the write deadline, the download handlers the write deadline, first thing, with `http.ResponseController` (Echo's response supports it). A slow client therefore holds a connection for long only where a large file justifies it.

### Request size

| Routes | Largest body |
|---|---|
| Document upload (`POST /api/equipments/{id}/files`) | 50 MB + 1 MB for the form's own fields |
| Photo upload (`POST /api/interventions/{id}/files`, `POST /api/tasks/{id}/files`) | 10 MB + 1 MB |
| Every other route | 1 MB |

- **The limit is enforced while reading, before the form is parsed.** A larger body is cut off at the limit and gets `413`, e.g. `{"error": "file exceeds the 50 MB limit", "code": "file_too_large", "params": {"max": 50}}` ([localisation.md](./localisation.md#what-the-server-refuses)).
- **No temp file is left behind.**
- The checks of `attachments` on the file's own size stay as they are.

### Errors

- **A `500` answers `{"error": "internal error"}`. Another 5xx keeps its status and gets the same body.** The real error is logged with the method and the path: `GET /api/tasks/12: <error>`.
- **A `4xx` keeps its reason.** The user can act on it.

### Addresses the web UI does not answer

Any path that names no file gets the web UI, so that its own addresses load it. Three kinds do not:

- `/api` and everything under it: the API's own answer, a JSON `404` for an unknown one;
- `/mcp` and everything under it ([mcp.md](./mcp.md#the-endpoint));
- everything under `/.well-known/` that names no file: `404`, so that a client looking for OAuth metadata is not told that there is some.

## Security headers (#230)

Every response carries these headers, API routes and attachments included:

| Header | Value |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; style-src-elem 'self' 'sha256-rg2BpwZ4T9EADaas/dlxn0KsISPDXXIabE9pnJ++3UQ='; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `same-origin` |
| `Cross-Origin-Opener-Policy` | `same-origin` |

- **One response carries its own policy: a PDF opened in the browser.** `GET /api/equipments/{id}/files/{filename}?view=1` on a document whose sniffed type is `application/pdf` is served inline (`doc/file-storage.md`, "Opening a document in the browser") and answers `Content-Security-Policy: default-src 'none'; object-src 'self'; frame-ancestors 'none'` instead of the app's: the app's `object-src 'none'` forbids the browser's PDF viewer, which showed a blank page in Chrome. The PDF policy lets the viewer load the document (`object-src 'self'`) and nothing else — `default-src 'none'` allows no script, and `frame-ancestors 'none'` keeps the answer from being framed. `X-Content-Type-Options`, `X-Frame-Options` and the other headers stay as in the table; downloads, inline images and every other response keep the app's policy. Verified in Chrome, not in Safari.
- **The policy can only be loosened with a reason.** If the emoji picker (`emoji-picker-element`, styles in a shadow DOM) or React needs more, the smallest addition (a hash before `'unsafe-inline'`, an element or attribute directive before a general one) is added and its reason written here.
- **One loosening, in two directives: `style-src-elem` with a hash and `style-src-attr 'unsafe-inline'`.** The emoji picker builds a `<style>` element in its shadow DOM and writes `style="…"` attributes into its markup (the grid's `--num-rows`, the skin-tone list and the category indicator's `transform`). It has no nonce option.
  - The `<style>` element's text is fixed (`baseStyles + EXTRA_STYLES` in `emoji-picker-element/picker.js`), so it is allowed by its SHA-256 hash, not by `'unsafe-inline'`: no other inline `<style>` can load.
  - The attribute values change as the user moves, so a hash cannot cover them; `style-src-attr 'unsafe-inline'` allows them. Inline styles cannot run script, and `script-src` stays `'self'` (from `default-src`).
  - **The hash must change when `emoji-picker-element` is upgraded** and its styles differ. `csp-holds-in-the-app.spec.ts` fails if it does not (the browser reports a violation and prints the hash it expected); update the policy in `backend/main.go`, `backend/headers_test.go`, this table and the spec.
  - **No `style-src` fallback.** A browser without CSP3's `style-src-elem` and `style-src-attr` (before 2019 to 2022) falls back to `default-src 'self'`: the picker is unstyled there, but nothing is loosened. Adding `style-src 'self' 'unsafe-inline'` for them would be ignored by modern browsers, but would put the broad loosening back in the header; a tighter policy was chosen over those browsers.
  - The app's own code sets styles through the CSSOM (`element.style`, React's `style` prop), which the policy never blocked. Every other load stays `'self'`: the suite (`csp-holds-in-the-app.spec.ts`) fails on any violation.
- **No inline script.** The theme script that sets `data-theme` before the first paint moves to `/theme.js`, loaded without `defer` or `async` in `<head>`, so there is still no flash.
- **Fonts are shipped with the app.**
  - Inter (400 to 900) and JetBrains Mono (400, 500) are committed as woff2 files, Latin and Latin Extended subsets, with their SIL Open Font License. They are declared with `@font-face` and `font-display: swap`.
  - Google Fonts is dropped. No visitor's address reaches Google, and no npm dependency is added.
- **HSTS is the reverse proxy's job.** `doc/security.md` (#231) shows it in the `Caddyfile`.
- **The Vite dev server (`:5173`) sends no policy.** The policy is tested against the built binary.
