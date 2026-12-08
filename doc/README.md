# OpenMaintenance Documentation

This folder contains the **features, specifications and the security guide** of OpenMaintenance. It captures the target product vision so the design isn't lost between sessions.

> Status: target spec (future vision). May differ from what is currently implemented.

## Index

- [overview.md](./overview.md) — Vision, principles, scope
- [data-model.md](./data-model.md) — Domain entities and their relationships
- [accounts.md](./accounts.md) — Accounts, sign-in, sessions, invites, admins and the server commands
- [spaces.md](./spaces.md) — Shared spaces: owners and members, who can reach which data, invites into a space, the upgrade
- [server.md](./server.md) — Listening address, trusted proxies, host names, refuse-to-start, limits and security headers
- [security.md](./security.md) — Running safely: what is protected, the setups (private network, public server behind Caddy), first admin, off-server backups
- [file-storage.md](./file-storage.md) — File attachment storage design (pictures, documents, photos)
- [localisation.md](./localisation.md) — Locale and format settings (language, date, time, number)
- **GUI specs** ([./gui](./gui))
  - [navigation.md](./gui/navigation.md) — App shell, navigation pattern, responsive layout
  - [dashboard.md](./gui/dashboard.md) — Landing screen: upcoming tasks across equipments
  - [equipments.md](./gui/equipments.md) — Equipments list and detail screens
  - [tasks.md](./gui/tasks.md) — Maintenance program (tasks per equipment)
  - [interventions.md](./gui/interventions.md) — Logging a maintenance action
  - [history.md](./gui/history.md) — Global intervention history
  - [spaces.md](./gui/spaces.md) — New space, space page (members, invites, leave, delete), Create your first space
  - [settings.md](./gui/settings.md) — App-wide settings (theme, etc.)
  - [sign-in.md](./gui/sign-in.md) — Sign-in, set-password and invite pages
