# Data Model

The domain has three core entities and one optional concept (hour-meter) tied to Equipment. A fourth entity, the [Group](#group), only organises the Equipments list.

Every equipment and every group belongs to a [space](./spaces.md); tasks, interventions and attachments belong to their equipment's. A reference from one row to another (a task's equipment, an equipment's group…) never crosses spaces ([spaces.md](./spaces.md#references-between-rows)).

## Equipment

A component of the maintained system (e.g. "Main Engine", "Family Car", "House HVAC").

| Field             | Type      | Required | Notes                                                   |
|-------------------|-----------|----------|---------------------------------------------------------|
| `id`              | int       | yes      | Auto-generated                                          |
| `name`            | string    | yes      | e.g. "Main Engine". Trimmed; an empty one is rejected with "Name is required". |
| `description`     | string    | no       | Optional free text                                      |
| `commissioned_at` | date      | no       | Date the equipment was put into service (`YYYY-MM-DD`). Used as the date baseline for tasks that have never been performed — see [Derived: "due" status](#derived-due-status). |
| `decommissioned_at` | date    | no       | Date the equipment left service (`YYYY-MM-DD`), the counterpart of `commissioned_at`. Absent (null) while it is in service. See [Decommissioning](#decommissioning). |
| `tracks_hours`    | boolean   | yes      | Whether this equipment uses an hour-meter (default: false) |
| `hours`           | number    | no       | Current hour-meter value: the reading of the counter in use now, as read (see [Hour-meter replacement](#hour-meter-replacement)). Only relevant if `tracks_hours` is true. Absent while no reading has been entered: the app never invents one, and the equipment is [incomplete](#incomplete). |
| `hours_total`     | number    | no       | Computed, read-only: the [total hours](#total-hours) at `hours`. Present whenever `hours` is; equal to it when the equipment has no hour-meter replacement. |
| `hours_updated_at`| timestamp | no       | Timestamp of the last hour-meter update. Only relevant if `tracks_hours` is true. |
| `icon`            | string    | yes      | A single emoji used as the equipment's marker. Defaults to `🔧`; always has a value. |
| `group_id`        | int       | no       | FK to [Group](#group). The group the equipment belongs to; absent (null) when it belongs to none. |
| `space_id`        | int       | yes      | FK to the [space](./spaces.md) the equipment belongs to. Set at creation from the route's path; never changes. The API shows the space's slug instead, as `space`. |
| `photo`           | object    | computed | The equipment's main photo, a [`File`](./file-storage.md#file-object); absent when it has none, even if it has other photos. See [Visual identity](#visual-identity-icon). |
| `missing`         | list      | computed | The values only the user can give that the equipment lacks: `hours_reading`; absent when it lacks nothing. Never stored. See [Incomplete](#incomplete). |
| `created_at`      | timestamp | yes      | Auto                                                    |
| `updated_at`      | timestamp | yes      | Auto                                                    |

### Visual identity (icon)

An equipment is recognised by its **main photo**, wherever it is shown. It is one of the equipment's own photos, or none: an equipment can have photos and no main photo. Photos are added, chosen, ordered and deleted on their own, never through the create or edit request ([file-storage.md](./file-storage.md#equipment-photos)).

Without a main photo, its **`icon`** stands in: a single emoji (default `🔧`), mandatory, so an equipment always has a picture. It is chosen in the create and edit forms, from a searchable, categorized picker of all emojis (no text field), with a Reset to 🔧. The picker's emoji data is bundled locally so it works offline.

### Group membership

An equipment belongs to **at most one** [group](#group), or to none.

- `group_id` is set from the equipment's create and edit requests, like the other metadata. An edit replaces it: an edit that sends no `group_id` (or `null`) leaves the equipment in **no group**, just as an edit without `description` clears the description. A client that changes one field sends the current `group_id` back.
- A `group_id` that names no existing group, or a group of another space, is rejected with the reason "Group not found", and nothing is stored.
- Changing the group never touches the equipment's tasks, interventions, files or hour-meter.

### Decommissioning

An equipment leaves service (sold, removed, replaced) by being **decommissioned**: it records the date it left service, `decommissioned_at`. An equipment with no `decommissioned_at` is **in service**. See [ADR 0003](./adr/0003-decommissioned-equipment.md).

- `decommissioned_at` is set from the equipment's create and edit requests, like the other metadata. An edit replaces it: an edit that sends no `decommissioned_at` (or `null`, or `""`) puts the equipment **back in service**. A client that changes one field sends the current `decommissioned_at` back.
- A decommissioned equipment **keeps everything**: its tasks, interventions, documents, photos, hour-meter reading and [group](#group-membership). Decommissioning or putting it back in service changes none of them.
- Its tasks are **never due**, and it is never [incomplete](#incomplete) (see [Derived: "due" status](#derived-due-status)). Putting it back in service brings their due status back, computed from the history as usual.
- Interventions can still be logged and edited on it, at any date: there is **no rule on the intervention date** against `decommissioned_at`.

Rules on the date, checked on create and edit; a refused request stores nothing:

| The date… | Reason |
|-----------|--------|
| is not a `YYYY-MM-DD` date | "Decommissioning date must be a YYYY-MM-DD date" |
| is in the future | "Decommissioning date cannot be in the future" |
| is before `commissioned_at`, when there is one | "Decommissioning date cannot be before the commissioning date" |

- **The future** is after today in the **earliest timezone on Earth (UTC+14)**. The API does not know the user's timezone, so it only refuses a date that is in the future everywhere; it never refuses the user's today. The edit form also refuses a date after today in the user's timezone.
- The **same day** as `commissioned_at` is allowed. The rule also applies when an edit changes `commissioned_at` to a date after the `decommissioned_at` it sends.

### Hour-meter behavior

- The hour-meter is **manually updated by the user**. The app does not infer hours from time.
- It is only visible/editable when `tracks_hours` is true.
- It can be updated:
  - When logging an intervention (current hours captured at that moment).
  - Independently, from the equipment page and from Home.
- **It starts empty when the user does not give a value.** The create form and the form that turns the hour-meter on prefill no `0`: an equipment that tracks hours with no reading is [incomplete](#incomplete) until the user enters one. `0` is a reading like any other, and the user must type it.
- If `tracks_hours` is false, hour-based task intervals cannot be set on this equipment's tasks. A task that had one when tracking was turned off keeps it, hidden (see the [Task](#task) rules).
- Its counter can be replaced or reset, which is recorded as an [hour-meter replacement](#hour-meter-replacement).

#### What changes the reading

The reading (`hours`) and its freshness (`hours_updated_at`) change only through the paths below. On screen, "Update hours" is **Update** or **Enter the reading**, and "Correct reading" is **Correct the reading**. **None of them lowers the reading, except "Correct reading"** and undoing a log just made, which puts back the reading it raised: the meter cannot go backwards, and a reading is never lowered silently.

**A reading is never negative.** Every value entered on these paths (the initial reading, "Update hours", an intervention's `hours_at`) must be `0` or more; a negative value is rejected with the reason "Hours cannot be negative" and nothing is stored. A negative value is refused even where it would be ignored: an equipment `hours` sent when creating an equipment without an hour-meter, or with an edit that does not turn the hour-meter on, and an intervention's `hours_at` on an equipment that does not track hours.

| Path | Reading (`hours`) | Freshness (`hours_updated_at`) |
|------|-------------------|--------------------------------|
| Create an equipment with `tracks_hours` on | Set to the initial value entered (none entered: no reading yet) | "now" when a value is entered |
| Turn `tracks_hours` on for an existing equipment | Set to the initial value entered. It must be **greater than or equal to** any reading kept from an earlier tracking period; a lower value is rejected | "now" when a value is entered |
| Turn `tracks_hours` off | Unchanged: kept, hidden while tracking is off | Unchanged |
| Edit metadata (name, description, commissioning or decommissioning date, icon) | Unchanged: an hours value sent with the edit is ignored (a negative one is still rejected) | Unchanged |
| **"Update hours"**, for one equipment or for all the old readings from Home | Set to the value submitted, which must be **greater than or equal to** the current one; a lower value is rejected | "now", even when the value is unchanged |
| Log or edit an intervention with `hours_at` | Raised to `hours_at` only when the intervention is in the current [counter period](#counter-periods) and `hours_at` is **strictly greater** than the current reading | "now" only when the reading is raised |
| Log or edit an [hour-meter replacement](#hour-meter-replacement) | Unchanged. The page then asks whether the reading was taken on the new counter, and sets it to the new counter's first reading through "Correct reading" when it was not (see [Which counter the reading is on](#which-counter-the-reading-is-on)) | Unchanged |
| Delete an intervention, or edit it to a lower `hours_at` (or none) | Unchanged. When the reading may have come from that intervention, the user is asked whether to keep or correct it (see [Reading in doubt](#reading-in-doubt)) | Unchanged |
| **"Correct reading"** | Set to the value the user confirms, **lower included** | "now" |
| **Undo** of [jobs just logged](#logging-several-jobs) | Back to what it was before them, when they raised it and nothing changed it since | Back to what it was |

- An intervention's `hours_at` on an equipment that does not track hours leaves the hour-meter untouched.
- **Only readings of the counter in use now are compared with the reading.** The equipment's `hours` belongs to the last [counter period](#counter-periods). An intervention dated in an earlier counter period, and a replacement's own `hours_at` (the old counter's last reading), never raise the reading, whatever their value. "Update hours" and the initial reading compare as before: they are all on the counter in use now.
- Deleting or editing an intervention still recomputes task due dates and hours baselines from the remaining history; only the equipment's reading is left as it is.

#### Reading in doubt

Deleting an intervention, or editing it to a lower `hours_at` (clearing it, or moving the intervention to another equipment, counts as lowering), never changes the reading by itself. But the reading may have come from that intervention, e.g. a mistyped value. There is **doubt** when all of these hold:

- the equipment tracks hours and has a reading;
- the intervention, before the change, is in the **current [counter period](#counter-periods)** (dated on or after the equipment's latest replacement, or any date when it has none), and its `hours_at` **equals** the equipment's current reading;
- after the change, the intervention no longer carries that reading on that equipment's current counter (deleted, `hours_at` lowered or cleared, moved to another equipment, or dated before the latest replacement).
- after the change, **no other intervention** of the current counter period left on that equipment has an `hours_at` equal to the current reading. When another one still has it, the reading is still backed by the history: nothing is asked.
- A replacement's `hours_at` is a reading of the old counter, so it never puts the reading in doubt.

When the current reading is higher than the intervention's `hours_at`, something else set it (a later intervention, or "Update hours"): the reading is kept without asking.

In the doubt case, once the delete or the edit is saved, the page reloads the equipment and asks only if its **fresh reading still equals** the reading in doubt. When the reading has changed in the meantime (e.g. raised in another tab), something else set it: nothing is asked. Otherwise the user is asked:

- **Keep the reading** (the default): nothing changes, freshness included.
- **Correct the reading**: opens "Correct reading", prefilled with the **highest `hours_at` left on the equipment's interventions of the current counter period** after the change (the edited intervention's new reading included). When there is none, it is the latest replacement's `meter_start`, or empty when the equipment has no replacement. The user confirms or adjusts it.

The app keeps no history of "Update hours" readings, only the current value, so the highest remaining intervention reading may be older than the last "Update hours". That is why the correction is prefilled, never applied.

The frontend detects the doubt and computes the prefill (`frontend/src/lib/readingDoubt.ts`), from the equipment and the interventions it has already loaded; `PUT /interventions/{id}` says nothing about it, and `DELETE /interventions/{id}` only when asked.

`PATCH /interventions/{id}`, which the [MCP server](./mcp.md#hour-readings) uses, has no page to detect it: its answer carries `reading_in_doubt` (`equipment_id` and `hours`) when, after the change, the equipment tracks hours, the intervention had carried its current reading on the counter in use now, and no intervention of that counter carries it any more. A replacement's own reading never counts, and a change to a replacement answers none (#374).

`DELETE /interventions/{id}?report_reading_in_doubt=true`, which the MCP server uses too, answers `200` with the same `reading_in_doubt` when the deletion leaves the reading in doubt, and without it otherwise (#375). `DELETE /tasks/{id}` takes the same parameter, for the interventions that go with the task. Without the parameter it answers `204`, as before.

A `PATCH` that sends none of `hours_at`, `date`, `task_id` and `equipment_id` does not apply the stored `hours_at`: it may be a reading the user has since corrected.

#### Correct reading

The deliberate way to set a lower reading, e.g. one that was mistyped. Served by `PUT /equipments/{id}/hours/correction`:

- The equipment must track hours; the value must be `0` or more (a negative one is rejected with the same reason, "Hours cannot be negative"). Any such value is accepted, lower, equal or higher than the current one.
- The reading becomes that value and `hours_updated_at` becomes "now".
- Every other path keeps the "never goes backwards" rule.
- Readings wiped before PR #79 (issue #69) by turning the hour-meter off are out of scope: turning tracking back on already asks for a reading.

#### `hours_updated_at` (freshness tracking)

- Set to "now" whenever the user **explicitly confirms** the hour-meter reading through a dedicated hour-meter update action — **even when the value is unchanged**. This lets the user dismiss the freshness reminder on Home for an equipment that simply has not run since the last reading.
  - The explicit actions are the **Update** form of the equipment page and the form of [Home](./gui/dashboard.md#hour-meters), which covers every old reading at once.
  - Both are prefilled with the current reading, so saving without a change confirms it. An equipment with no reading yet has an empty field; no value is ever invented for it.
  - The submitted value must be **greater than or equal to** the current `hours`; a lower value is rejected (the meter cannot go backwards).
  - Served by a dedicated endpoint (`PUT /equipments/{id}/hours`) so that editing other equipment metadata never affects freshness.
- For **intervention logging** (and editing), the timestamp is updated only when the supplied `hours_at` is **strictly greater than** the current `hours`. Logging an intervention with the same or a lower reading does not reset freshness.
- Entering the initial reading (at creation, or when turning `tracks_hours` on) also sets it to "now".
- Used by Home to encourage the user to keep the hour-meter fresh — without a fresh hour-meter, hour-based due dates cannot be trusted.
- A **"staleness threshold"** (default: 7 days) is used to flag the oldest updates. Configurable in Settings (future). Home reminds about every hour-tracked equipment **in service** whose reading is older than the threshold ([gui/dashboard.md](./gui/dashboard.md#hour-meters)). A [decommissioned](#decommissioning) equipment is left out: its freshness no longer matters.

### Hour-meter replacement

An hour-meter can be replaced (it failed) or reset while the equipment keeps its running time. The change is recorded as an **hour-meter replacement**: an [exceptional intervention](#intervention) with one more field, `meter_start`. See [ADR 0011](./adr/0011-hour-meter-replacement-is-an-intervention.md).

| Field | Holds |
|-------|-------|
| `date` | The day the counter was changed |
| `hours_at` | The **old counter's last reading**, required |
| `meter_start` | The **new counter's first reading**, required, `0` or more (usually `0`) |
| `exceptional_label` | Required like on any exceptional intervention; the form prefills *"Hour-meter replaced"* |

Location, Done by, Comments and photos work as on any intervention. An equipment can have several replacements over its life.

Rules, checked on create and edit; a refused request stores nothing:

| The request… | Reason |
|--------------|--------|
| creates a replacement on an equipment that does not track hours | "An hour-meter replacement needs an equipment that tracks hours" |
| has a `meter_start` and a `task_id` | "An hour-meter replacement cannot be for a task" |
| has a `meter_start` and no `hours_at` | "An hour-meter replacement needs the old counter's last reading (hours_at)" |
| has a negative `meter_start` | "Hours cannot be negative" |
| dates a replacement on the day of another replacement of the same equipment | "This equipment already has an hour-meter replacement on that date" |
| edits a replacement without `meter_start` | "meter_start is required for an hour-meter replacement" |
| edits an intervention that is not a replacement with a `meter_start` | "Only an hour-meter replacement has a meter_start" |
| edits a replacement to another equipment | "An hour-meter replacement cannot be moved to another equipment" |

- **An intervention is a replacement exactly when it has a `meter_start`**, set when it is created. It stays one for its whole life: an edit cannot add or remove `meter_start`, only change its value.
- `meter_start` may be **higher** than `hours_at` (a second-hand counter): the rules below hold either way.
- Turning `tracks_hours` off keeps the replacements, like the reading. Their counter periods still apply to the history.

#### Counter periods

Every reading is taken on the counter in use on its date. A **counter period** runs from a replacement's date, **included**, to the next replacement's date, excluded. The first period runs up to the first replacement, the last one up to today. An equipment with no replacement has a single period.

- An intervention's `hours_at` belongs to the period of its `date`. An intervention **dated on the day of a replacement** is on the **new** counter: the app has no time of day to tell work before the change from work after it.
- A replacement's own `hours_at` belongs to the period it **ends** (the old counter), its `meter_start` to the period it starts.
- The equipment's `hours` belongs to the **last** period: it is the reading of the counter in use now.
- Dates are plain calendar dates ([Calendar dates](#calendar-dates-and-timestamps)), so "on or after a replacement" compares days, with no timezone.

**Readings are stored as read**, never converted. Adding, editing or deleting a replacement changes no other row.

#### Readings within a counter period

Every reading of a counter period lies between the reading the counter started at and the last reading it showed:

| An intervention's `hours_at`… | Reason |
|-------------------------------|--------|
| is below the `meter_start` of the replacement that **starts** its period | "Hours cannot be below 0 h, the new counter's first reading at the hour-meter replacement of 2014-05-27" |
| is above the `hours_at` of the replacement that **ends** its period | "Hours cannot be above 1434 h, the old counter's last reading at the hour-meter replacement of 2014-05-27" |

- Only the two replacements that **bound** the period count, not every later or earlier one: a second counter can be replaced at fewer hours than the first.
- A replacement's own `hours_at` is a reading of the period it ends, so it is checked the same way: not below the `meter_start` of the replacement before it.
- Saving a replacement also checks the interventions it bounds: when it would leave one outside its period's range, it is refused with *"N interventions of this equipment have readings outside the counter period this replacement would give them"*. The user fixes them, or the replacement, first.
- The rules apply on create and edit, so an edit that moves an intervention's date across a replacement is checked against its new period. They apply whether or not the equipment tracks hours now.
- Within a period, a reading lower than an earlier one is still accepted, as today (the form warns).

#### Total hours

**Total hours** at a reading = the reading + the sum, over every replacement that ended an **earlier** counter period, of (its `hours_at` − its `meter_start`). For a reading dated on or after a replacement, that replacement counts; for the replacement's own `hours_at`, it does not.

| Example: Volvo Penta D2-55, counter replaced on 2014-05-27 at 1434 h, new counter from 0 h | Reading | Total hours |
|---|---|---|
| Oil change, 2013-06-10 | 1380 h | 1380 h |
| The replacement's `hours_at`, 2014-05-27 | 1434 h | 1434 h |
| Oil change, 2014-05-27 | 2 h | 1436 h |
| Equipment `hours`, today | 1491 h | 2925 h |

- With no replacement, total hours equal the reading, so existing data is unchanged.
- An offset can be negative, when the new counter started higher than the old one ended.
- The API returns total hours, computed by the server, as `hours_total` on each intervention that has an `hours_at` and on the equipment when it has a reading. Clients never derive them.

#### Which counter the reading is on

Saving a replacement **never changes the equipment's reading** by itself: the same replacement can be entered on the day of the change, when the reading is still the old counter's, or years later, when it is already the new counter's. The page asks instead (see [gui/interventions.md](./gui/interventions.md#which-counter-is-the-reading-on)):

- after saving a replacement (logged or edited) that is the equipment's **latest**, when the equipment tracks hours and its reading is not that replacement's `meter_start` (no reading included);
- **Keep the reading** (the default) changes nothing. **Set it to the new counter's first reading** goes through [Correct reading](#correct-reading): the reading becomes `meter_start` and `hours_updated_at` becomes "now". That is the one fresh reading a replacement gives: a replacement whose reading is kept does not refresh the Dashboard reminder.

Deleting the equipment's **latest** replacement, or moving its date before another replacement, makes the counter before it the one in use. When the equipment tracks hours and has a reading, the page asks the [Reading in doubt](#reading-in-doubt) question: keep the reading (the default), or correct it, prefilled with the removed replacement's `hours_at`, the old counter's last known reading. Editing any other replacement asks nothing.

Deleting or editing a replacement otherwise recomputes everything derived from the history: total hours, hours baselines and due status. Nothing stored changes.

#### Spaces

A replacement belongs to its equipment's space like any intervention. Every check above reads only the interventions of that equipment, so none crosses spaces ([spaces.md](./spaces.md#references-between-rows)).

#### Upgrade (schema 17): `meter_start`

Schema 17 (v2.3.0) adds a nullable `meter_start` column (`REAL`) to `interventions`. No existing row gets a value, so no intervention becomes a replacement and every total equals its reading. Like every migration, it runs once, after the startup backup, and an older binary refuses the upgraded database.

## Group

A named set of equipments (e.g. "Winches"). Its only job is to organise the Equipments list (see [gui/equipments.md](./gui/equipments.md#equipments-list)). See [ADR 0002](./adr/0002-equipment-groups.md).

| Field        | Type      | Required | Notes |
|--------------|-----------|----------|-------|
| `id`         | int       | yes      | Auto-generated |
| `name`       | string    | yes      | e.g. "Winches". Unique within its space, ignoring case. |
| `icon`       | string    | yes      | A single emoji, chosen like an equipment's. Defaults to `🗂️`; always has a value. |
| `space_id`   | int       | yes      | FK to the [space](./spaces.md) the group belongs to. Set at creation from the route's path; never changes. The API shows the space's slug instead, as `space`. |
| `created_at` | timestamp | yes      | Auto |
| `updated_at` | timestamp | yes      | Auto |

### Rules

- A group has **no tasks, interventions, hour-meter or status of its own**. The status its section header shows is derived from its equipments (see [gui/equipments.md](./gui/equipments.md#section-header)).
- An equipment belongs to at most one group, or to none (see [Group membership](#group-membership)).
- Groups are **flat**: a group never contains another group.
- A group can exist with **no equipment**: one just created, or one whose equipments have all left it.
- **Names are unique within a space, ignoring case.** The name is trimmed; an empty one is rejected with "Name is required". Creating a group, or renaming one, to a name another group of the same space already has, ignoring case, is rejected with "A group with this name already exists" and nothing is stored. Groups of different spaces can share a name. Renaming a group to its own name with another case ("winches" → "Winches") is allowed.
- **Deleting a group ungroups its equipments**: their `group_id` becomes null. Nothing else is deleted or changed: the equipments keep their tasks, interventions, files and hour-meter.
- Deleting an equipment never deletes its group, even when the group is left empty.

## Task

A maintenance checkpoint tied to one Equipment. Defines the maintenance program.

| Field           | Type    | Required | Notes                                                               |
|-----------------|---------|----------|---------------------------------------------------------------------|
| `id`            | int     | yes      |                                                                     |
| `equipment_id`  | int     | yes      | FK to Equipment, of the task's space. The task belongs to that equipment's space. |
| `name`          | string  | yes      | e.g. "Oil change". Trimmed; an empty one is rejected with "Name is required". |
| `description`   | string  | no       | Optional details                                                    |
| `kind`          | enum    | yes      | `interval` (default) or `expiry`. Chosen at creation, never changed. See [Task kinds](#task-kinds). |
| `hours_interval`  | int   | no       | Trigger every N hours of usage. Only allowed if equipment tracks hours. Interval tasks only. |
| `months_interval` | int   | no       | Trigger every N months. Interval tasks only.                        |
| `current_expiry_date` | date | no  | Expiry tasks only: the expiry date of the part already fitted when the task is created (`YYYY-MM-DD`). Used only while the task has no intervention; cleared once a replacement is logged. |
| `photo_count`   | int     | read-only | Number of photos attached to the task (#26), computed when the task is read, not stored. `0` when there is none. |
| `photo_url`     | string  | read-only | The address of its first photo (the oldest one whose file is there), for lists. Absent when there is none. |
| `set_aside`     | object  | no       | Present while the task is [set aside](#set-aside): `reason`, `note`, `until`, `since`. |
| `created_at`    | timestamp | yes   | Auto                                                                |
| `updated_at`    | timestamp | yes   | Auto                                                                |

### Task kinds

A task is one of two kinds (see `CONTEXT.md`):

- An **interval task** is due again after a number of months and/or hours counted from when it was last done.
- An **expiry task** stands for a part that carries a printed **expiry date** (e.g. a life jacket's CO2 cartridge). It is due when that date is reached. There is no separate Part entity.

The kind is chosen when the task is created and **cannot be changed** afterwards: an update that sends another kind is rejected; one that sends none keeps the task's kind. See [ADR 0001](./adr/0001-expiry-task-kind.md).

### Rules

- A task stays on its equipment: an update whose `equipment_id` differs from the task's current one is rejected with "a task cannot move to another equipment", and nothing is stored, because its interventions and their photos, and its own photos, stay with the equipment (#85).
- `equipment_id` must name an existing equipment of the task's space: a create or an update that sends another is rejected with "equipment not found", whatever the task's kind and intervals, and nothing is stored (#239, [spaces.md](./spaces.md#references-between-rows)).
- An interval task **must** define at least one of: `hours_interval` or `months_interval`.
- If both are defined, the task is due whenever **either** condition is met first.
- An interval is `1` or more: a lower one is rejected with "months_interval must be at least 1" or "hours_interval must be at least 1" (#203).
- `hours_interval` requires the parent equipment to have `tracks_hours = true`: a create or an update that sends one for an equipment that does not track hours is rejected.
- A task **keeps** its `hours_interval` when its equipment's hour-meter is turned off. It has no effect while tracking is off (the hours rule needs an equipment that tracks hours) and applies again once it is turned on. An update that sends no `hours_interval` for a task of an equipment that does not track hours keeps the stored one; the intervals it sends must still include at least one, the kept one does not count.
- An interval task has no `current_expiry_date`.
- An expiry task has **no** `hours_interval` and **no** `months_interval`. Its `current_expiry_date` is optional. The task form shows it only while the task has no intervention; once one exists the date comes from the interventions.
- Saving an intervention with an `expiry_date` on an expiry task (a new one, or an edit that moves it onto that task) **clears** the task's `current_expiry_date`: that date belonged to a part that has since been replaced. Deleting every intervention later leaves the task with no expiry date, so the task form asks for it again. A task with no expiry date is [incomplete](#incomplete).

### Changing some fields

`PUT` replaces a row. `PATCH /api/equipments/{id}`, `/api/tasks/{id}`, `/api/interventions/{id}` and `/api/groups/{id}` change only the fields sent and keep the others, by the same rules and with the same side effects (#373, #374). The row is read and written as one step, so that two changes at once both apply, and an edit of a task never brings back the expiry date that a log made at the same time has cleared. `""` clears a text or a date, `null` a number or a reference. The [MCP server](./mcp.md#updates) uses them; the web UI does not.

Two refusals are only theirs, so that nothing sent is dropped silently:

- on a task of an equipment that does not track hours, an `hours_interval`: "hours_interval cannot be changed while the equipment does not track hours" (the [kept one](#rules-1) stays);
- on an intervention for a task, an `equipment_id` other than the task's: "equipment_id of an intervention on a task is the task's: change task_id instead".

### Several tasks at once

A maintenance program is often copied from a manual in one go. One request does it: `POST /api/spaces/{slug}/tasks/batch`, with `tasks`, a list of 1 to 100 of what `POST /tasks` takes (#373). The [MCP server](./mcp.md#changing) uses it; the web UI does not.

- **All or nothing.** Every task is checked by the rules above, then all are stored in one transaction, or none.
- **A refusal lists every task at fault**, not only the first: `400 {error, code, refusals: [{index, error, code, params}]}`, `index` being the task's place in the list, from 0, and `error`, `code` and `params` those the single route would give ([what the server refuses](./localisation.md#what-the-server-refuses)). A value of the wrong type is at fault like any other.
- **A list that is not 1 to 100 tasks** is refused with "tasks must list 1 to 100 tasks", without `refusals`.
- **Names can repeat**, as with the single route. With `refuse_duplicate_names: true`, a task is at fault when another task of its equipment has its name, ignoring case and the spaces around it ("This equipment already has a task with this name"), or an earlier task of the list for the same equipment has it ("This name is twice in the list, first at place 0"). The check and the create are one transaction, so the same request sent twice, even at the same time, stores the tasks once.
- **`201`** answers `tasks`, in the same order, with their computed fields. `today` works as on every task route ([Driving trigger and amount](#driving-trigger-and-amount)).

### Set aside

A task that cannot be done yet can be **set aside**: it needs a professional, a part, the right moment or something else first. It leaves "Do next" for "Can't do yet" on [Home](./gui/dashboard.md), so the first list holds only what can be done. See [ADR 0014](./adr/0014-set-aside-is-not-a-due-status.md).

| Field | Type | Required | Notes |
|---|---|---|---|
| `reason` | enum | yes | `professional`, `part`, `moment` or `other` |
| `note` | string | for `other` | Who or what: "Rigger", "Spring haul-out". Trimmed, 100 characters at most. |
| `until` | date | no | The day it comes back by itself. Absent: it stays until the user brings it back. |
| `since` | date | yes | The day it was set aside: the request's `today` by default. |

- **It changes nothing about when the task is due.** `due_status`, `next_due_date`, the amounts and the urgency are computed as usual, and every place that shows the task says how late it is. Setting aside is not a new interval, nor a way to silence a task: "Can't do yet" always shows it.
- **Any task of an equipment in service** can be set aside, whatever its status. An [incomplete](#incomplete) one still counts among those that may be overdue: what it lacks is a value.
- **It ends**:
  - when the user brings it back;
  - on the `until` date: from that day on (the request's `today`), the API no longer returns `set_aside`. Nothing is rewritten in the database, and the old values are replaced or cleared at the next change;
  - when an intervention **dated on or after `since`** is logged for the task. An older one, entered to fill the history or to give the task its starting point, does not end it.
- **Deleting that intervention** later does not set the task aside again. [Undoing](#logging-several-jobs) it does.
- **On a decommissioned equipment**, `set_aside` is not returned, and comes back with the equipment.

**API**, each answering the task, with `today` as on every task route ([Today](#driving-trigger-and-amount)):

- `PUT /api/tasks/{id}/set-aside` `{reason, note, until, since}` sets it aside, or changes it. `since` is optional: without it, it is kept while the task is still set aside, and is `today` otherwise. **Undo** of Bring back sends the four values it had. `400`, nothing stored: "reason must be professional, part, moment or other"; "Say what the task needs" (`other` with no note); "note is longer than 100 characters"; "until must be a YYYY-MM-DD date"; "until must be after today"; "since must be a YYYY-MM-DD date"; "since cannot be after today"; "The equipment is out of service".
- `DELETE /api/tasks/{id}/set-aside` brings it back. On a task that is not set aside, it changes nothing and answers the same.
- The task's create and update requests ignore `set_aside`.

## Intervention

A recorded maintenance action on an Equipment. Forms the history.

There are two kinds of interventions:

- **Standard**: bound to a Task (the normal case — recurring maintenance).
- **Exceptional**: not bound to a task; used for one-off operations that must still be logged (e.g. replacing a broken part, unexpected repair).
  - An exceptional intervention with a `meter_start` is an [hour-meter replacement](#hour-meter-replacement).

Exactly one of `task_id` or `exceptional_label` must be provided (they are mutually exclusive).

| Field               | Type      | Required | Notes                                                            |
|---------------------|-----------|----------|------------------------------------------------------------------|
| `id`                | int       | yes      |                                                                  |
| `task_id`           | int       | no       | FK to Task, of the intervention's space. Present for standard interventions, absent for exceptional ones. A missing task, or one of another space, is rejected with "task not found". |
| `equipment_id`      | int       | yes      | FK to Equipment. Populated automatically from the task for standard interventions; set directly for exceptional ones, and then a missing equipment, or one of another space, is rejected with "equipment not found" (#239). The intervention belongs to that equipment's space. Interventions saved before schema 3 had none; the spaces upgrade (schema 13) took it from their task. |
| `exceptional_label` | string    | no       | Short description of the exceptional operation. Required when `task_id` is absent. |
| `date`              | date      | yes      | The day the work was performed (`YYYY-MM-DD`), not in the future (see [Calendar dates](#calendar-dates-and-timestamps)) |
| `hours_at`          | number    | no       | Equipment hour-meter reading at the time, `0` or more (a negative value is rejected), as read on the counter in use on `date` (see [Counter periods](#counter-periods)). Only if equipment tracks hours. Recorded on expiry tasks too, the same way. On an hour-meter replacement: the old counter's last reading, required. |
| `meter_start`       | number    | no       | Hour-meter replacements only: the new counter's first reading, `0` or more. Its presence makes the intervention a [replacement](#hour-meter-replacement). |
| `hours_total`       | number    | no       | Computed, read-only: the [total hours](#total-hours) at `hours_at`. Present whenever `hours_at` is. |
| `expiry_date`       | date      | no       | The expiry date of the part fitted (`YYYY-MM-DD`). **Required** for a standard intervention on an expiry task, and only allowed there. Any date is accepted, past included: an expired part sometimes has to be fitted. When several identical parts are replaced together, the earliest date is entered. |
| `location`          | string    | no       | e.g. "Marina X", "Home garage"                                   |
| `performed_by`      | string    | no       | Person or company who did the work (e.g. "Self", "Garage du Port") |
| `comments`          | string    | no       | Free-form notes                                                  |
| `photo_count`       | int       | read-only | Number of photos attached to the intervention, computed when it is read, not stored. `0` when there is none. |
| `photo_url`         | string    | read-only | The address of its first photo, as on a task.                     |
| `created_at`        | timestamp | yes      |                                                                  |
| `updated_at`        | timestamp | yes      |                                                                  |

### Side effects

- When an intervention is recorded (or edited) with `hours_at`, the equipment tracks hours, the intervention is in the current [counter period](#counter-periods) (and is not a replacement, whose `hours_at` is the old counter's), and that value is greater than the equipment's current `hours`:
  - The equipment's `hours` is updated to that value.
  - The equipment's `hours_updated_at` is set to "now".
- Storing the intervention and raising the reading happen **together, or not at all**. If the reading cannot be updated, saving fails (`500`) and nothing is stored: no new intervention, no edit, no reading change, and an edit that moves the intervention to another equipment leaves its photos where they were. Retrying a failed log therefore cannot create a duplicate.
- Deleting an intervention, or lowering its `hours_at`, never lowers the equipment's `hours`; see [Reading in doubt](#reading-in-doubt).
- For **standard** interventions: the next due date for the task is recomputed from the latest intervention. On an expiry task, it is the latest intervention's `expiry_date`: editing or deleting that intervention updates it.
- For **exceptional** interventions: no task due-date side effect.

### Logging several jobs

Work is often logged at the end of a day, several tasks at once. One request does it: `POST /api/spaces/{slug}/interventions/batch`, with `interventions`, a list of 1 to 50 of what `POST /interventions` takes.

- **All or nothing.** Each one is checked by the rules above, in the list's order, and all are stored in one transaction, with their effects on readings, expiry dates and [set-aside](#set-aside). When one is refused, nothing is stored: `400 {error, code, params, index}`, `index` being its place in the list, from 0, and the rest what the single route would give ([what the server refuses](./localisation.md#what-the-server-refuses)).
- **An hour-meter replacement** is refused in a batch: "Log an hour-meter replacement on its own".
- **Two jobs for the same task** in a batch are accepted, as two requests would be.
- **A job for a task takes the task's equipment**: another `equipment_id` is overwritten, or, with `refuse_other_equipment` set to true, refused.
- **`201`** answers `interventions`, in the same order, and `undo`.

**Undo.** `undo` holds the ids of the new interventions and what they changed: each equipment's reading and `hours_updated_at`, each task's `set_aside` and `current_expiry_date`, before and after. The client sends it back as it is to `POST /api/spaces/{slug}/interventions/undo`:

- In one transaction, it deletes those interventions with their photos and puts the previous values back: `204`.
- **It is refused, with nothing changed, when anything moved since**: one of the interventions was edited or deleted, a reading, a set-aside or an expiry date is no longer what the batch left, or an intervention outside the token, created after the batch, exists on a task or equipment whose values the undo would put back (a later job on a task whose set-aside or expiry date the batch cleared, a later job with `hours_at` equal to the batch's reading). `409` "Something changed since".
- **It can only touch the space** named in the path: an equipment or task id outside it answers `404`; an intervention id outside it answers `409`, like one deleted since, so the answer does not tell whether a foreign id exists.
- The server keeps nothing for it. A client could send other values than it received, but only ones it may already set through the other routes.

`POST /api/spaces/{slug}/interventions` stays, for a single one with no undo.

## Derived: "due" status

For each Task we compute a status used in the UI:

- **Overdue** — the time-based or hour-based interval is used up since the baseline (see below), or, for an expiry task, the expiry date is reached. A task is overdue from the due date itself (`due_in_days` 0).
- **Incomplete** — a value only the user can give is missing, so the app cannot say whether the task is due: no expiry date, no starting point for a months interval, no hour-meter reading for an hours interval. The task is not late and not on time, it is unknown. See [Incomplete](#incomplete).
- **Due soon** — in the last part of the interval before the next trigger: its last 20%, and never more than 30 days or 10 h (see [Due-soon window](#due-soon-window)). An expiry task is due soon from 30 days before its expiry date.
- **OK** — not due soon.

If a task defines both intervals, the **worst** of the two statuses wins, from worst to best: overdue, incomplete, due soon, OK. So a task is incomplete only when none of its rules is overdue: a task overdue by hours stays overdue when its months rule has no starting point. An expiry task has a single rule, the [expiry rule](#expiry-rule).

### Incomplete

Some values can only come from the user, and they are often not at hand when an equipment or a task is created. **The app never invents them**: it never fills in a `0` reading, a date from `created_at` or a date from today. A task whose status depends on a missing value is **incomplete**, instead of overdue, and the equipment it belongs to shows it too, so the user knows to come back and fill the value in. Creating an incomplete equipment is a normal use. See [ADR 0010](./adr/0010-incomplete-status.md).

Three values can be missing, each named in the API by a `missing` code:

| `missing` code | The value | When it is missing | How the user fills it |
|----------------|-----------|--------------------|-----------------------|
| `expiry_date` | The expiry date of the part | An expiry task with no [expiry date](#expiry-rule): no intervention yet and no `current_expiry_date`, at creation or after every intervention was deleted | The task's `current_expiry_date`, or logging the intervention that fits the part |
| `date_baseline` | The starting point of a months interval | A task with a `months_interval` and no [date baseline](#date-baseline-precedence): never performed, and the equipment has no `commissioned_at` | The equipment's `commissioned_at`, or logging a first intervention |
| `hours_reading` | The hour-meter reading | A task with an `hours_interval` on an equipment that tracks hours and has no reading. The equipment itself lacks it too, whether or not any task has an hours interval | "Update hours", or an intervention with `hours_at` |

A task of an equipment in service gets two computed fields:

- `due_status` is `incomplete` when one of its rules lacks a value and none of its rules is overdue.
- `missing` is the list of the codes its rules lack, in the order of the table, whenever `due_status` is `incomplete`. It is absent otherwise, an overdue task included: the status says what matters, and the value comes back into the status once filled.

An **equipment** in service has `missing` too, but only for what it lacks by itself: `hours_reading` when it tracks hours and has no reading (independent of its tasks). It is **incomplete** when its own `missing` is not empty, or when any of its tasks is incomplete. Its [status](#equipment-status) on the cards and section headers follows from that.

- **The hours rule with no reading** used to give no status, so a task with only an `hours_interval` read "OK" on an equipment with no reading. It is now incomplete.
- **Hours baseline.** A task performed only without a reading has no hours baseline: that is a value the user could give, but it is not one of the three cases and the task keeps its current behaviour (no hours status). See [Hours baseline](#hours-baseline).
- A [decommissioned](#decommissioning) equipment is never incomplete, and neither are its tasks: there is nothing left to fill in. Putting it back in service brings it back if a value is still missing.
- Filling the value is the only way out: the task has no "ignore". Setting it [aside](#set-aside) does not hide what it lacks. A task whose equipment the user does not want to track can be edited or deleted.
- There is nothing to migrate: `incomplete` and `missing` are computed on every read, like the other due fields.

**API.** In `backend/api/openapi.yaml`:

- `Task.due_status` has the value `incomplete`;
- `Task.missing`: an array of `expiry_date`, `date_baseline` or `hours_reading`, present only while `due_status` is `incomplete`;
- `Equipment.missing`: an array of `hours_reading`, absent when nothing is missing and for a decommissioned equipment.

### Equipment status

The status of an equipment, for its card and for the section header of its group, is the worst of: the statuses of its tasks, and `incomplete` when its own `missing` is not empty. From worst to best: **overdue, incomplete, due soon, OK**. An equipment with no task and nothing missing has none. A decommissioned equipment has none.

A task that is [set aside](#set-aside) counts only when it is incomplete: work that cannot be done yet does not make its equipment look late. An equipment whose overdue tasks are all set aside takes the status of its other tasks, and its card says what they need ([gui/equipments.md](./gui/equipments.md#card)).

### Decommissioned equipment: never due

A task of a [decommissioned](#decommissioning) equipment is **never due**. It has **none** of the computed fields: no `due_status`, `next_due_date`, `next_due_hours`, `due_trigger`, `due_in_days`, `due_in_hours`, `urgency` or `missing`, whatever its kind and history. Every rule below applies only to tasks of equipments in service.

So such a task is never on Home, and it gives no status to its equipment's card or its group's section header. The equipment itself has no `missing` and is never incomplete.

### Driving trigger and amount

Alongside the status, the API says **which trigger drives it** and **by how much**, so no client has to guess the trigger by comparing the next due date with today.

| Field          | Type                 | Meaning |
|----------------|----------------------|---------|
| `due_trigger`  | `months` \| `hours` \| `expiry` | The rule that drives `due_status`. Always `expiry` for an expiry task. Absent when no rule applies. |
| `due_in_days`  | integer              | Whole calendar days from today to `next_due_date`. Positive while the date is ahead (`12` = in 12 days), `0` on the due date itself, negative once it is past (`-3` = due 3 days ago). Present whenever the months rule applies **and has a date baseline**, and for an expiry task that has an expiry date. Absent (null) when there is no baseline, see below. |
| `due_in_hours` | number               | `next_due_hours` minus the equipment's current [total hours](#total-hours). Positive while the reading is below it (`8` = in 8 h), negative once it is reached or passed (`-120` = due 120 h ago). Not rounded. Present whenever the hours rule applies **and the equipment has a reading**. |

A rule **applies** when it can give a status:

- the **months** rule, when the task has a `months_interval`. Without a [date baseline](#date-baseline-precedence) it is **incomplete** (`date_baseline`) and has no amount: no `next_due_date` and no `due_in_days`, since there is nothing to count from;
- the **hours** rule, when the task has an `hours_interval`, the equipment tracks hours, and the task has an [hours baseline](#hours-baseline). Without a current reading (`hours`) it is **incomplete** (`hours_reading`) and has no amount: `next_due_hours` is still returned, but there is nothing to compare it with, so no `due_in_hours`. Without an hours baseline (performed, but never with a reading), there is no `next_due_hours` either, and the rule gives no status.

Which trigger drives:

1. Only one rule applies: that one.
2. Both apply: the one with the **worse** status (overdue, incomplete, due soon, OK), the one that sets `due_status`. When both are incomplete, **months** drives.
3. Both give the same status (both overdue, both due soon, or both OK): the one with the **greater fraction of its interval elapsed** (see [Urgency](#urgency)), so the timing text shows the amount that makes the task urgent. Equal fractions: **months**, whose amount is always current, while the hours amount is only as fresh as the last hour-meter reading.

An incomplete rule has no amount and no fraction (see [Urgency](#urgency)). It drives only when it is the worst status: an overdue rule on the other side always drives, and when the other rule is due soon or OK the incomplete one drives, with no amount. The timing text of an incomplete task does not use the driving trigger: it lists everything the task lacks, from `missing` (see [gui/dashboard.md](./gui/dashboard.md#timing-text)).

`due_trigger` is also set when the task is OK. Both amounts are returned when both rules apply; the timing text shown to the user uses the driving one (see [gui/dashboard.md](./gui/dashboard.md#timing-text)).

The sign of the driving amount always agrees with the status: an **overdue** task has a driving amount `≤ 0`, a **due soon** or **OK** task has one `≥ 0`. The only tasks without a driving amount are the **incomplete** ones (a months rule with no date baseline, an hours rule with no reading, an expiry task with no expiry date). An incomplete task can still carry the other rule's amount, e.g. `due_in_days` when its hours rule lacks the reading; clients do not show it as the task's timing.

**Calendar days, not 24-hour periods.** `due_in_days` subtracts two calendar dates: the `next_due_date` and today's date. Both are plain dates, so no timezone shifts them. A task due on the 15th is "in 5 days" all day on the 10th, and `0` all day on the 15th.

**Status from the days.** A months rule or an expiry rule that has a due date takes its status from its `due_in_days`. The status is **overdue** when it is `0` or less (a task is overdue from the first moment of its due date, as Home shows it), **due soon** from `1` to the end of its [due-soon window](#due-soon-window) (at most `30`), **OK** beyond it. There is no time of day in the rule. A rule with no due date has no days to count: it is [incomplete](#incomplete), and these boundaries never apply to it.

**Today** is the user's own date (#279, [ADR 0013](./adr/0013-the-client-sends-its-today.md)). The client sends it as `today=YYYY-MM-DD`, a query parameter of every route that answers tasks: the two task lists, and a task's create, read and update. The server computes `due_status`, `due_in_days` and `urgency` for that date.

- **Without `today`** (a script, an older client), the server takes the current date in UTC, as before.
- **A `today` that is not a `YYYY-MM-DD` date** is refused with `400`: "today must be a YYYY-MM-DD date".
- **A `today` more than one day from the current UTC date** is ignored, and the UTC date is used. No timezone is further away than that, so the device's clock is wrong, and a wrong clock must not hide what is due.
- The web UI sends the date of the device with every such request. A page left open past midnight keeps its statuses until it loads its tasks again.
- Nothing is stored: two members of a space in different timezones can see a different status for some hours, each right for their own day.

### Due-soon window

A rule is due soon in the **last 20% of its interval**, with a maximum (#82). A fixed window of 30 days or 10 h made a monthly task due soon almost as soon as it was done.

| Rule   | Due soon when | Maximum reached from |
|--------|---------------|----------------------|
| months | `due_in_days` is `1` or more, and at most the smaller of **30 days** and 20% of the interval's days, rounded down | about 5 months |
| hours  | `due_in_hours` is above `0`, and at most the smaller of **10 h** and 20% of `hours_interval`, not rounded | 50 h |
| expiry | `due_in_days` is from `1` to `30` | always 30 days |

- The interval's days are counted from the date baseline to `next_due_date`, as for [urgency](#urgency).
- Examples: every month (31 days), the last 6 days; every 3 months (91 days), the last 18 days; every 12 months, the last 30 days. Every 10 h, the last 2 h; every 100 h, the last 10 h.
- **An expiry task keeps 30 days.** It has no interval that repeats, and the time is for buying the new part.
- **The due point itself is overdue** for every rule: `due_in_days` `0`, or `due_in_hours` `0`.
- The window is not configurable today.

### Expiry rule

An expiry task's `next_due_date` is its **current expiry date**, resolved in this order:

1. **The latest intervention's `expiry_date`** (latest by date, then the later logged): the part fitted then.
2. **The task's `current_expiry_date`**, while the task has no intervention. It is cleared when the first replacement is logged, so it never comes back once that intervention is deleted.

If neither exists, the task is **incomplete** (`expiry_date`), like an interval task with no date baseline: no `next_due_date`, no `due_in_days`, no `urgency`. `due_trigger` is still `expiry`. It is not overdue: whether the part has expired is unknown, not known to be late. An expiry task with an intervention always has an expiry date (the intervention requires one), so this is a task with no intervention.

With a date, the rule works like the months rule, with the expiry date as the due date:

- **Overdue** from the expiry date itself (`due_in_days` is `0` or less), **due soon** from 30 days before it (`due_in_days` from `1` to `30`), **OK** before that (`31` or more). The same day counts as for the months rule's due date.
- `due_in_days` counts whole calendar days from today to the expiry date, as for the months rule.
- `next_due_hours` and `due_in_hours` are always absent: an expiry task has no hours rule, even on an equipment that tracks hours.

### Urgency

`urgency` (number) says how far a task is through its interval: the **fraction of the interval elapsed** since the baseline. It is `0` when the task has just been done, `0.5` half-way, `1` when the due point is reached, and above `1` once it is past (`1.5` = overdue by half an interval). Being a fraction, it compares tasks across triggers and interval lengths: an oil change every 100 h, overdue by 120 h (`2.2`), is more urgent than a hull inspection every 12 months, overdue by 3 days (`1.01`).

| Rule   | Fraction elapsed |
|--------|------------------|
| months | Elapsed days / interval days: (today − date baseline) / (`next_due_date` − date baseline), in whole calendar days counted like `due_in_days`. Equivalently `1 − due_in_days / interval days`. |
| hours  | Elapsed hours / interval hours: (current total hours − hours baseline) / `hours_interval`. Equivalently `1 − due_in_hours / hours_interval`. |
| expiry | Elapsed days / shelf life left when fitted: (today − date fitted) / (expiry date − date fitted), in whole calendar days counted like `due_in_days`. The date fitted is the latest intervention's `date`. |

For an expiry task:

- Only the **current expiry date** (no intervention yet): there is no date fitted, so **no urgency**. The task ranks after the tasks with the same status that have one.
- No expiry date at all: the task is incomplete and has **no urgency**.
- A part **fitted already expired** (expiry date on or before the date fitted) has no shelf life to divide by. Its urgency is the **largest number the API can carry** (`1.7976931348623157e308`, the largest double), so it ranks at the top of the overdue tasks. Such a task is always overdue.

- Both rules apply: the **greater** of the two fractions. The task is due when either interval is reached first, so it is as far through its cycle as its furthest rule. This is usually the driving trigger's fraction, but not always: a task due soon by hours whose months rule is still OK, yet further through its interval, takes its urgency from months.
- One rule applies: its fraction.
- No rule applies (see [Driving trigger and amount](#driving-trigger-and-amount)): `urgency` is absent.
- A rule whose interval is not positive (the API refuses it, but a task saved before #203 can have one) gives no fraction.
- A months rule with **no date baseline** (never performed, equipment without a `commissioned_at`) gives no fraction either: there is nothing to measure elapsed time from. The urgency then comes from the hours rule if it applies and has a fraction, and is absent otherwise. The task is incomplete (or overdue, if its hours rule is), and in the ranking it comes after the tasks of its status that have an urgency, then by name.
- An hours rule with **no reading** gives no fraction: the urgency then comes from the months rule if it has one, so an incomplete task can have one.

The fraction is not rounded or clamped: it is negative when the baseline is ahead of now, e.g. a `commissioned_at` in the future, or a current reading below the hours baseline after a meter correction. Such a task simply ranks lower.

It is computed once, with the rest of the Due status. Clients rank tasks with it and never derive urgency from dates or hours themselves.

### Ranking tasks by urgency

Every place that orders tasks, or picks the most urgent one, uses this order, most urgent first:

1. **`due_status`**: overdue, then **incomplete**, then due soon, then OK, then none (the tasks of a [decommissioned](#decommissioned-equipment-never-due) equipment, which are therefore in name order). Incomplete comes after every overdue task and before every due-soon task: a value is missing, not late, yet it needs the user before a due-soon task does.
2. **`urgency`**, highest first. A task without `urgency` comes after those with one, within the same status. This is where most incomplete tasks land: an expiry task with no date, a months task with no starting point.
3. **`name`**, alphabetically, then **`id`**, ascending. Two tasks never tie, so the order is total and the same on every load.

The status comes first so the order always agrees with it: an overdue task ranks above every incomplete task, an incomplete task above every due-soon task, and a due-soon task above every OK task, whatever their fractions. The fraction alone would not guarantee this, because the [due-soon window](#due-soon-window) has a maximum. A task due soon by hours on a 100 h interval can be at `0.92` while an OK task on a 10-year interval is at `0.99`.

Where it applies:

- **Home**: Do next, and each section of the Can't do yet page ([gui/dashboard.md](./gui/dashboard.md)).
- **Equipment page**: its maintenance program ([gui/tasks.md](./gui/tasks.md)).
- **Log work**: the tasks to tick ([gui/interventions.md](./gui/interventions.md)).
- **Equipments list**: the due-soon task a card names is the first in this order ([gui/equipments.md](./gui/equipments.md#card)).

### Date baseline precedence

The date a time-based interval is counted from — and therefore the "next due" date — is resolved in this order:

1. **The most recent intervention's `date`** on that task — the task was actually performed then.
2. **The equipment's `commissioned_at`**, when it is set and is a valid `YYYY-MM-DD` date — the equipment has been in service (and therefore accumulating wear) since then, even though nothing has been logged yet.

If neither exists, there is **no date baseline**: there is no way to know when the task is due, so it is reported **Incomplete** (`date_baseline`) and has no "next due" date. The app never invents one. It was reported Overdue before ADR 0010.

The equipment's `created_at` is **never** used as a baseline. It is only the moment the record was entered into this app, which says nothing about when the equipment entered service or when the task was last done.

A `commissioned_at` that is absent, empty, or unparseable is treated as unset. It must never be treated as a zero date.

The `next_due_date` is the date baseline plus `months_interval` calendar months, on the same day of the month, computed on the calendar date itself. When that day does not exist in the target month, it is the **last day of that month**, never a day of the month after: Jan 31 + 1 month = Feb 28 (Feb 29 in a leap year), Aug 31 + 6 months = Feb 28, Feb 29 + 12 months = Feb 28.

### Hours baseline

The hour-meter baseline is the [total hours](#total-hours) at the `hours_at` of the most recent intervention on that task **that has a reading**. Interventions logged without `hours_at` are skipped here; they still set the [date baseline](#date-baseline-precedence).

**The hours rule counts in total hours**, so a baseline taken on an old counter compares with a reading on the new one. `next_due_hours` is the hours baseline plus `hours_interval`, in total hours; `due_in_hours` is `next_due_hours` minus the equipment's current total hours. A task done at 1380 h on the old counter of the [example](#total-hours), every 100 h, is due at 1480 h total, which is 46 h on the new counter. Checked at 16 h on the new counter (1450 h total), it is 70 h old and due in 30 h. Without a replacement, total hours equal readings and nothing changes.

- Never performed: `0`.
- Performed, but no intervention has a reading: there is **no hours baseline**. The hours rule then gives no `next_due_hours`, no status, no `due_in_hours` and no urgency. The task's status comes from the months rule if it has one, and is OK otherwise, until a reading is logged. This stays as it is: it is not one of the [incomplete](#incomplete) cases. It is the one place where a missing value still gives no status, and it is left for a later decision.

`commissioned_at` plays no part here — an hour-meter reading, not a date, is what an hour-based interval is measured against.

## Upgrade (schema 18): the redesign

Schema 18 (v3.0.0) adds, with no change to any existing row:

- `tasks.aside_reason`, `aside_note`, `aside_until`, `aside_since` (`TEXT`, null): no task is set aside after the upgrade;
- the [`equipment_photos`](#equipment_photos) table, empty: every equipment keeps showing its emoji;
- `spaces.drawing` (`TEXT`, `none`): see [spaces.md](./spaces.md#drawing).

Like every migration, it runs once, after the startup backup, and an older binary refuses the upgraded database.

## Upgrade (schema 19): the upload key of an intervention photo

Schema 19 (#363) adds `intervention_files.upload_key` (`TEXT`, null): a random key the browser makes when the photo is chosen in Log work, stored with the photo and answered in its `File`, so **Try again** tells a photo already sent from a new one by the key, not by downloading the stored bytes. Existing rows keep none. A copy to another intervention carries the same key.

## Upgrade (schema 20): several photos per equipment

Schema 20 (#365) rebuilds [`equipment_photos`](#equipment_photos) without its one-row-per-equipment limit and adds `position`, `is_main` and `copied_from`. Every existing photo becomes its equipment's main photo, at position 0, so nothing changes on screen. Its `copied_from` stays null: a photo copied from a job before the upgrade still shows beside its original.

## File attachment tables

See [file-storage.md](./file-storage.md) for the full storage design.

### `equipment_files`

Documents (manuals, invoices, warranties) attached to an equipment.

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `equipment_id` | int | yes | FK → equipment.id |
| `file_path` | string | yes | PK. Relative path to the file (e.g. `files/equipments/12/files/abc123.pdf`) |
| `original_name` | string | yes | The name the file was uploaded under |
| `uploaded_at` | timestamp | yes | |

### `equipment_photos`

The photos of an equipment's own. Added by schema 18 with one at most, any number since schema 20.

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `equipment_id` | int | yes | FK → equipment.id |
| `file_path` | string | yes | PK. Relative path to the file (e.g. `files/equipments/12/photo/abc123.jpg`) |
| `original_name` | string | yes | The name the file was uploaded under |
| `uploaded_at` | timestamp | yes | |
| `position` | int | yes | Its place in the order the user chose, from 0 |
| `is_main` | bool | yes | Whether it is the main photo. One per equipment at most, kept by a partial unique index |
| `copied_from` | string | no | The `file_path` of the task or intervention photo it was copied from; null for an upload |

### `task_files`

Photos attached to a task (#26). Added by the schema 15 migration; an empty table, so the upgrade changes no row and is forward-only like every other.

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `task_id` | int | yes | FK → tasks.id |
| `file_path` | string | yes | PK. Relative path to the file (e.g. `files/equipments/12/tasks/7/abc123.jpg`) |
| `original_name` | string | yes | The name the file was uploaded under |
| `uploaded_at` | timestamp | yes | |

### `intervention_files`

Photos attached to an intervention.

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `intervention_id` | int | yes | FK → interventions.id |
| `file_path` | string | yes | PK. Relative path to the file (e.g. `files/equipments/12/interventions/42/abc123.jpg`) |
| `original_name` | string | yes | The name the file was uploaded under |
| `uploaded_at` | timestamp | yes | |
| `upload_key` | string | no | The browser's random key (#363), added by schema 19; null for rows that predate it and for uploads without one |

## Calendar dates and timestamps

Fields typed `date` in the tables above are **calendar dates**. Fields typed `timestamp` are **moments in time**.

| Kind | Fields | What it is |
|------|--------|------------|
| Calendar date | Equipment `commissioned_at`, Equipment `decommissioned_at`, Intervention `date`, Intervention `expiry_date`, Task `current_expiry_date`, a task's `set_aside.until` and `since`, a task's `next_due_date` | A day on the calendar (`YYYY-MM-DD`), with no time of day and no timezone |
| Timestamp | `created_at`, `updated_at`, `hours_updated_at`, `uploaded_at` | A moment in time |

**A calendar date is a plain `YYYY-MM-DD` date end to end**: in the API (`format: date`), in storage (a `TEXT` column holding `YYYY-MM-DD`), in the backend (the date is parsed and compared as a date, month arithmetic included) and in the frontend (a `YYYY-MM-DD` string, see below). It is never converted to a moment and back. A request that sends anything else for a calendar date (a timestamp such as `2026-06-24T22:00:00Z`, a date with a time) is rejected with "`<field>` must be a YYYY-MM-DD date" and stores nothing. See [ADR 0009](./adr/0009-calendar-dates-are-plain-dates.md).

- **The date the user picks is the date every page shows**, whatever the browser's timezone. Saving a form without touching its date keeps that date.
- **"Today"**, the default date of a new intervention (including one opened from Done), is today in the user's timezone, not in UTC. The edit form refuses an intervention date after that day.
- **The API refuses an intervention date in the future** only when it is in the future everywhere: after today in UTC+14, like the [decommissioning date](#decommissioning). It never refuses the user's today. The message stays "intervention date cannot be in the future".
- A **timestamp** is shown in the user's timezone: a file uploaded at 00:30 local time on 14 May shows as uploaded on 14 May.
- The frontend handles calendar dates in one module, `frontend/src/lib/calendar-date.ts`: today's default, form value and request value. Their display, like every format, is in `frontend/src/lib/locale.ts` ([gui/design.md](./gui/design.md#dates-and-numbers)). Timestamps have their own helpers in `frontend/src/lib/timestamp.ts`. Every calendar date of the API is `format: date`, so the module has no timestamp handling in it.
- Every page and component reads the equipments, tasks, interventions, groups, files and backups it loads through one module, `frontend/src/lib/rows.ts`: it turns each of them into a display row whose calendar dates are `YYYY-MM-DD` days and whose timestamps are ISO strings, so a field reads the same way on every screen.

### Upgrade (schema 14): intervention dates become plain dates

Before schema 14 the intervention `date` was stored as a timestamp: the browser sent the **local midnight of the picked day**, as a UTC instant. Someone in France (UTC+2) who picked 25 June stored `2026-06-24T22:00:00Z`; someone in New York (UTC−4) stored `2026-06-25T04:00:00Z`. The other calendar dates (`commissioned_at`, `decommissioned_at`, `expiry_date`, `current_expiry_date`) were already stored as `YYYY-MM-DD` text and are **not touched** (a value that is somehow longer than ten characters is cut to its first ten).

The upgrade turns each stored intervention timestamp into a date by **rounding it to the nearest UTC midnight, with a timestamp at exactly noon UTC keeping its own UTC date**: add 11 hours 59 minutes to the instant, then take its UTC date (SQLite: `date(date, '+11 hours', '+59 minutes')`).

| Picked in | Stored instant | + 11 h 59 min | Date after the upgrade |
|-----------|----------------|---------------|------------------------|
| UTC+2, picked 25 June | 2026-06-24 22:00Z | 2026-06-25 09:59Z | 2026-06-25 |
| UTC, picked 25 June | 2026-06-25 00:00Z | 2026-06-25 11:59Z | 2026-06-25 |
| UTC−5, picked 25 June | 2026-06-25 05:00Z | 2026-06-25 16:59Z | 2026-06-25 |
| UTC−11, picked 25 June | 2026-06-25 11:00Z | 2026-06-25 22:59Z | 2026-06-25 |
| noon UTC, 13 September | 2023-09-13 12:00Z | 2023-09-13 23:59Z | 2023-09-13 |
| UTC+12, picked 25 June (accepted limit) | 2026-06-24 12:00Z | 2026-06-24 23:59Z | 2026-06-24 |

- **Why not plain "+12 hours".** Older versions and an import stored dates at **12:00:00Z**, and the old frontend showed the UTC date of those. In the maintainer's real data 331 of 357 interventions are stored that way. "+12 hours" would have moved each of them one day later, so the rule stops one minute short of the next midnight: a timestamp at noon UTC keeps its day, every other time goes to the nearest UTC midnight.
- **The date the user currently sees does not change**, for every timezone from UTC−12 to UTC+11, and for the rows stored at noon UTC. The old frontend showed the local day of the stored instant, which is the day that was picked, and the rounding gives that day back.
- **Edge cases outside that range.** UTC+12 (Auckland and Fiji in their standard time, Kamchatka) picks local midnight at 12:00Z the day before, the very instant of a noon-UTC row, which cannot be told apart from it: its intervention dates move one day early. UTC+13 and UTC+14 (Samoa, Tonga, Kiribati's Line Islands) pick local midnight at 11:00Z or 10:00Z the day before, which rounds to the day before the one picked: one day early too. No rule can serve all 27 offsets, because the stored instants of UTC+14 and UTC−11 are 25 hours apart, and the real data decided which limit to accept.
- **A row that was not stored at local midnight** (a client of the API, a script, the seed data, which sent "now minus N months") becomes the date of the nearest UTC midnight to its instant, which can be the day after its UTC date: 14:00Z rounds to the next day. Such data has no picked day to preserve; the seed is changed to send plain dates.
- **No timezone is needed**, so the upgrade works on a database moved between machines, and it is the same whatever the timezone of the server.
- The upgrade is one transaction, and the startup backup is taken before it like for every migration. It is forward-only: an older binary refuses a schema 14 database.
- Interventions keep their `id`, order and photos; only the `date` column changes type (to `TEXT`).

After the upgrade the Due status counts months on these dates. A task whose last intervention was entered east of UTC no longer has its next due date one day early.
