# Navigation & App Shell

## Main sections

Three sections show the data of the [current space](../../CONTEXT.md#spaces) ([spaces.md](../spaces.md)), two actions are reachable from every page, and Settings holds the rest:

1. **Home**: what to do next and what is coming ([dashboard.md](./dashboard.md)).
2. **Equipment**: the list, and each one's page ([equipments.md](./equipments.md)).
3. **History**: what was done ([history.md](./history.md)).
4. **Log work**, an action ([interventions.md](./interventions.md)).
5. **Search**, an action ([search.md](./search.md)).
6. **Settings**: spaces, account, theme and so on ([settings.md](./settings.md)).

A space's own page (name, address, members, invites) is not a section. It opens from the switcher and from Settings ([spaces.md](./spaces.md#space-page-sslugspace)).

## Navigation pattern (responsive)

The switch is on the viewport's width: **1024 px and wider** shows the top bar, narrower viewports (phones, tablets in portrait) the bottom tabs.

- **Top bar**, on the header's color: Home, Equipment, History, Settings, then the search box, then the **Log work** button. On a computer, the bar's first item moves 14 px to the left, its own inner padding, so that its text starts where the page's content starts; its background when active then extends past the margin. With two spaces or more, the [switcher](#the-space-switcher) comes first and nothing moves: it has a visible frame, whose edge is already on the page's margin.
- **Bottom tabs**: Home, Equipment, **Log work** in the middle, highlighted, History, Search. Each has an icon and a label. They stay at the bottom of the screen, above the phone's own bar. **Settings** is the gear at the top right of Home.
- **The current section is highlighted**: Equipment on an equipment, a task and a report; History on past work; Home on the Can't do yet page.
- **Log work hides the tabs** while it is open, on a phone, so its own button has the place. Back leaves it.

Home, Equipment, Log work, History and Search link to the current space's pages. On a page of no space (Settings, Change password, Second factor), the current space is the last one used on this device while it is still the account's, otherwise the first listed ([Default landing](#default-landing)).

### Pages below a section

Task, equipment, past work, Can't do yet and report have a top bar with **Back** and the name of where it leads. Back returns to the page the user came from when it was in the app, at the same scroll position, otherwise to the page above it: a task's equipment, the Equipment list, History, Home.

## The space switcher

Shown only to an account in two spaces or more. An account in one space has none: Settings is where it creates a second space or invites people ([settings.md — Spaces](./settings.md#spaces)). An open instance has none either.

- **It reads** the current space's name and ▾. On a phone it is the title of Home's header; the other pages do not show it.
- **Its menu**:
  - the account's spaces, by name, the current one with ✓. Two spaces with the same name show their address after it, in grey: "Boat · boat-2";
  - **Space settings**: the current space's [page](./spaces.md#space-page-sslugspace);
  - **+ New space**: the [New space dialog](./spaces.md#new-space).
- **Picking another space** opens the same section in it: from Equipment of "Our boat" to Equipment of "House". From a page about one thing (an equipment, a task, past work), a space's own page, or a page of no space, it opens that space's Home.
- Escape, or a click outside the menu, closes it.

## Default landing

`/` opens a space's Home, and the address becomes `/s/<slug>/`. The space is:

- the last one used on this device, if it is still one of the account's spaces;
- otherwise the first one `GET /api/spaces` lists.

An account in no space gets [Create your first space](./spaces.md#create-your-first-space) instead. An open instance has one space, which `/` opens the same way.

When the list cannot be read, the last space used opens; with none remembered, the page says "Could not load your spaces. Try again."

## Global elements

- **Theme**: follows system preference by default; manual toggle in Settings.
- **Sign-in page** when the instance has accounts ([sign-in.md](./sign-in.md)); none on an open instance. No user menu: the account is in Settings.
- **Add buttons** belong to each screen. Only **Log work** is in the navigation, as the most frequent action.
- **The tour** of the main features plays on the first visit of Home ([dashboard.md](./dashboard.md#tour)).

## URL structure

A space's pages live under `/s/<slug>/` ([spaces.md — Web addresses](../spaces.md#web-addresses)). Pages of no space keep their addresses.

| Path                                        | Screen                                 |
|---------------------------------------------|----------------------------------------|
| `/`                                         | Opens a space ([Default landing](#default-landing)) |
| `/s/:slug/`                                 | [Home](./dashboard.md)                 |
| `/s/:slug/equipments`                       | [Equipment list](./equipments.md)      |
| `/s/:slug/equipments/:id`                   | [Equipment page](./equipments.md#equipment-page) |
| `/s/:slug/equipments/:id/history`, `/documents`, `/info` | The equipment page, at that part (tabs of before v3.0.0) |
| `/s/:slug/tasks/:id`                        | [Task page](./tasks.md#task-page)      |
| `/s/:slug/set-aside`                        | [Can't do yet](./tasks.md#cant-do-yet-page) |
| `/s/:slug/log`                              | [Log work](./interventions.md)         |
| `/s/:slug/search`                           | [Search](./search.md)                  |
| `/s/:slug/equipments/:id/report`            | [Equipment report](./report.md) (print, no tab) |
| `/s/:slug/equipments/:id/edit`              | Edit equipment                         |
| `/s/:slug/equipments/:id/edit/hours`        | Update the hour-meter                  |
| `/s/:slug/equipments/:id/edit/hours/correct`| Correct the hour-meter                 |
| `/s/:slug/equipments/:id/delete`            | Delete equipment                       |
| `/s/:slug/history`                          | [History](./history.md)                |
| `/s/:slug/history/:id`                      | [Past work](./history.md#past-work-page) |
| `/s/:slug/space`                            | [Space page](./spaces.md#space-page-sslugspace) |
| `/s/:slug/space/delete`                     | [Delete the space](./spaces.md#delete-page-sslugspacedelete) |
| `/settings`                                 | Settings                               |
| `/settings/password`                        | Change password                        |
| `/settings/second-factor`                   | [Second factor](./settings.md#second-factor-page) |
| `/settings/agents`                          | [AI agents](./settings.md#ai-agents-page) |
| `/sign-in`                                  | Sign-in (no navbar or tab bar)         |
| `/set-password#<token>`                     | Set-password (no navbar or tab bar)    |
| `/invite#<token>`                           | Invite (no navbar or tab bar)          |

### Addresses that name another space

- **The pages of an equipment, a task or past work** load it by id. When it is in another of the account's spaces, the page moves to the same page under that space's address. It also does this when the slug is old or not one of the account's. It replaces the address, so Back does not return to the wrong one.
- **Any other page** whose slug is not one of the account's spaces shows [Space not found](./spaces.md#space-not-found).

### Addresses from before v2.1.0

Bookmarks keep working. `/equipments`, `/history` and every `/equipments/:id…` page open the same page under `/s/<slug>/`. An equipment's pages use the equipment's space; the others use the space `/` would open. The old address is replaced.

## Layout sketch

```
Computer
+----------------------------------------------------------------------+
| Our boat ▾  Home  Equipment  History  Settings [ Search... ] [Log work]|
|                                                                      |
| Our boat                                               (drawing)     |
| Thursday 24 December                                                 |
+----------------------------------------------------------------------+
|                         < screen content >                           |
+----------------------------------------------------------------------+

Phone, on Home
+-----------------------------+
| Our boat ▾              [⚙] |
| Thursday 24 December        |
|                   (drawing) |
+-----------------------------+
|     < screen content >      |
+-----------------------------+
| Home  Equip.  (+)  Hist. Search |
+-----------------------------+
```
