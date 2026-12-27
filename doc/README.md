# OpenMaintenance Documentation

This folder contains the **features, specifications and the security guide** of OpenMaintenance. It captures the product's design so it isn't lost between sessions.

> These specs describe the app as it is, and are the reference for its behaviour. A part that is not built yet says so.

## Index

- [overview.md](./overview.md) — Vision, principles, scope
- [data-model.md](./data-model.md) — Domain entities and their relationships
- [accounts.md](./accounts.md) — Accounts, sign-in, sessions, invites, admins and the server commands
- [spaces.md](./spaces.md) — Shared spaces: owners and members, who can reach which data, invites into a space, the upgrade
- [mcp.md](./mcp.md) — AI agents: the MCP server, access tokens, levels, tools
- [server.md](./server.md) — Listening address, trusted proxies, host names, refuse-to-start, limits and security headers
- [security.md](./security.md) — Running safely: what is protected, the setups (private network, public server behind Caddy), first admin, off-server backups
- [configuration.md](./configuration.md) — `config.yaml`, backups, moving the data
- [db-migration.md](./db-migration.md) — Schema versions and the startup flow
- [file-storage.md](./file-storage.md) — File attachment storage design (pictures, documents, photos)
- [localisation.md](./localisation.md) — Language and region: detection, formats, translations (planned)
- **GUI specs** ([./gui](./gui))
  - [design.md](./gui/design.md) — Principles, words on screen, colors, common parts
  - [navigation.md](./gui/navigation.md) — App shell, navigation pattern, responsive layout
  - [dashboard.md](./gui/dashboard.md) — Home: do next, coming up, can't do yet, the tour
  - [equipments.md](./gui/equipments.md) — Equipment list and page
  - [tasks.md](./gui/tasks.md) — Maintenance program, task page, set aside, export
  - [interventions.md](./gui/interventions.md) — Log work: one job or several
  - [history.md](./gui/history.md) — History and past-work page
  - [search.md](./gui/search.md) — Search in a space
  - [photos.md](./gui/photos.md) — Photos and documents: grids, viewer, equipment photos
  - [report.md](./gui/report.md) — Printable equipment report
  - [spaces.md](./gui/spaces.md) — New space, space page (members, invites, leave, delete), Create your first space
  - [settings.md](./gui/settings.md) — App-wide settings (theme, etc.)
  - [sign-in.md](./gui/sign-in.md) — Sign-in, set-password and invite pages
- [adr/](./adr) — Decisions and their reasons
