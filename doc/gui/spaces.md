# Spaces

The screens of [shared spaces](../spaces.md): creating a space, the space's page (name, address, members, invites, leaving, deleting), and what an account in no space sees. Elsewhere:

- the switcher: [navigation.md](./navigation.md#the-space-switcher);
- the Spaces section of Settings: [settings.md](./settings.md#spaces);
- joining with an invite: [sign-in.md](./sign-in.md#invite-page-invitetoken).

None of these screens exist on an open instance. Its one space cannot be renamed, shared or deleted, and no other can be created ([spaces.md — Open instance](../spaces.md#open-instance)). There, `/s/<slug>/space` and its delete page show the Not Found page.

The screens say "address", never "slug".

## New space

A dialog, opened from the switcher's **+ New space** and from the Spaces section of Settings.

- **Name**: 1 to 100 characters, with the placeholder "Our boat".
- **Drawing**: Boat, Car, House or None (the default), each shown small. It is in [Create your first space](#create-your-first-space) too.
- **Create** (disabled while the name is empty) sends `POST /api/spaces`. The server makes the address from the name.
- **`201`**: the new space's Home opens (`/s/<slug>/`), empty. Its creator is its owner.
- **`400`**: its reason, under the field.
- **Cancel** creates nothing.

## Create your first space

What `/` shows an account in no space: one created by the admin's invite or by `account add`, or one that left or deleted its last space.

```
+------------------------------------------------------+
|  Welcome, bob.                                       |
|                                                      |
|  You are not in any space yet. A space holds         |
|  equipments and their maintenance, shared with the   |
|  people you invite.                                  |
|                                                      |
|  Name  [ Our boat                 ]  [ Create space ]|
|                                                      |
|  To join someone else's space, ask one of its owners |
|  for an invite link.                                 |
+------------------------------------------------------+
```

- **It shows inside the app's navigation.** Home, Equipment, Log work, History and Search lead to `/`, as there is no space to show. Settings works as everywhere, so an admin keeps the Instance section.
- **Create space** works as the New space dialog's **Create**.

## Space page (`/s/<slug>/space`)

Opened from the switcher's **Space settings**, and from a space in the Spaces section of Settings. Every member sees it; what they can change depends on their role. The navigation highlights Settings.

- **← Back** returns to the page it was opened from, or to Settings when it was opened from a link, another site, the sign-in page, or the space's own pages.
- **The page loads** the space (`GET /api/spaces`), its members, and, for an owner, its pending invites.

### Name and address

**An owner** edits them:

- **Name**: prefilled, 1 to 100 characters.
- **Address**: `<this address>/s/`, then a field prefilled with the slug, and a hint: "2 to 40 characters: a–z, 0–9 and -, not at the start or the end." The browser checks these rules before sending; the server checks them again.
- **Drawing**: Boat, Car, House or None ([spaces.md](../spaces.md#drawing)).
- **A warning** shows while the address differs from the saved one: "Links to this space's pages will stop working. Links to an equipment keep working."
- **Save** (enabled once something changed) sends `PUT /api/spaces/{slug}`, with the name, the address and the drawing.

  | Answer | What happens |
  |---|---|
  | `200` | "Saved." The page moves to the new address, replacing the old one. The switcher shows the new name. If this space is the last one used on this device, the device records its new address. |
  | `400` | Its reason, under its field. |
  | `409` | "This address is taken." under the address. |
  | `403` | The page reloads as a member sees it: the account is no longer an owner. |
  | `404` | [Space not found](#space-not-found): the space was deleted, or the account removed from it. |

**A member** sees the name and the address as text.

### Members

Every member sees the list (`GET /api/spaces/{slug}/members`): owners first, then by username. Each row shows the username and "owner" or "member", plus "(you)" on the account's own row.

An owner has a menu (⋯) on every row, their own included:

- **Make owner**, on a member: a confirmation, "Make bob an owner of Our boat? An owner invites and removes people, changes roles, renames the space and deletes it." Then `PUT /api/spaces/{slug}/members/bob` with `{"role": "owner"}`.
- **Make member**, on another owner: applied at once, no confirmation.
- **Make member**, on their own row: a confirmation, "Stop being an owner of Our boat? You will no longer invite people, change roles, rename or delete the space. Another owner can make you one again." On success, the page reloads as a member sees it.
- **Remove**, on another row: a confirmation, "Remove bob from Our boat? bob loses access to its data at once, on every device. The data stays.", with **Remove** in the danger style. Then `DELETE /api/spaces/{slug}/members/bob`.
- **Their own row has no Remove**: [Leave the space](#leave-the-space) does that.
- **The last owner**: the `409` message "A space needs at least one owner." is shown under the list.
- **Other refusals**: a `403` says "Only an owner can do this."; a `404` "This account is no longer in the space." Both show under the list, which reloads.

### Invites

An owner only. As the admin's invites ([settings.md — Invites](./settings.md#invites)), into this space:

- **Create invite** sends `POST /api/spaces/{slug}/invites`. A dialog shows the link (`<this address>/invite#<token>`), a **Copy** button, and "Valid for 7 days, once. Anyone with this link can join Our boat, with their account or a new one."
- **Create invite** answers `403` "Only an owner can do this." and `404` "This space does not exist, or you are not a member of it."
- **Pending invites** (`GET /api/spaces/{slug}/invites`) show who created each, when, and when it expires (relative date), each with **Cancel** (`DELETE /api/invites/{id}`), no confirmation. "No pending invites." when the list is empty.
- **An invite whose creator is no longer an owner** does not work, and the list leaves it out ([spaces.md — Invites into a space](../spaces.md#invites-into-a-space)).
- The token is shown only in the dialog, once: the server keeps only its hash.

### Leave the space

Every member, owners included. **Leave Our boat** asks first: "Leave Our boat? You lose access to its data. An owner can invite you back.", with **Leave** in the danger style. Then `DELETE /api/spaces/{slug}/members/<own username>`.

| Answer | What happens |
|---|---|
| `204` | `/` opens: another space, or [Create your first space](#create-your-first-space). |
| `409` | Under the members list: "You are the last owner. Make someone else an owner first, or delete the space." |
| `404` | [Space not found](#space-not-found): this address names none of the account's spaces (deleted, or its address changed). Never shown as done. |

### Delete the space

An owner only. **Delete Our boat**, in the danger style, at the bottom of the page, opens the delete page.

## Delete page (`/s/<slug>/space/delete`)

An owner only: a member who opens it gets the space page instead.

```
+------------------------------------------------------+
|  Delete Our boat?                                    |
|                                                      |
|  This deletes 12 equipment, 48 tasks,                |
|  230 jobs and 85 photos, with the                    |
|  equipment's documents. Its 3 members lose access;   |
|  their accounts stay. This cannot be undone.         |
|                                                      |
|  Type Our boat to confirm                            |
|  [                                ]                  |
|                                                      |
|  [ Cancel ]                     [ Delete space ]     |
+------------------------------------------------------+
```

- **The counts** come from the space's lists: equipments (decommissioned included), tasks, interventions, and the photos: the sum of the tasks' photo counts and of the interventions' photo counts. A count of zero is left out; a space with no equipment reads "The space is empty."
- **Delete space** is in the danger style. It is enabled once the field holds the space's name exactly, ignoring spaces at either end.
- **While it runs**, the button is disabled and reads "Deleting…": a space with many files can take a while.
- **`204`**: `/` opens: another space, or [Create your first space](#create-your-first-space).
- **`403`**: "Only an owner can do this."; **`404`**: [Space not found](#space-not-found): this address names none of the account's spaces (deleted, or its address changed). It is never shown as done.
- **Cancel** returns to the space page.

## Space not found

Any page under `/s/<slug>/` whose slug is not one of the account's spaces, except an equipment's pages, which follow the equipment ([navigation.md](./navigation.md#addresses-that-name-another-space)):

- "Space not found."
- "This space does not exist, or you are not a member of it."
- **Go to my spaces**, which opens `/`.

## Remembered on this device

- **The last space used** (`openmaintenance.lastSpace`): the slug of the last space whose page opened. Signing out forgets it. `/` opens it ([navigation.md](./navigation.md#default-landing)). The app ignores a slug that is no longer one of the account's spaces, and replaces it at the next space page.
- **The Equipments list's collapsed groups and "Show out of service"** stay one setting each, for all spaces. Group ids are unique across the instance, so two spaces' collapsed groups never clash. A setting per space would be lost each time its address changed.

## Layout sketch: the space page, for an owner

```
+------------------------------------------------------+
|  ← Back                                              |
|  Our boat                                            |
+------------------------------------------------------+
|  Name     [ Our boat                       ]         |
|  Address  https://maint.example/s/[ our-boat     ]   |
|           2 to 40 characters: a–z, 0–9 and -, ...    |
|                                         [ Save ]     |
|                                                      |
|  Members                                             |
|    alice   owner   (you)                          ⋯  |
|    bob     owner                                  ⋯  |
|    carol   member                                 ⋯  |
|                                                      |
|  Invites                          [ Create invite ]  |
|    by alice   expires in 6 days        [ Cancel ]    |
|                                                      |
|  [ Leave Our boat ]                                  |
|  [ Delete Our boat ]                       (danger)  |
+------------------------------------------------------+
```
