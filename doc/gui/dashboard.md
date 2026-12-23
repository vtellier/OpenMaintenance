# Dashboard

The Dashboard is the **landing screen** of the app. Its purpose is to answer: *"What do I need to take care of?"*

## Purpose

- Surface **overdue**, **incomplete** and **upcoming** maintenance tasks across all equipments. An incomplete task is one the app cannot date because a value only the user can give is missing (see [data-model.md](../data-model.md#incomplete)).
- Let the user quickly **log an intervention** for any due task.
- Remind the user to **keep the hour-meters fresh** on hour-tracked equipments, so hour-based due dates remain accurate.

## Content

### Hour-meter freshness banner (top of screen)

Shown whenever **at least one equipment in service** has `tracks_hours = true`. The banner exists to nudge the user — without an up-to-date hour-meter, the app cannot reliably compute when hour-based tasks are due. A [decommissioned](../data-model.md#decommissioning) equipment is left out: its tasks are never due, so its hour-meter no longer matters.

Banner content:
- Title: *"Keep your hour-meters fresh"* (or similar).
- For each hour-tracked equipment in service, a row showing:
  - Equipment name (clickable → equipment detail).
  - Current hours value: the reading of the counter in use now, never the total hours, since it is what the user compares with the counter.
  - Relative time since `hours_updated_at` (e.g. *"updated 3d ago"*, *"updated 2mo ago"*, *"updated never"*).
  - An **"Update"** button → opens the hours update form (see [equipments.md](../gui/equipments.md)).
  - A **"Same hours"** button → confirms, in place, that the hour-meter has not changed since the last reading. It refreshes `hours_updated_at` to "now" without changing the value, so the row drops out of the stale list. Used when the equipment simply has not run.
  - An equipment with **no reading yet** is [incomplete](../data-model.md#incomplete). Its row shows an **Incomplete** badge and *"No reading yet"* in place of the value and the relative time. It is not offered **"Same hours"**: there is no reading to confirm, and a reading is never invented. Its row stays, with only the **"Update"** button (labelled **"Enter reading"** on this row), is **never folded away** with the fresh ones, and comes first in the rows.
- Equipments whose `hours_updated_at` is older than the **staleness threshold** (7 days, fixed for now; see [Future settings](./settings.md#future-settings-out-of-scope-for-v1)) are visually emphasized (e.g. amber/red highlight, bold relative time), and more strongly after 30 days.
- Rows are sorted by `hours_updated_at` ascending (oldest first), the equipments with no reading first.

The banner is collapsible. Equipments with fresh hour-meters can be folded away while stale ones remain expanded.

### Upcoming tasks

Upcoming tasks are **grouped by equipment**. Within each equipment block, tasks are in [urgency order](../data-model.md#ranking-tasks-by-urgency): overdue first, then incomplete, then due soon, and within each the task furthest through its interval first, whether it is counted in months or in hours. The blocks are ordered by their most urgent task, compared the same way.

For each equipment block:
- Equipment name (clickable → equipment detail).
- Optional hour-meter value (if the equipment tracks hours).
- A list of its **overdue**, **incomplete** and **due-soon** tasks. Tasks that are OK are not shown here.

For each task row:
- Task name.
- Urgency indicator: **color** (red = overdue, blue-grey = incomplete, amber = due soon) + status label + **timing text** (see below), e.g. *"Overdue — 3d ago"*, *"Incomplete — no expiry date"*, *"Due soon — in 12d"*, *"Due soon — in 80 h"*. Incomplete is never red: the task is not known to be late. The label carries the meaning; the color is never the only signal.
- Quick action: **"Done"** button → opens the intervention form prefilled to mark the task done: its equipment and task selected, today's date, the equipment's current reading (see [interventions.md](./interventions.md#opened-from-done-marking-a-task-done)).

#### Timing text

The relative time after the status label. It is rendered from the task's driving trigger and amount (`due_trigger`, `due_in_days`, `due_in_hours`, see [data-model.md](../data-model.md#driving-trigger-and-amount)), never guessed by the page from the next due date. The Dashboard, the Equipments list card and the Equipment detail Tasks tab all use the same text.

| Driving trigger | Amount                          | Text          |
|-----------------|---------------------------------|---------------|
| months          | `due_in_days` < 0               | *"3d ago"*    |
| months          | `due_in_days` = 0               | *"today"*     |
| months          | `due_in_days` > 0               | *"in 12d"*    |
| hours           | `due_in_hours` rounds below 0   | *"120 h ago"* |
| hours           | `due_in_hours` rounds to 0      | *"now"*       |
| hours           | `due_in_hours` rounds above 0   | *"in 8 h"*    |
| months          | none (no date baseline)         | *"never done, no commissioning date"* |
| expiry          | `due_in_days` < 0               | *"Expired 3 days ago"* (*"Expired 1 day ago"*) |
| expiry          | `due_in_days` = 0               | *"Expires today"* |
| expiry          | `due_in_days` > 0               | *"Expires in 12 days"* (*"Expires in 1 day"*) |
| expiry          | none (no expiry date)           | *"no expiry date"* |
| hours           | none (no reading)               | *"no hour-meter reading"* |

Hours are rounded to the nearest whole hour and use the same number format as the hour-meter value (*"1,500 h ago"*). A task overdue by hours shows the hours, even when its calendar due date is still ahead. A task that has **no amount to show** because a value is missing is **incomplete**, and its text names what is missing instead of an amount. It does not use the driving trigger: it lists every value the task lacks (`missing`), in this order, joined by ` · `:

- no date baseline (never performed, equipment without a commissioning date): *"Incomplete — never done, no commissioning date"*. This replaces *"Overdue — never done"*;
- no expiry date: *"Incomplete — no expiry date"*. This replaces *"Overdue — no expiry date"*;
- no reading on an equipment that tracks hours, for a task with an hours interval: *"Incomplete — no hour-meter reading"*;
- two at once, e.g. *"Incomplete — never done, no commissioning date · no hour-meter reading"*.

The status label is never left dangling. An expiry task's text names the expiry (*"Overdue — Expired 3 days ago"*, *"Due soon — Expires in 12 days"*).

## Filtering / scope

- The dashboard shows only tasks with status **overdue**, **incomplete** or **due soon**.
- Equipments with no due or incomplete tasks are hidden from the dashboard. An equipment whose only missing value is its hour-meter reading has no block: its row in the freshness banner is where it shows.
- A [decommissioned](../data-model.md#decommissioning) equipment is never on the dashboard: its tasks have no due status.

## Empty state

When there is no overdue, incomplete or due-soon task:
- Friendly message: *"You're all caught up. Nothing due right now."*
- If the user has no equipments yet, redirect the message to the Equipments empty state with a CTA: *"Add your first equipment"*.

Note: the hour-meter freshness banner is independent of the tasks empty state. It can be visible even when no tasks are due.

## User flows

### Flow: Log an intervention from the dashboard
1. User sees an overdue, incomplete or due-soon task.
2. User taps **"Done"** on the task row. On an incomplete task, the intervention fills the missing value for an expiry task (its expiry date is required) and for a task with no date baseline (the intervention is the first one). For a missing reading, the hours field is filled in the same form.
3. The intervention form opens with the task's equipment and the task selected (date defaults to today in the user's timezone; hours pre-filled if equipment tracks hours, empty when it has no reading yet; an expiry task's expiry date is empty and required).
4. User taps **Save**. A save the backend refuses keeps the form open and shows the reason.
5. Task disappears from the dashboard (or moves down if other tasks of the same equipment remain).

### Flow: Jump to an equipment
1. User taps the equipment name in a block header.
2. Navigates to the equipment detail screen (Tasks tab).

### Flow: Update an hour-meter from the dashboard banner
1. User sees the freshness banner at the top of the dashboard, with a stale equipment highlighted.
2. User taps **"Update"** on the equipment row.
3. The hours update form opens (same form as the equipment detail screen).
4. User enters the new value and saves.
5. The equipment's `hours` and `hours_updated_at` are updated. Any hour-based task statuses are recomputed.
6. The banner row visually returns to a "fresh" state (or moves to the bottom of the banner).

### Flow: Dismiss the reminder when hours have not changed
1. User sees a stale equipment in the freshness banner but the equipment has not run since the last reading. (An equipment with no reading yet has no **"Same hours"**: its first reading goes through **"Enter reading"**.)
2. User taps **"Same hours"** on the equipment row.
3. The app refreshes `hours_updated_at` to "now", keeping the same `hours` value (no form, no navigation).
4. The row immediately returns to a "fresh" state and folds into the "fresh" group.

## Layout sketch

```
+------------------------------------------------------+
|  Dashboard                                           |
+------------------------------------------------------+
|  ⏱  Keep your hour-meters fresh                      |
|    Outboard   🔷 No reading yet        [Enter reading]|  <- incomplete, first
|    Main Engine    1245 h   updated 2mo ago  [Update] |  <- stale, emphasized
|    Tractor        842 h    updated 3d ago   [Update] |
+------------------------------------------------------+
|                                                      |
|  ● Main Engine                       (1245 h)        |
|    🔴 Oil change         Overdue — 3d ago   [Done]   |
|    🟡 Filter check       Due soon — in 12d  [Done]   |
|                                                      |
|  ● Family Car                                        |
|    🔴 Tire rotation      Overdue — 34d ago  [Done]   |
|    🔷 Brake check        Incomplete — never done,    |
|                          no commissioning date [Done]|
|                                                      |
+------------------------------------------------------+
```
