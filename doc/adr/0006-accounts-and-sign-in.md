# 6. Access is by accounts, and sign-in stays optional

Date: 2026-12-06 · Issue #45 · Plan: #224 (phase 1), #225 (phase 2)

## Context

Up to v1, OpenMaintenance has no access control: anyone who reaches the port can read, change and delete everything. `doc/overview.md` left security to the deployment. Issue #45 asked for an optional HTTP Basic Auth, without user accounts, so that an instance could sit on a public network.

The goal then grew: one instance should host several owners, each seeing only their own data. Two people share a boat; a brother's house stays apart.

## Decision

- **Accounts.** A person signs in with an account: a username and a password. Accounts have no email address, and the app sends no email.
- **Optional.** An instance with no account is open, as before. Creating the first account turns sign-in on for good. An open instance may listen only on loopback unless `config.yaml` opts in (#228).
- **Accounts come from the server or from an invite, never from a public form.**
  - The first admin is created with a command on the server.
  - Other people join through an invite link from an admin (#226). (Since v2.1.0, a space's owners invite into their space too.)
  - The operator resets a forgotten password with a command that prints a one-time link. (An admin can also create that link in Settings.)
  - Nobody can race the owner to a fresh public instance.
  - Open sign-up is a later, separate decision (#235). (Since: closed as not needed now.)
- **Data will belong to spaces, not to accounts** (#225). A space has owners and members. Until spaces exist, every account sees all the data. (Done in v2.1.0: [spaces.md](../spaces.md), [ADR 0008](./0008-space-in-the-path-of-lists-and-creates.md).)
- **The session is a cookie, not a token in a header.** Photos and downloads are plain `<img>` and `<a>` elements, which cannot send a header. The native apps planned in ADR 0005 will need a header token later.
- **HTTPS comes from a reverse proxy**, not from the binary (#227).

## Alternatives considered

- **HTTP Basic Auth**, as #45 was first written. Rejected:
  - there is no sign-out;
  - the browser shows its own prompt, which is poor on phones and home-screen apps;
  - the password travels with every request;
  - other sites can easily ride on it.
- **One shared password, without accounts.** Rejected: removing one person means changing the password for everyone, and it cannot keep owners apart.
- **Open sign-up, with email.** Postponed to #235. It turns an instance into a public service, with abuse, storage quotas and privacy duties. It also needs SMTP and reset-by-email, a classic source of security holes.
- **A first-run page that creates the admin.** Rejected: on a fresh public instance, whoever opens it first owns the instance.
- **Access control in the proxy only** (Caddy `basic_auth`, Authelia, a VPN). Still recommended as an extra layer (#231). On its own, it leaves the binary open by default.
