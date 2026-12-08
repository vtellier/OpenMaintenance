# 8. Lists and creates name their space in the path; rows by id do not

Date: 2026-12-08 · Issue #233 · Plan: #225

## Context

Shared spaces (#225) put every equipment, and what hangs off it, in one space. A person can be in several spaces, so a request has to say which space it works on. Ids are unique across the whole database: equipment 12 is equipment 12 in every space, and the row knows its own space.

## Decision

- **A route that lists or creates rows takes the space in its path**: `/api/spaces/{slug}/equipments`, and likewise for groups, tasks and interventions. A space the caller is not in answers `404`.
- **A space appears in URLs by its slug** (`our-boat`), unique across the instance, made from its name and changeable by its owners. Its numeric id stays in the database. The browser's addresses put it under a prefix, `/s/our-boat/`, so that no slug can clash with a page of the app.
- **A route that names a row by id keeps its path**, `/api/equipments/{id}`, and checks one thing: the row's space is one of the caller's. If not, it answers `404`, as for a row that does not exist.
- **A body that names another row** (a task's equipment, an equipment's group…) must name one in the same space, or gets the same `400` as a missing row.

The rules are in [spaces.md](../spaces.md#access).

## Consequences

- 8 routes move (4 lists, 4 creates); the 23 by-id routes keep their paths and gain a check.
- Photo and download URLs (`<img>`, `<a>`) do not change.
- A link to a row by id works from any space. The answer carries the row's space slug, so the app can switch to it.
- Changing a slug breaks the old links to the space's own pages. API routes by id do not hold the slug, so the app can still follow a link to an equipment to its space's new address.
- Every by-id handler must go through a "load and authorise" helper. Tests with two spaces cover every route, because one missed check leaks a row.

## Alternatives considered

- **Every route under `/api/spaces/{slug}/`.** Rejected. A by-id route would check two things that must agree: the caller is in the space, and the row is in it. Forgetting the second leaks a row from another space to anyone who puts their own space in the path. All 31 routes and the photo URLs would change, and changing a slug would break every link to a row. Nesting fits ids that only mean something inside their parent; ours are unique across all spaces.
- **A current space kept in the session**, with today's routes. Rejected. Every tab of a browser shares the cookie: after a switch in one tab, another tab still shows the old space but saves into the new one.
