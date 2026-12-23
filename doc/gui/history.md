# History

A **global, chronological view of all interventions** across every equipment. Reachable from the main navigation.

A per-equipment history also exists inside each equipment's detail screen (History tab). The two share the same row layout.

## Purpose

- Browse what has been done, when, and on what.
- Edit or correct a past intervention.
- Manually log an intervention (e.g. backdated entry) via **"+ Log intervention"**.

## Content

A reverse-chronological list of interventions. Each row shows:

- **Date** (primary).
- **Equipment name**.
- **Task name**.
- **Hours** at the time (if applicable).
- **Location** (if any).
- **Comments** (truncated on a wide screen, full text on hover; shown whole on a phone).
- Actions: **Edit**, **Delete**.

Exceptional interventions (logged without a task) appear in the list like any other entry — they are **not** visually distinguished from standard interventions.

[Hour-meter replacements](../data-model.md#hour-meter-replacement) are exceptional interventions too. Their *Hours* read *"1 434 h → 0 h"*: the old counter's last reading, then the new counter's first.

Once an equipment has a replacement, every hours value of its rows is followed by its [total hours](../data-model.md#total-hours) (`hours_total`), e.g. *"2 h (total 1 436 h)"*, and a replacement's *"1 434 h → 0 h (total 1 434 h)"*. Rows of equipments with no replacement are unchanged.

## Responsive layout

The history list adapts to the viewport, with a single breakpoint at **768px**:

- **Tablet and desktop (≥ 768px): plain table.** A bordered table with a header row (**Date · Equipment / Task · Details**, with an empty cell above the actions; **Task** on an equipment's History tab) and a single divider between rows — no per-row card chrome. The *Details* column holds the combined meta string (hours · location · performed-by · comments · photo count), truncated with ellipsis; the full text remains available via the row's `title` on hover. Columns stay aligned across all rows.
- **Mobile (< 768px): cards.** Each entry stays a stacked card (task + actions on top, date below, details wrapping underneath). The table header is hidden. This is the current mobile layout, unchanged.

Both the global History screen and the per-equipment History tab use this same responsive behaviour.

## Filters

A simple filter bar above the list:
- **Equipment** (single select, default: all). It also offers the [groups](../data-model.md#group): *"All equipments"*, then a **Groups** heading with each group (icon and name, alphabetically), then an **Equipments** heading with each equipment (alphabetically). The Groups heading is left out when there is no group.
  - Picking an **equipment** shows its interventions.
  - Picking a **group** shows the interventions of **all the equipments in that group now**. Group membership is not recorded on interventions: an equipment moved to another group takes its whole history with it. An empty group shows *"No interventions match your filters."*
  - A [decommissioned](../data-model.md#decommissioning) equipment is still listed, in its alphabetical place, marked *"Old dinghy (decommissioned)"*. Its interventions stay in the list, unfiltered, and a group's include them: it keeps its group.
- **Date range** (from / to).

The per-equipment History tab has the equipment filter implicit (pinned).

## Empty state

- Global, no interventions and no filter set: *"No interventions logged yet. Once you mark tasks as done, they'll appear here."* + CTA **"+ Log intervention"**. When there is no equipment either, the message reads *"No interventions logged yet. Once you add equipments and mark tasks as done, they'll appear here."*, since an intervention needs an equipment; the CTA stays.
- Global, a filter set (equipment, group or date) that matches nothing, including when nothing is logged: *"No interventions match your filters."*
- Per equipment, no interventions: *"No history yet for this equipment."* + CTA **"+ Log intervention"**.

## User flows

### Flow: Inspect or edit a past intervention
1. User opens History (global or per-equipment).
2. Scrolls/filters to find the entry.
3. Taps **Edit** on the row → the full form opens.
4. On save, next-due dates are recomputed. A higher hours value, read on the counter in use now, raises the equipment's reading; a lower one never lowers it, and may ask whether to keep or correct it (see [interventions.md](./interventions.md#reading-in-doubt-after-a-delete-or-an-edit)).

### Flow: Backdated intervention
1. User taps **"+ Log intervention"** in the History screen.
2. Full intervention form opens (see [interventions.md](./interventions.md)).
3. User picks equipment, task, sets an older date, fills the rest, saves.

## Layout sketch

### Tablet / desktop (≥ 768px) — table

```
+----------------------------------------------------------------+
|  History                                  [+ Log intervention]  |
+----------------------------------------------------------------+
|  Equipment: [ All ▾ ]   Date: [ — to — ]                       |
+----------------------------------------------------------------+
|  Date         Equipment / Task   Details                       |
|----------------------------------------------------------------|
|  2026-04-12   Oil change         1245 h · Marina X   [Edit][×] |
|  2026-01-25   Filter check       1180 h              [Edit][×] |
+----------------------------------------------------------------+
```

### Mobile (< 768px) — cards

```
+------------------------------------------+
|  History            [+ Log intervention] |
+------------------------------------------+
|  Oil change                   [Edit] [×] |
|  2026-04-12                              |
|  1245 h · Marina X                       |
|  ----------------------------------------|
|  Filter check                 [Edit] [×] |
|  2026-01-25                              |
|  1180 h                                  |
+------------------------------------------+
```
