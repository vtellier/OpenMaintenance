# 12. The second factor is authenticator-app codes, optional per account

Date: 2026-12-11 · Issue #236 · Builds on ADR 0006

## Context

Since v2.0.0 a password is the only proof of identity (ADR 0006). A password that leaks or is reused on another site opens the account. Instances run on a public server since v2.0.0, so this is no longer only a LAN concern. The app sends no email and no text message, ships one binary, and keeps its dependencies few.

## Decision

- **The second factor is a TOTP code** (RFC 6238) from an authenticator app: 6 digits, 30 seconds, HMAC-SHA-1, a 160-bit secret. Every app reads these settings. The codes are computed with Go's standard library.
- **Optional, per account, turned on by the person.** An admin cannot require it, nor turn it off in the app. Only the operator, from a shell on the server, removes it (`account remove-second-factor`).
- **Ten recovery codes**, stored hashed and shown once, cover a lost phone.
- **The secret is stored in clear** in the database. The server must compute the codes, so it must read the secret; encrypting it with a key kept next to the database would add a key to manage and protect nothing from someone who reads both.
- **Sign-in becomes two steps with a pending session** in between: a session row that opens only the code step, for 5 minutes. A right code replaces it with a new session. A wrong code counts in the same guessing counters as a wrong password.
- **The QR code is drawn on the server** with `rsc.io/qr`, a small QR encoder from the Go authors (BSD-3, no dependencies), and sent as a PNG. The setup key is always shown beside it.

## Alternatives considered

- **Passkeys or security keys (WebAuthn).** Stronger, and they resist fake sites, which TOTP does not. Rejected for now: the protocol is large and would need a library on both sides; a passkey is bound to the host name, which breaks for an instance reached by a LAN address, a Tailscale name and a public name; and the native apps planned in ADR 0005 would each need their own support. A later issue can add them beside TOTP.
- **Codes by email or text message.** Rejected: the app sends neither (ADR 0006), and SMS codes are weak.
- **The setup key alone, without a QR code.** No dependency, but typing 32 characters into a phone is slow and error-prone, and most people expect to scan. Rejected for a dependency of about 1,800 lines with no further dependencies.
- **A QR library in the frontend** (`qrcode-generator`, MIT, no dependencies). As small, but it grows the bundle, and the native apps would each need their own. The server-side image serves every client.
- **Writing our own QR encoder.** Rejected: Reed-Solomon codes and masks are easy to get subtly wrong, and a vetted encoder exists.
- **An admin setting that requires it for everyone.** Postponed: it needs a forced setup at the next sign-in, and a policy for accounts that have not done it yet. The accounts list shows who has it on.
- **"Remember this device" for 30 days.** Rejected for now: a session already lasts 90 days, and the code is asked only at sign-in.

## Consequences

- A new Go dependency, `rsc.io/qr`, checked by `make vulncheck` like the others. Its last release is from 2018: a QR code is a fixed standard, and the package does nothing else.
- The server's clock must be right to within about 30 seconds.
- Whoever reads a backup can make the codes of every account, as they could already read every record.
- The set-password link no longer signs in an account with a second factor, so a reset by an admin or the operator never skips the code.
