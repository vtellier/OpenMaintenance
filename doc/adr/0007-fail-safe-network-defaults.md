# 7. The server fails safe on the network

Date: 2026-12-07 · Issues #227, #228 · Plan: #224

## Context

Before v2.0.0 the binary listened on every interface, answered to any host name and had no account. That was fine on a home LAN. On a public server, it put all the data in the open. Accounts (ADR 0006) stay optional, so an instance can still run with none.

## Decision

- **A new install listens on `127.0.0.1`.** Reaching it from elsewhere takes a reverse proxy or an explicit `server.host`.
- **An instance with no account refuses to start on a reachable address**, unless `server.allow_open_access: true` says it is on purpose. A warning would scroll past in a log; a refusal cannot be missed.
- **Unknown host names are refused** (`421`), even when no name is listed. IP addresses and `localhost` are always served. `server.check_host: false` turns the check off.
- **Forwarded headers are believed only from trusted proxies**: loopback by default.

## Consequences

- Upgrading to v2.0.0 stops every existing install until it takes one of three ways out: create an account, listen on loopback, or opt in. An install reached by name also needs that name in `server.hostnames`. The release notes say so first.
- The safe setup needs no configuration. The unsafe one needs a line that names it.

## Alternatives considered

- **Warn instead of refusing to start.** Rejected: nobody reads the logs of a service that works.
- **Check host names only once one is listed.** Rejected: most installs would never list one, so they would never be protected.
- **Check host names only on open instances**, since session cookies already resist DNS rebinding. Rejected: the rule is harder to explain, and it changes behaviour the moment the first account is created.
