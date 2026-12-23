# Navigation & App Shell

## Main sections

The app has four top-level sections. The first three show the data of the [current space](../../CONTEXT.md#spaces) ([spaces.md](../spaces.md)):

1. **Dashboard** — Landing page. Upcoming, incomplete and overdue tasks grouped by equipment.
2. **Equipments** — List of the space's equipments; entry point to manage each one.
3. **History** — Intervention history across the space's equipments.
4. **Settings** — App-wide settings (spaces, account, theme, etc.).

A space's own page (name, address, members, invites) is not a section. It opens from the switcher and from Settings ([spaces.md](./spaces.md#space-page-sslugspace)).

## Navigation pattern (responsive)

The navigation adapts to the device:

- **Desktop / tablet (landscape)**: horizontal top navbar.
  - Left: app name/logo (clickable, goes to `/`), then the [space switcher](#the-space-switcher) when there is one.
  - Center or right: links to the four sections.
  - Active section is visually highlighted.
- **Mobile (and tablet portrait)**: bottom tab bar.
  - Four tabs: Dashboard, Equipments, History, Settings.
  - Each tab has an icon and a short label.
  - Active tab is visually highlighted.
  - Fixed to the bottom of the viewport, always reachable with the thumb.
  - The space switcher, when there is one, is a slim bar at the top of every page.

The switch is on the viewport's width: **1024 px and wider** shows the top navbar, narrower viewports (phones, tablets in portrait) the tab bar.

Dashboard, Equipments and History link to the current space's pages. On a page of no space (Settings, Change password, Second factor), the current space is the last one used on this device while it is still the account's, otherwise the first listed ([Default landing](#default-landing)).

## The space switcher

Shown only to an account in two spaces or more. An account in one space has none: Settings is where it creates a second space or invites people ([settings.md — Spaces](./settings.md#spaces)). An open instance has none either.

- **It reads** the current space's name and ▾.
- **Its menu**:
  - the account's spaces, by name, the current one with ✓. Two spaces with the same name show their address after it, in grey: "Boat · boat-2";
  - **Space settings**: the current space's [page](./spaces.md#space-page-sslugspace);
  - **+ New space**: the [New space dialog](./spaces.md#new-space).
- **Picking another space** opens the same section in it: from Equipments of "Our boat" to Equipments of "House". From an equipment's page, a space's own page, or a page of no space, it opens that space's Dashboard.
- Escape, or a click outside the menu, closes it.

## Default landing

`/` opens a space's Dashboard, and the address becomes `/s/<slug>/`. The space is:

- the last one used on this device, if it is still one of the account's spaces;
- otherwise the first one `GET /api/spaces` lists.

An account in no space gets [Create your first space](./spaces.md#create-your-first-space) instead. An open instance has one space, which `/` opens the same way.

When the list cannot be read, the last space used opens; with none remembered, the page says "Could not load your spaces. Try again."

## Global elements

- **Theme**: follows system preference by default; manual toggle in Settings.
- **Sign-in page** when the instance has accounts ([sign-in.md](./sign-in.md)); none on an open instance. No user menu: the account is in Settings.
- **Add buttons** are contextual to each screen, not in the global nav.

## URL structure

A space's pages live under `/s/<slug>/` ([spaces.md — Web addresses](../spaces.md#web-addresses)). Pages of no space keep their addresses.

| Path                                        | Screen                                 |
|---------------------------------------------|----------------------------------------|
| `/`                                         | Opens a space ([Default landing](#default-landing)) |
| `/s/:slug/`                                 | Dashboard                              |
| `/s/:slug/equipments`                       | Equipments list                        |
| `/s/:slug/equipments/:id`                   | Equipment detail (Tasks tab)           |
| `/s/:slug/equipments/:id/history`           | Equipment detail (History tab)         |
| `/s/:slug/equipments/:id/documents`         | Equipment detail (Documents tab)       |
| `/s/:slug/equipments/:id/info`              | Equipment detail (Info tab)            |
| `/s/:slug/equipments/:id/report`            | [Equipment report](./report.md) (print, no tab) |
| `/s/:slug/equipments/:id/edit`              | Edit equipment                         |
| `/s/:slug/equipments/:id/edit/hours`        | Update the hour-meter                  |
| `/s/:slug/equipments/:id/edit/hours/correct`| Correct the hour-meter                 |
| `/s/:slug/equipments/:id/delete`            | Delete equipment                       |
| `/s/:slug/history`                          | History                                |
| `/s/:slug/space`                            | [Space page](./spaces.md#space-page-sslugspace) |
| `/s/:slug/space/delete`                     | [Delete the space](./spaces.md#delete-page-sslugspacedelete) |
| `/settings`                                 | Settings                               |
| `/settings/password`                        | Change password                        |
| `/settings/second-factor`                   | [Second factor](./settings.md#second-factor-page) |
| `/sign-in`                                  | Sign-in (no navbar or tab bar)         |
| `/set-password#<token>`                     | Set-password (no navbar or tab bar)    |
| `/invite#<token>`                           | Invite (no navbar or tab bar)          |

### Addresses that name another space

- **An equipment's pages** (`/s/:slug/equipments/:id…`) load the equipment by id. When it is in another of the account's spaces, the page moves to the same page under that space's address. It also does this when the slug is old or not one of the account's. It replaces the address, so Back does not return to the wrong one.
- **Any other page** whose slug is not one of the account's spaces shows [Space not found](./spaces.md#space-not-found).

### Addresses from before v2.1.0

Bookmarks keep working. `/equipments`, `/history` and every `/equipments/:id…` page open the same page under `/s/<slug>/`. An equipment's pages use the equipment's space; the others use the space `/` would open. The old address is replaced.

## Layout sketch

```
+-----------------------------------------------------------------+
|  OpenMaintenance  Our boat ▾      Dashboard  Equipments  ...    |  <- desktop top navbar
+-----------------------------------------------------------------+
                  +----------------------+
                  | ✓ Our boat           |  <- the switcher's menu
                  |   House              |
                  |----------------------|
                  |   Space settings     |
                  |   + New space        |
                  +----------------------+
|                                                                 |
|                     < screen content >                          |
|                                                                 |
+-----------------------------------------------------------------+

Mobile:
+---------------------+
| Our boat ▾          |  <- the switcher, from two spaces on
+---------------------+
|                     |
|   < screen content >|
|                     |
+---------------------+
| 📊  📦  🕘  ⚙️       |  <- bottom tab bar
+---------------------+
```
