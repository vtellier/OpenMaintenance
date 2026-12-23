# Overview

## What is OpenMaintenance?

A minimalist, self-hostable, free and open-source web app to **track maintenance tasks** for any equipment (boats, cars, homes, appliances, etc.).

Users define their own maintenance program, log interventions, and see at a glance what is due, soon-due, or overdue.

## Product principles

1. **Minimalist by design** — React for the UI ([ADR 0005](./adr/0005-react-web-ui.md)), and as few dependencies as possible beyond it: no bloat. The codebase stays independent and simple, and the UI stays simple and fast.
2. **Self-hostable anywhere** — Single Go binary + SQLite file. Runs on a VPS, a laptop, or a Raspberry Pi.
3. **Optional accounts** — An instance with no account is open to anyone who reaches it, for use on one machine or a trusted network. Creating an account turns sign-in on ([accounts.md](./accounts.md), [ADR 0006](./adr/0006-accounts-and-sign-in.md)).
4. **Multi-device friendly** — Usable on desktop, tablet, and mobile: the web layout adapts. Native Android and iOS apps are a long-term plan ([ADR 0005](./adr/0005-react-web-ui.md)).
5. **User owns the data** — Plain SQLite file. CSV export is a planned feature.
6. **Pragmatic defaults** — The app makes sensible choices and stays out of the user's way.

## Scope

In scope:
- Manage multiple equipments
- Define a maintenance program (tasks) per equipment
- Log interventions and keep a full history
- Dashboard of upcoming/overdue tasks
- Track an optional hour-meter per equipment
- Light/dark theme
- Optional accounts and sign-in (v2.0.0)
- Equipment groups
- Attachments: documents on equipments, photos on tasks and interventions ([file-storage.md](./file-storage.md))
- Printable equipment report ([gui/report.md](./gui/report.md))
- Shared spaces, keeping several owners' data apart (v2.1.0, [spaces.md](./spaces.md))
- Optional second factor (v2.3.0)

Out of scope (for now):
- Open sign-up and email (not planned: invites cover it, #235)
- CSV export (planned)
- Notifications / reminders by email or push (planned)
- Native mobile apps (long-term plan, ADR 0005; until then the web app is the mobile experience)
