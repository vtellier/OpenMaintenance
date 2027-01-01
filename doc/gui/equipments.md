# Equipment

Two screens: the **list** of all equipment, and the **page** of a single one. (The code, the API and the addresses keep "equipments".)

## Equipments list

Titled **Equipment**, with **Add** beside the title.

- **Cards**, in a grid: two per row on a phone, as many as fit on a computer.
- **Groups** are **collapsible sections** holding the cards of their equipments. An equipment with **no group** is a card at the top level, before the sections. There is no "No group" section.
- **Order**: the equipments with **no group first**, then the **groups**; each of the two **alphabetically by name**, ignoring case. The cards inside a section are sorted alphabetically too. Equipments with the same name are ordered by creation (`id`). A manual order is out of scope.
- A group is a **plain section**: no box around it, and its cards are as wide as the top-level ones.

### Card

- **Picture**: the [main photo](./photos.md#main-photo), or the emoji.
- **Name**, on two lines at most.
- **One line on how it stands**, the first of these that applies:

  | Case | Line | Color |
  |---|---|---|
  | Decommissioned | "Out of service since 3 Mar 2024", the card dimmed | muted |
  | Overdue tasks, not set aside | "2 overdue" | late |
  | Incomplete tasks | "2 may be overdue" | warning |
  | An hour-meter with no reading | "No reading yet" | warning |
  | A task due soon | "Next on 15 Jan", "118 h left": the most urgent one's [timing text](./dashboard.md#timing-text) | warning |
  | Only set-aside tasks that need something | "Needs a professional", or "3 set aside" when the reasons differ | muted |
  | Tasks, all OK | "Nothing late" | muted |
  | No task | "No maintenance program yet" | muted |

- The card opens the equipment page.

### Section header

- The group's **icon** (emoji, 🗂️ by default), its **name** at section-title size ([design.md](./design.md)) and the **number of its equipments** the section shows: "🗂️ Winches · 4". Its decommissioned ones count only while **Show out of service** is checked.
- The **worst line** among its cards, in the order of the card's table: "3 overdue" (the tasks of all its cards), "1 may be overdue", "No reading yet", or "Due soon". Nothing when all is well. A collapsed group therefore never hides an equipment that needs attention.
- A **⋯** menu with **Rename**, **Change icon** and **Delete** ([Manage a group](#flow-manage-a-group)).
- Clicking the header, outside its menu, collapses or expands the section. A chevron shows which. Sections are **expanded by default**; the choice is remembered **per browser**, for each group.
- An expanded empty group shows "No equipment in this group.", or "All the equipment of this group is out of service." when it is hidden.

### Out of service

[Decommissioned](../data-model.md#decommissioning) equipments are **hidden** by default. **Show out of service (2)**, a checkbox at the top of the list, shows them in their usual place, dimmed. It is there only when there is one, starts unchecked, and is remembered per browser.

### Empty

- No equipment and no group: "Add what you maintain: an engine, a winch, a car, a boiler. Each gets its maintenance program, photos and documents.", with **Add your first equipment**. Empty groups alone are listed as sections.
- Everything out of service and hidden, and no group: "No equipment in service.", with the checkbox.

## Equipment page

Path `/s/:slug/equipments/:id`. Everything about one equipment on one page, with no tabs: on a phone in this order, on a computer in two columns (1 to 5 on the left, 6 to 9 on the right).

```
Computer
+----------------------------------------------------------------+
| < Equipment                                       [edit] [...] |
| +--------------------------+   Photos                          |
| |          photo           |   [ ][ ][ ][ ][ ][ ] All 42 photos|
| +--------------------------+   Documents               [+ Add] |
| Main engine                      Engine manual      PDF 4.7 MB |
| 4JH45, 45 hp diesel.           Done before          [Log work] |
| Hour meter  512 h   [Update]     Engine oil...          24 Apr |
| Maintenance program     [+ Add]  See all in the history        |
|   Engine oil & filter  32 h over About                         |
|   Fuel filter             15 Jan   In service since 3 May 2009 |
| [ Report ] [ Export ]                                          |
+----------------------------------------------------------------+
```

1. **Picture**: the [main photo](./photos.md#main-photo), or the emoji with **Add its photo**.
2. **Name**, then the **notes** (the description) as muted text at the body's size — 16 px ([design.md](./design.md#type-shape-and-pictures)) — right under it, with their line breaks and their web addresses as links. "Out of service since 3 Mar 2024" when it is.
3. **Hour meter** (only when it tracks hours): "512 h, read 12 days ago", with **Update**. In the `warning` color after 7 days, on an equipment in service. "No reading yet" with **Enter the reading** when there is none. Once it has a [replacement](../data-model.md#hour-meter-replacement), the total follows: "1,491 h, 2,925 h in total".
4. **Maintenance program**, "What the manufacturer asks for, and how often.", with **Add**: the [task rows](./tasks.md#task-row).
5. **Report** and **Export** ([tasks.md](./tasks.md#export-tasks)).
6. **Photos**, with **Arrange** and **Add a photo**: its own in [their order](./photos.md#order-of-the-photos), then its tasks' and its past work's, newest first ([photos.md](./photos.md#photo-grid)). "No photos yet. Those you add to tasks and past work appear here too."
7. **Documents**, with **Add** ([photos.md](./photos.md#documents)). "No documents yet. Its manual is a good start."
8. **Done before**: the 6 latest interventions, of any kind, with **Log work**, then **See all in the history**, which opens [History](./history.md#filters) for this equipment. "Nothing logged yet." Each row holds a picture (the job's first photo, or a check mark, with [the photo count](./photos.md#where-they-show) when the job has 2 or more), what was done, the start of its comment and the date on the right — no equipment name, the page being about it — and the whole row opens the [past-work page](./history.md#past-work-page), where editing and deleting live.
9. **About**: in service since, out of service since, group, and the day it was added. A date that is not given is left out, except **In service since** while a task lacks its starting point: "Not given", with **Give the date**.

- **Edit** opens the [edit form](#flow-add-or-edit-an-equipment). **⋯** holds **Edit**, **Report**, **Export tasks**, **Correct the reading** and **Hour meter replaced** (both only when it tracks hours, and **Correct the reading** only when it has a reading), and **Delete equipment**.
- **The old addresses keep working**: `…/history`, `…/documents` and `…/info`, the tabs of before v3.0.0, open the page at Done before, Documents and About.

## Incomplete equipment

An equipment is **incomplete** when a value only the user can give is missing ([data-model.md](../data-model.md#incomplete)). That is normal, for instance when it was just created: the app shows it, and where to fill it in. It never invents the value.

| Missing | Where it shows | The way to fill it |
|---------|----------------|--------------------|
| `hours_reading` | The hour meter block and the card, "No reading yet" | **Enter the reading**, or logging work with a reading |
| `date_baseline` | [Home](./dashboard.md#tasks-that-may-be-overdue), the task's row and page, and About | [Give the missing dates](./tasks.md#give-the-missing-dates), **In service since**, or logging a first job |
| `expiry_date` | Home, the task's row and page | [Give the missing dates](./tasks.md#give-the-missing-dates), or logging the replacement |

Filling the value clears it everywhere at once. A decommissioned equipment is never incomplete.

## User flows

### Flow: Add or edit an equipment

**Add** on the list, **Edit** on the page (`/s/:slug/equipments/:id/edit`). The fields:

- **Name** (required).
- **Notes** (optional).
- **Main photo** (edit only, saved at once): **Add its photo**, or **Change** and **Show the icon instead** ([photos.md](./photos.md#main-photo)).
- **Icon**: the emoji shown while there is no main photo, 🔧 by default, from a searchable emoji picker with **Reset**.
- **Group** (optional, "No group" by default): [the Group picker](#the-group-picker).
- **In service since** (optional): "The app counts from this date for work never done."
- **Out of service since** (edit only, optional): see [below](#flow-decommission-an-equipment).
- **It has an hour meter**. Checked on a new equipment, **Reading now** appears, **empty**, with "Leave empty if you don't know it yet. The app will remind you to give it." No `0` is filled in.

**Edit** is a page, not a dialog, and keeps what was typed as a [form](./design.md#common-parts) does:

- With a field changed, **Cancel** and any link ask "Leave without saving?"; Back and reload get the browser's own asking. With nothing changed, or after a successful save, nothing asks.
- A failed save keeps the form and everything typed, with the reason above it, even once the name is cleared to be retyped.
- While it saves, the whole form is locked, the photo's controls included, and **Cancel** does nothing.

Saving a new equipment opens its page, whose empty maintenance program says what to do next.

When it is not known whether a new equipment was added (no answer, or a 502, 503 or 504 without the server's reason), the form keeps what was typed and says "No answer from the server. Check the equipment list before saving again."

### The Group picker
A select labelled **Group**, in the create and edit forms:

- **"No group"**, then the groups alphabetically (icon and name), then **"+ New group"** last.
- Picking **"+ New group"** opens a small inline form under the picker: **Name** (required) and **Icon** (the same emoji picker, Reset to 🗂️), with **Create** and **Cancel**.
  - **Create** saves the group at once (`POST /groups`) and selects it in the picker. A name another group already has, ignoring case, shows *"A group with this name already exists"* and creates nothing.
  - **Cancel** closes the inline form and puts the picker back to its previous value.
  - Picking an existing group closes the inline form and selects it.
- A group created this way exists even if the equipment form is then cancelled: it shows as an empty section.

Changing the icon or the photo keeps the equipment's group and its decommissioning date.

### Flow: Decommission an equipment
For an equipment that left service (sold, removed, replaced), kept for its history.

1. User sets **Out of service since** in the edit form. Hint: "Its tasks are no longer due; its history is kept."
   - It cannot be after today nor before **In service since**. Save is disabled while the date breaks either rule. A date the server refuses keeps the form open and shows its reason.
2. The equipment leaves Home and, unless **Show out of service** is checked, the list. Its tasks, history, documents, photos and group are kept.

**Clearing** the date puts it **back in service**: its tasks are due again, computed from their history.

### Flow: Update hour-meter
Reachable from the hour meter block of the equipment page and from [Home](./dashboard.md#hour-meters). Logging work with a higher reading updates it too.

1. User taps **Update** (**Enter the reading** when there is none yet).
2. A small form asks for the **Reading now**, prefilled with the current one (empty without one), which cannot be lower: "512 h, read 12 days ago. If it has not run since, save the same number."
3. On save, when the field was left as prefilled and the reading has changed elsewhere, nothing is saved yet ([the rule](./interventions.md#a-reading-that-changed-elsewhere)). Else, via `PUT /equipments/{id}/hours`:
   - The equipment's `hours` is updated.
   - `hours_updated_at` is set to "now", **even when the value is unchanged** — submitting the form is an explicit freshness confirmation, so it dismisses the reminder on Home. (Logging an intervention keeps the stricter "only when hours increase" rule; see [data-model.md](../data-model.md).)
   - Any hour-based task statuses are recomputed.

### Flow: Correct the reading
The deliberate way to fix a wrong reading, e.g. a mistyped one, including setting it **lower**. Reachable from the **⋯** menu of the equipment page (**Correct the reading**) and from the question asked after deleting or editing the intervention the reading may have come from (see [interventions.md](./interventions.md#reading-in-doubt-after-a-delete-or-an-edit)).

1. A page (`/equipments/{id}/edit/hours/correct`) shows the current reading and a **Corrected reading** field: empty from the menu, or prefilled as [data-model.md](../data-model.md#reading-in-doubt) says when opened from the question (`?hours=` in the URL). The user confirms or adjusts it.
2. Text: *"The reading becomes this value, even if it is lower than the current one."*
3. **Correct reading** (disabled while the field is empty or negative) saves via `PUT /equipments/{id}/hours/correction`: the reading becomes the value and `hours_updated_at` is set to "now". The user returns to the equipment page. **Cancel** changes nothing.

### Flow: Record an hour-meter replacement
For a counter that was replaced (it failed) or reset while the equipment kept its running time (see [data-model.md](../data-model.md#hour-meter-replacement)). Reachable from the **⋯** menu of the equipment page (**Hour meter replaced**), only when the equipment tracks hours.

1. The [intervention form](./interventions.md#hour-meter-replacement-mode) opens in replacement mode for that equipment: date today, *Old counter's last reading* prefilled with the current reading (empty when there is none), *New counter's first reading* `0`, label *"Hour meter replaced"*.
2. The user adjusts them, e.g. a replacement made years ago, and saves. A refused save keeps the form open and says why the server refused ([localisation.md](../localisation.md#what-the-server-refuses)).
3. When the replacement is the equipment's latest and the reading is not the new counter's first reading, the page asks [which counter the reading is on](./interventions.md#which-counter-is-the-reading-on).
4. The replacement appears under Done before; total hours appear in the hour meter block; hours-based task statuses are recomputed.

Several replacements can be recorded over the equipment's life, at different dates.

### Flow: Toggle hour-meter on an existing equipment
1. User opens the edit form (`/equipments/{id}/edit`).
2. Turning `tracks_hours` on: a hours field appears, user sets initial value. It is prefilled with the last known reading (kept from an earlier tracking period), or empty if there is none (never `0`), and cannot be lower than that reading. On save, a value becomes the reading and `hours_updated_at` is set to "now"; an empty field leaves the equipment with no reading, [incomplete](#incomplete-equipment). When a task has an hours interval, saving first opens a modal: *"Follow the hour meter?"*
3. Turning `tracks_hours` off: when a task has an hours interval, a modal (*"Stop following the hour meter?"*) warns that those intervals stop counting until it is turned back on, and asks to confirm; otherwise it saves at once. The last reading and its freshness are kept (hidden), so turning the hour-meter back on cannot lower it.

The hours field only appears while turning the hour-meter on. When editing an equipment that already tracks hours, the form has no hours field: the reading changes only through **Update** (or the [form of Home](./dashboard.md#hour-meters)), **Correct the reading** and logged work.

### Flow: Delete an equipment
**Delete equipment** in the **⋯** menu opens a page (`/s/:slug/equipments/:id/delete`): "Delete Main engine? Its 9 tasks, all its past work, its photos and its documents go with it. This can't be undone. To keep its history, set it out of service instead." with **Delete**, **Set it out of service** (which opens the edit form at that date) and **Keep it**. On confirm, the list opens. Its group is kept, even when left empty.

### Flow: Manage a group
From the **⋯** menu of a group on the Equipment page:

- **Rename**: a modal with the **Name** field, prefilled. **Save** (disabled while the name is empty) saves via `PUT /groups/{id}`. A name another group already has, ignoring case, shows *"A group with this name already exists"* and changes nothing. **Cancel** changes nothing.
- **Change icon**: opens the emoji picker (Reset to 🗂️); selecting an emoji saves it immediately.
- **Delete**: a confirmation modal, *"Delete the group "Winches"? Its 4 equipment are kept and no longer belong to a group."* (the count includes its decommissioned equipments, shown or not). On confirm (`DELETE /groups/{id}`), the section disappears and its equipments become top-level cards. No equipment, task or intervention is deleted.

Groups are created from [the Group picker](#the-group-picker) of the equipment form.
