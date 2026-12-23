# Tasks (Maintenance Program)

Tasks define **what** maintenance is required on an equipment and **when** it triggers. Tasks live inside an equipment.

## Where it lives

The Tasks tab inside an **equipment detail** screen. There is no global tasks view.

## Purpose

- Define the recurring maintenance items for the equipment (oil change, filter check, inspection, etc.).
- See the current due status of each task at a glance.

## Content

A list of tasks for this equipment, each row showing:

- **Name** of the task.
- **Trigger summary**: e.g. *"Every 100 h or 6 months"*, *"Every 12 months"*. An expiry task reads *"On expiry date"*.
- **Urgency indicator**: color + status label + timing text, same as the dashboard (see [dashboard.md](./dashboard.md#timing-text)). An OK task shows *"OK"* only. An [incomplete](../data-model.md#incomplete) task reads *"Incomplete — "* followed by what it lacks, e.g. *"Incomplete — no expiry date"*.
- **Fill-in links** (incomplete tasks only), one per missing value, right under the indicator, as in [Incomplete equipment](./equipments.md#incomplete-equipment): **"Set expiry date"** (opens the task's edit form), **"Set commissioning date"** (opens the equipment's edit form at the date of commissioning), **"Enter reading"** (opens the [Update hours](./equipments.md#flow-update-hour-meter) form). **Done** is a way to fill the first two as well: the intervention carries the expiry date, or is the first one.
- **Last intervention**: its date, then its reading when it has one (*"2026-03-27 • 380 h"*), or *"never"*.
- **Photo count**, when the task has photos: *"📷 2 photos"* (*"📷 1 photo"*), on the line of the last intervention. Nothing when there are none. It is text, not a control: the photos are opened from **Edit**.
- Quick actions:
  - **"Done"** → opens the intervention form prefilled to mark the task done: the task selected, today's date, the equipment's current reading (see [interventions.md](./interventions.md#opened-from-done-marking-a-task-done)). Once saved, the list refreshes with the task's new status and last date.
  - **Edit** / **Delete** task.

Tasks are in [urgency order](../data-model.md#ranking-tasks-by-urgency) by default: overdue first, then incomplete, then due soon, then OK, and within each the task furthest through its interval first.

On a [decommissioned](../data-model.md#decommissioning) equipment, its tasks are never due: rows show **no urgency indicator**, and they are in name order. **Done**, **Edit** and **Delete** stay, so past work can still be logged.

A prominent **"+ Add task"** button on the tab.

## Task form (create / edit)

Fields:
- **Kind** (create only): **Interval** (default) or **Expiry date**, two radio buttons. The kind cannot be changed later, so the edit form does not show the choice; it shows the kind as text instead (*"Interval task"* / *"Expiry task"*). See [data-model.md](../data-model.md#task-kinds).
- **Name** (required)
- **Description** (optional)
- Interval tasks:
  - **Hours interval** (optional, integer ≥ 1) — only shown if the equipment tracks hours.
  - **Months interval** (optional, integer ≥ 1)
- Expiry tasks:
  - **Current expiry date** (optional, date): the expiry date of the part already fitted. Shown only while the task has no intervention (always on create). Left empty, the task is [incomplete](../data-model.md#incomplete) until a part is logged. Logging a replacement clears it, so after every intervention is deleted the field is empty again and the task is incomplete until it is filled. Hint under the field: *"Leave empty if you don't know it yet. The task will show as incomplete until you enter it."*

Validation rules:
- Interval task: at least one of `hours_interval` or `months_interval` must be provided, among the fields the form shows.
- An interval is a whole number, 1 or more, written in digits. A field that holds anything else (a decimal such as `1.05` or `3.0`, `0`, a negative number such as `-05`, an exponent such as `1e3`, or a number too large to store exactly) keeps it as typed, key by key, shows *"A whole number, 1 or more."* under it, and the task cannot be saved: the form never rounds the value nor drops it. A leading zero is fine (`05` is 5).
- If the equipment does not track hours, the hours field is hidden and cannot be set.
- A task that had an hours interval when its equipment's hour-meter was turned off **keeps it**, hidden: Edit task neither shows it, nor checks it, nor sends it, so editing such a task never fails because of it. It does not count as the task's one interval (with no months interval the task cannot be saved until one is entered), and a stored value that is not an interval (e.g. a negative one) never blocks the save. Turning the hour-meter back on shows it again.
- Expiry task: only the name is required.

At the bottom of the form, after the fields, the task's [photos](#photos-issue-26): the grid once the task is saved, a hint on a new task.

## Empty state

When an equipment has no tasks yet:
- Message: *"No maintenance tasks yet for this equipment."*
- CTA: a link **Add the first task**.

## User flows

### Flow: Add a task
1. From the equipment's Tasks tab, user taps **"+ Add task"**.
2. Task form opens.
3. User picks the kind, fills name, optional description, and at least one interval (interval task) or, optionally, the current expiry date (expiry task).
4. On save, the task appears in the list with status computed from the equipment's commissioning date (no interventions yet); if the equipment has no commissioning date, a time-based task is shown as incomplete (*"Incomplete — never done, no commissioning date"*). An expiry task's status comes from its current expiry date (*"Due soon — Expires in 12 days"*); without one it is shown as incomplete (*"Incomplete — no expiry date"*). A task with an hours interval on an equipment with no reading is incomplete too (*"Incomplete — no hour-meter reading"*).

### Flow: Edit a task
1. User taps Edit on a task row.
2. Same form opens, prefilled.
3. On save, the task is updated; due status is recomputed.

### Flow: Delete a task
1. User taps Delete on a task row.
2. Confirmation modal: warns that all interventions recorded for this task will be deleted, and that the photos of the task and of those interventions go with them.
3. On confirm, the task, its photos, its interventions and their photos are removed.

### Flow: Mark a task as done
1. User taps **Done** on a task row.
2. The intervention form opens with the task selected (the equipment picker is hidden on Equipment detail), today's date and the equipment's current reading.
3. User taps **Save**. The form closes and the Tasks tab refreshes.

See [interventions.md](./interventions.md#opened-from-done-marking-a-task-done).

## Photos (issue #26)

A task can have photos attached (e.g. a diagram of where the part is, a reference image, the state of the part). Photos are attached in the task form once the task is saved, as for an [intervention](./interventions.md#photos-issue-25): adding a task shows a hint to save first; editing a task shows its photos. The form is the same on a [decommissioned](../data-model.md#decommissioning) equipment, whose tasks keep their photos.

- The task row shows a photo count badge when photos are present (e.g. *"📷 2 photos"*), see [Content](#content).
- The task form shows, at the bottom, a **Photos** section with a photo grid and an **"+ Add photo"** button. A photo is a JPEG, PNG, WebP or GIF image of up to 10 MB. A new task shows *"Save the task to attach photos."* in its place.
- Each photo is **saved immediately**, whatever the form's Save or Cancel, and the section says so (*"saved immediately"*): the photos belong to the saved task, not to the form. Cancel keeps them. The count on the row follows once the form closes.
- A refused upload shows the server's reason in a red banner above the grid, e.g. *"file exceeds the 10 MB limit"* or *"only JPEG, PNG, WebP and GIF images are allowed"*. The generic *"Failed to upload photo"* shows only when the response gives no reason (e.g. the server is unreachable).
- Each photo can be deleted individually, after a confirmation (*"Delete this photo? This cannot be undone."*).
- Tapping a photo opens it full-screen.
- A photo whose file is gone from the server shows a *"Photo missing on server"* placeholder instead of a broken image. It does not open full-screen and can still be deleted.
- Task photos are not part of the [Markdown export](#export-tasks) and not printed in the [equipment report](./report.md).

It is the same section as the intervention form's: one component for both, which differ only by the owner whose photos they list.

See [file-storage.md](../file-storage.md) for the storage design and the API.

## Export tasks

The user can copy a chosen set of the equipment's tasks, each with its last intervention, as a **Markdown table**, e.g. to paste into a message, a note or a work order.

### Entry point

An **"Export"** button next to **"+ Add task"**. It is not shown when the equipment has no tasks. A **"Report"** link-button sits between them: it opens the [equipment report](./report.md), a printable document of the tasks to do. Like Export, it is not shown when the equipment has no tasks.

### Export dialog

The button opens a dialog titled *"Export tasks"*:

- A **shortcut bar**: **All**, **Overdue**, **Incomplete**, **Due soon**, **None**. Each one **replaces** the current selection:
  - **All** selects every task.
  - **Overdue** selects exactly the overdue tasks, **Incomplete** exactly the incomplete ones, and **Due soon** exactly the due-soon ones. An OK task is selected by none of them.
  - **None** clears the selection.
- The **task list**: one checkbox per task, with its name and urgency indicator (as on the row), in the same order as the Tasks tab. The user can tick or untick any task after using a shortcut.
- The dialog **opens with every task selected**.
- On a [decommissioned](../data-model.md#decommissioning) equipment, its tasks have no due status: **Overdue**, **Incomplete** and **Due soon** are disabled, and no urgency indicator is shown.
- A footer with the count (*"2 selected"*), **Cancel** and **"Copy (2)"**. Copy is disabled while nothing is selected.

### The Markdown

A heading, a blank line, then one table row per selected task, in the dialog's order:

```
## 🔧 Main Engine — maintenance tasks (2026-11-29)

| Task | Description | Trigger | Status | Next due | Last done | Hours at last | Expiry date fitted | Location | Performed by | Comments |
|---|---|---|---|---|---|---|---|---|---|---|
| Oil change | 15W40 | Every 100h or 6mo | Overdue — 3d ago | 2026-11-26 • 1 300 h | 2026-05-26 | 1 200 h |  | Marina X | Self | Filter changed too |
```

| Column | Content |
|--------|---------|
| Task | The task name |
| Description | The task description |
| Trigger | The trigger summary, as on the row (*"Every 100h or 6mo"*, *"On expiry date"*) |
| Status | The urgency text, as on the row (*"Overdue — 3d ago"*, *"Incomplete — no expiry date"*, *"OK"*) |
| Next due | `next_due_date` and/or `next_due_hours`, joined by ` • `. Empty for a task that lacks them (an incomplete one with no date). `next_due_hours` is in [total hours](../data-model.md#total-hours): once the equipment has an hour-meter replacement it reads *"3 000 h total"* |
| Last done | The date of the task's last intervention, or *"never"* |
| Hours at last | Its `hours_at` |
| Expiry date fitted | Its `expiry_date` (expiry tasks) |
| Location, Performed by, Comments | Its fields of the same name |

- The heading carries the equipment's icon and name, and the day of the export.
- **A column that is empty in every exported row is left out**, e.g. the hours columns on an equipment without an hour-meter, or Status on a decommissioned one. Task and Last done are always present.
- Dates are written YYYY-MM-DD and hours in the browser's number format, as everywhere else in the app (the display settings of [localisation.md](../localisation.md) are not built yet).
- Cell text is made table-safe: `\` and `|` are escaped (`\\`, `\|`), and line breaks become `<br>`.
- Photos are not exported.

### Copy

**Copy** writes the Markdown to the clipboard, closes the dialog, and shows *"Copied 2 tasks to the clipboard"*.

The clipboard is only available over HTTPS or on `localhost`. When the write fails (e.g. a self-hosted instance reached over plain `http` on the LAN), the Markdown is **downloaded as a file** instead, named after the equipment (`main-engine-tasks.md`), and the message says *"Clipboard unavailable — downloaded main-engine-tasks.md"*. The file name keeps the letters and digits of the equipment's name in any script; a name with none gives `equipment-tasks.md`.

## Layout sketch

Desktop and tablet (≥ 640 px):
```
+------------------------------------------------------+
|  ← Main Engine                                       |
|  [ Tasks ]  History  Documents  Info                 |
+------------------------------------------------------+
|                                          [+ Add task]|
|  Oil change                         [Done][Edit][Del]|
|  🔴 Overdue — 3d ago                                 |
|  Every 100h or 6mo  · Last: 2026-04-12               |
|                                                      |
|  Brake check                        [Done][Edit][Del]|
|  🔷 Incomplete — never done, no commissioning date   |
|  [Set commissioning date]                            |
|  Every 12 months    · Last: never                    |
|                                                      |
|  Filter check                       [Done][Edit][Del]|
|  🟡 Due soon — in 12d                                |
|  Every 12 months    · Last: 2026-01-25               |
+------------------------------------------------------+
```

Mobile (< 640 px) — actions wrap below the task info:
```
+-----------------------------+
|  Oil change                 |
|  🔴 Overdue — 3d ago        |
|  Every 100h or 6mo          |
|  Last: 2026-04-12           |
|            [Done] [Edit][Del]|
+-----------------------------+
```
