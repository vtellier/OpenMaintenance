# Shared spaces

How several people or households share one instance, each seeing only their own data. The plan is #225. This page covers the data and the API (#233); the screens, built in #234, are in [gui/spaces.md](./gui/spaces.md) and [gui/navigation.md](./gui/navigation.md). Why lists and creates name their space in the path, and rows by id do not, is [ADR 0008](./adr/0008-space-in-the-path-of-lists-and-creates.md).

## Spaces

- **Every equipment belongs to one space**, and so does everything that hangs off it: its tasks, its interventions, its documents and their photos. Each group also belongs to one space. Examples: "Our boat", "Brother's house".
- **A space has members**: accounts that see and change all its data. A person can be in several spaces.
- **Each member is an owner or not.**
  - Every member sees and changes all the space's data, sees who the members are, and can leave.
  - Owners also invite people into the space, change roles, remove members, rename the space and delete it. Owners are equals: an owner can demote or remove another owner.
- **A space always keeps an owner.** A change that would leave it none is refused with `409` and "A space needs at least one owner.": demoting or removing the last owner, or the last owner leaving. The check runs in the same transaction as the change. The admin removing that account is refused too ([Removing an account](#removing-an-account)).
- **Any account can create a space**, and becomes its owner. Accounts still come only from the server and from invites ([accounts.md](./accounts.md)), so only people already let in can create spaces.
- **Being an admin gives no access to a space.** The admin manages accounts, invites, backups and updates ([accounts.md](./accounts.md#admins-226)), and sees only the spaces they are a member of. Backups still hold every space.
- **A space has a name and a slug.** See [Name and slug](#name-and-slug).
- **A row never changes space.** No route moves an equipment or a group to another space. Tasks and interventions follow their equipment, which cannot move.
- **An account can be in no space**: one created by the admin's invite or by `account add`. It sees no data until it creates a space or joins one.

### Name and slug

- **The name** is what people read: "Our boat". It is trimmed and 1 to 100 characters long; an empty one is refused with "Name is required". Names need not be unique: two people can each have a "Boat".
- **The slug** names the space in every URL, in the browser and in the API: `our-boat`. The space's numeric id stays in the database: no URL and no answer shows it.
  - 2 to 40 characters: `a`–`z`, `0`–`9` and `-`, not at the start or the end.
  - Unique across the instance.
- **It is made from the name when the space is created**:
  - lower case, accents dropped ("Été" → `ete`), every run of other characters turned into one `-`, cut to 40 characters;
  - `space` when nothing or a single character is left, as for a name of emoji only, or "B";
  - when it is taken, `-2` is added, or `-3`, and so on.
- **Owners can change it.** One that breaks the rules is refused with `400` and the reason; a taken one with `409` and "This address is taken."
  - Renaming the space does not change its slug.
  - Old links to the space stop working: its old slug answers `404`, as any space the caller is not in. Links to a row by id keep working ([Web addresses](#web-addresses)).
  - A slug that is free again, after a change or a deletion, can be taken by another space.
- **What a slug tells**: creating a space or changing its slug shows whether another space uses that slug ("our-boat-2", "This address is taken"). Nothing else about that space.

### Drawing

A space has a **drawing**, shown in Home's header: `boat`, `car`, `house` or `none`. An owner chooses it when creating the space and on its page.

- **`none`** by default, for a new space and for those of before v3.0.0: the header is plain.
- It is decoration: nothing else depends on it.
- **On an open instance**, whose space cannot be edited, it is always `none`.

### Where the space is stored

- **Only equipments and groups carry a `space_id`.** A task's space is its equipment's. An intervention's space is its equipment's. A document's and a photo's are those of the equipment, the task or the intervention they belong to. There is one source of truth, so nothing has to be kept in step when an intervention moves to another equipment (a task never moves, #85).
- **Every intervention has an `equipment_id`.** Those saved before schema 3 had none; the [upgrade](#upgrade-schema-13) takes it from their task.

## Open instance

An [open instance](./accounts.md#open-instance-or-sign-in) has no account, so nobody to be an owner or a member.

- **Its data is in one space**, which anyone who reaches the instance uses, as before.
- **That space cannot be renamed, deleted or shared, and no other can be created.** Those routes answer `401`, like Change password: there is no account to act as.
- **Creating an account makes it the owner of every space with no owner.** Only an open instance's space has none, since a space keeps an owner once it has one. So the first account created, with `account add`, becomes the owner of the open instance's data.

## Access

The **caller's spaces** are the spaces the signed-in account is a member of. On an open instance, they are the one space.

### Lists and creates name the space

The routes that list or create rows take the space in their path:

| Route | Replaces |
|---|---|
| `GET`, `POST /api/spaces/{slug}/equipments` | `GET`, `POST /api/equipments` |
| `GET`, `POST /api/spaces/{slug}/groups` | `GET`, `POST /api/groups` |
| `GET`, `POST /api/spaces/{slug}/tasks` | `GET`, `POST /api/tasks` |
| `GET`, `POST /api/spaces/{slug}/interventions` | `GET`, `POST /api/interventions` |
| `POST /api/spaces/{slug}/interventions/batch`, `…/interventions/undo` | new in v3.0.0 ([data-model.md](./data-model.md#logging-several-jobs)) |
| `POST /api/spaces/{slug}/tasks/batch` | new in v3.4.0 ([data-model.md](./data-model.md#several-tasks-at-once)) |
| `GET /api/spaces/{slug}/search` | new in v3.0.0 ([gui/search.md](./gui/search.md#api)) |

- **A slug that is not one of the caller's spaces** answers `404 {"error": "Space not found", "code": "space_not_found"}`, whether such a space exists or not.
- **A list returns only that space's rows.** The photo counts of the tasks and of the interventions count only that space's photos.
- **A create puts the row in that space.** A `space` in the body is ignored.
- **The routes they replace are removed.**

### Rows by id

The routes that name a row by id keep their path: `/api/equipments/{id}` with its hours, photos, documents and tasks; `/api/groups/{id}`; `/api/tasks/{id}` with its set-aside, its interventions and its photos; `/api/interventions/{id}` with its photos.

- **A row outside the caller's spaces answers `404`**, with the same body as a row that does not exist ("Equipment not found", "Task not found"…), so nothing tells the two apart. Never `403`.
- **The check is the row's space**:
  - for an equipment or a group, its own;
  - for a task or an intervention, its equipment's;
  - for a document or a photo, its equipment's, its task's or its intervention's.
- **A row in another of the caller's spaces works**: the [current space](../CONTEXT.md) in the app plays no part here. An equipment or a group carries its space's slug as `space`, so the app can switch to it.
- **`GET /api/equipments/{id}/tasks` and `GET /api/tasks/{id}/interventions`** answer `404` when their equipment or task does not exist or is outside the caller's spaces.

### References between rows

A body that names another row must name one in the same space. A row in another space, even one of the caller's, is refused with the same `400` as a row that does not exist, and nothing is stored:

| Field | Routes | Must be in | Refused with |
|---|---|---|---|
| An equipment's `group_id` | create, update | the equipment's space | "Group not found" |
| A task's `equipment_id` | create, update | on create, the space in the path; on update, it must stay the task's own equipment | "equipment not found"; on update, another equipment of the space is refused with "a task cannot move to another equipment" ([data-model.md](./data-model.md#task)) |
| An intervention's `task_id` | create, update | on create, the space in the path; on update, the intervention's space | "task not found" |
| An exceptional intervention's `equipment_id` | create, update | on create, the space in the path; on update, the intervention's space | "equipment not found" |

The checks run before anything is written. Saving an intervention also raises its equipment's hour-meter, clears its task's expiry date and moves its photos: a missed check would write into another space.

### Group names

Unique within a space, ignoring case ([data-model.md](./data-model.md#group)). Two spaces can each have a group called "Winches".

## Managing spaces

| Route | Who | What it does |
|---|---|---|
| `GET /api/spaces` | any account | `200` with the caller's spaces, by name: `slug`, `name`, `drawing`, `role` (`owner` or `member`). On an open instance: the one space, with `role: null`. |
| `POST /api/spaces` | any account | `{name, drawing}`: creates a space, the caller its owner, with a slug made from the name: `201 {slug, name, drawing, role}`. `drawing` is optional; an unknown one is refused with `400`. |
| `PUT /api/spaces/{slug}` | owners | `{name, slug, drawing}`: changes its name, its slug and its drawing: `200 {slug, name, drawing, role}`. Without `drawing`, it keeps its own. `400` for a slug that breaks the rules; `409` for a taken one. |
| `DELETE /api/spaces/{slug}` | owners | Deletes it with all its data: `204`. |
| `GET /api/spaces/{slug}/members` | members | `200` with each member, owners first, then by username: `username`, `role`. |
| `PUT /api/spaces/{slug}/members/{username}` | owners | `{role}`, `owner` or `member`: `204`. `409` for the last owner. |
| `DELETE /api/spaces/{slug}/members/{username}` | owners, or a member for themselves | Removes the member, or leaves: `204`. `409` for the last owner. |
| `GET /api/spaces/{slug}/invites` | owners | `200` with the pending invites into the space: `id`, `created_by` (a username), `created_at`, `expires_at`. |
| `POST /api/spaces/{slug}/invites` | owners | `201 {id, token, expires_at}`. |

- **A slug that is not one of the caller's spaces** answers `404 {"error": "Space not found", "code": "space_not_found"}`.
- **A member who is not an owner** gets `403 {"error": "owners only", "code": "owners_only"}` on the owners' routes: they already know the space exists.
- **A username that is unknown, or not in the space,** answers `404`.
- **On an open instance**, every route here but `GET /api/spaces` answers `401`.
- **A change takes effect on the next request.** A removed member loses access at once, on every device. The space also leaves their [access tokens](./mcp.md#what-a-token-reaches) for good.

### Deleting a space

- **In one transaction**, it deletes:
  - the space's equipments, with their tasks, interventions, documents and photos, as deleting an equipment does ([file-storage.md](./file-storage.md#entity-deletion-cascade));
  - its groups, its memberships and its pending invites;
  - its place in [access tokens](./mcp.md#what-a-token-reaches).

  The files are removed once the transaction is committed.
- **No account is deleted**, even one left in no space.

## Invites into a space

An owner invites someone with a link, as the admin does ([accounts.md](./accounts.md#invite-links)): `<address>/invite#<token>`. It is valid for 7 days, and once; only a hash of the token is stored.

- **Someone with no account** opens it, chooses a username and a password, and gets an account in the space. The account is not an admin. The rules and answers of the admin's invite apply.
- **Someone signed in** joins with the account they have, without signing out.
- **A new member is never an owner.** An owner can then make them one.
- **Owners see the space's pending invites**, who created each and when it expires. Any owner can cancel one.
- **An invite works only while the account that created it is an owner of the space.** Once its creator leaves, is removed or stops being an owner, the invite stops working and leaves the list.
- **The admin's invites are unchanged**: they create an account in no space. An admin who owns a space invites into it as any owner does.

| Route | Who | What it does |
|---|---|---|
| `POST /api/invite/lookup` | public | `{token}`: `200 {}` for an admin's invite; `200 {"space_name": "Our boat"}` for an invite into a space; `404` when the invite is not valid. |
| `POST /api/invite` | public | As for the admin's invite. An invite into a space also makes the new account a member of it. |
| `POST /api/invite/join` | signed in | `{token}`, an invite into a space: makes the account a member, `200 {slug, name, role}`, so the app can open the space. `404` when the invite is not valid, or is the admin's (it creates an account: sign out to use it). `409` with `"code": "already_member"` and the space's `slug` when the account is already in the space; the invite stays valid. Invalid tokens count as for the lookup ([accounts.md](./accounts.md#set-password-links)). |
| `DELETE /api/invites/{id}` | the admin, or an owner | Cancels an invite: `204`. The admin's invites, by an admin, as today. An invite into a space, by an owner of that space: `404` for anyone outside the space, the admin included, `403 {"error": "owners only", "code": "owners_only"}` for a member who is not an owner. The admin's invites, for an account that is not an admin: `404`, as for an invite that does not exist, so nothing tells the two apart. `401` on an open instance. |

## Removing an account

The admin's Remove ([accounts.md](./accounts.md#managing-accounts)):

- **ends the account's memberships.** The spaces and their data stay with their other members.
- **is refused with `409` and "This account is the last owner of a space."** while that is so. It goes through once each such space has another owner or is deleted. Only the account itself can do either, as the admin is not in the space.

## Upgrade (schema 13)

The upgrade asks nothing of the operator. One migration:

- **Puts all the existing data in one space** named "My space", slug `my-space`: every equipment and every group. Its owners can rename it and change its slug.
- **Makes every admin an owner of it, and every other account a member.** On an open instance it has no member until the first account is created ([Open instance](#open-instance)).
- **Points the admins' pending invites at it.** In v2.0.0 an invite gave access to all the data; now it gives access to this space. Their creators are owners, so the invites keep working. **Deletes the other pending invites**, whose creator was removed or is no longer an admin: an invite into a space works only while its creator is an owner.
- **Gives each intervention with no `equipment_id`** (saved before schema 3), or whose equipment was deleted, its task's equipment.
- **Deletes the tasks and interventions that reach no equipment**, with their photo rows, and the document rows of equipments that no longer exist. They belong to no space, and no route could reach them. The API could create them until #239; the UI never did. The startup backup, taken before migrating, keeps them. Their files stay in `files/`.

A new database starts with that one space, empty and with no member.

## Data

Schema version 13 adds two tables:

| Table | Columns |
|---|---|
| `spaces` | `id`, `slug` (unique), `name`, `created_at`, `updated_at` |
| `memberships` | `space_id`, `account_id`, `role` (`owner` or `member`), `created_at`; one row per space and account |

It also adds three columns:

- `equipments.space_id` and `groups.space_id`, set on every row and indexed. The API shows the space's slug instead, as `space`;
- `invites.space_id`, the space an invite is into: null for the admin's invites.

Rows point at a space by its id, never by its slug, so changing a slug touches one row.

**Foreign keys are not enforced** ([accounts.md](./accounts.md#data)). The code deletes a space's rows with the space, and an account's memberships with the account. The database will not catch a reference across spaces either: every check above is in code.

## Web addresses

The browser's addresses name the current space under the prefix `/s/`. The screens that use them are in [gui/navigation.md](./gui/navigation.md).

- **A space's pages** live under `/s/<slug>/`: `/s/our-boat/` is its Home, `/s/our-boat/equipments/12` one of its equipments. The prefix keeps slugs from ever clashing with the app's other pages.
- **Pages that belong to no space** keep their addresses: sign-in, invite and set-password pages, and the parts of Settings that are about the device, the account or the instance.
- **`/`** opens the last space used on this device, or the first the account is in. An account in no space gets "Create your first space".
- **Addresses from before v2.1.0** (`/equipments/12`, `/history`) open the same page under `/s/<slug>/` ([gui/navigation.md](./gui/navigation.md#addresses-from-before-v210)).
- **A link to a row by id survives a slug change.** When `/s/<old-slug>/equipments/12` names a slug that is not one of the caller's, the app loads equipment 12 by id: if the caller can reach it, the app moves to its space's current address. A space's own pages (Dashboard, lists) have no row to follow: their old links stop working.

## The web UI

The web UI follows these rules (#234): every space page lives under `/s/<slug>/`, the switcher and Settings → Spaces lead between spaces, the space page holds a space's name, address, members and invites, and an account in no space gets "Create your first space". See [gui/spaces.md](./gui/spaces.md) and [gui/navigation.md](./gui/navigation.md).

## Not in phase 2

- Moving an equipment to another space.
- Seeing or managing other people's spaces from the Instance section.
- Quotas per space (#235).
