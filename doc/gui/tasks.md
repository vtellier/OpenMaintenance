# Tasks (the maintenance program)

The tasks of an equipment are its **maintenance program**: what its manufacturer asks for, and how often. Respecting it is the first goal of the app. The list is on the [equipment page](./equipments.md#equipment-page); each task has its own page.

## Interval text

How often a task comes back, in words: "Every 100 h or 6 months", "Every 12 months", "Every 250 h". An expiry task reads "Replace before its expiry date".

## Task row

In the maintenance program of the equipment page: the task's picture, its name, its interval text, and on the right its [timing text](./dashboard.md#timing-text). A [set-aside](../data-model.md#set-aside) task adds "· set aside".

- **Order**: [urgency order](../data-model.md#ranking-tasks-by-urgency), the set-aside tasks included, in their place.
- **On a [decommissioned](../data-model.md#decommissioning) equipment**, rows have no timing text and are in name order.
- The row opens the task page. It has no button.

## Task page

Path `/s/:slug/tasks/:id`. The page to read before and during the work.

```
Phone                               Computer
+-----------------------------+     +---------------------------------------------+
| < Main engine       [/] [...]|    | < Main engine                      [/] [...] |
| Engine oil & filter change  |     | Engine oil & filter      Maintenance program |
| 32 h over. It was due at    |     | change                   Every 100 h or 12.. |
| 480 h.                      |     | 32 h over...             Next by date 24 Apr |
| [ Log work ] [ Set aside ]  |     | [Log work] [Set aside]   Next by hours 480 h |
| What to do                  |     | What to do               Documents           |
| Drain the oil warm...       |     | Drain the oil warm...      Engine manual     |
| [photo] [photo]             |     | [photo] [photo]          Done 3 times        |
| + Add a photo               |     | + Add a photo              24 Apr at 380 h   |
| Every 100 h or 12 months ...|     |                            ...               |
| Documents ...               |     |                                              |
| Done 3 times ...            |     |                                              |
+-----------------------------+     +---------------------------------------------+
```

1. **Name**, then the task's timing, in its long form ([timing text](./dashboard.md#timing-text)).
2. **Set-aside note**, when it is: "Can't do yet: needs a professional", then who or what and the return date, with **Bring back** and **Change**. The note has its reason's color, as Home's [Can't do yet](./dashboard.md#cant-do-yet) tiles — `sky` for a professional, `peach` for a part, `leaf` for the right moment, `mint` for something else — and its buttons sit on the `bg` color, visible on it.
3. **Buttons**: **Log work** ([Log work](./interventions.md), this task ticked) and **Set aside**. On a task that may be overdue, **Give a date** (or **Give the reading**) comes first and is the main one ([below](#give-the-missing-dates)).
4. **What to do**: the description, with its line breaks and its web addresses as links. "No description yet." when empty.
5. **Photos** of the task, with **Add a photo** ([photos.md](./photos.md)).
6. **Facts**: "Maintenance program" with the interval text; "Next by date" and "Next by hours", or "Expires on", each only when known. On an equipment with an hour-meter replacement, the hours say "total". From 1024 px up, each tile takes the width of its text and shares what is left, and wraps to a second row when there is no room: "Maintenance program" and "Every 100 h or 12 months" each stay on one line. Below 1024 px, nothing changes.
7. **Documents** of the equipment, since the manual is what one looks for next.
8. **Done 3 times** ("Done once", "Never logged"): the task's interventions, newest first, each with its date, its reading, its picture and, under the date, its comment — else the place, else "No comment". Only here: the past-work page keeps "No comment.", as it shows the place among its facts, and Done before and History do not change. A job with 2 photos or more shows [their number on its picture](./photos.md#where-they-show). A row opens the [past-work page](./history.md#past-work-page).

- **On a phone**, the main column and the side column stack, each the full width of the page.
- **Edit** opens the [task form](#task-form). **⋯** holds **Edit** and **Delete task**.
- **Back** follows the [common rule](./navigation.md#pages-below-a-section). Opened from outside the app, it leads to the equipment.
- **On a decommissioned equipment**: "Main engine is out of service: this task is no longer due." in place of the timing, no Set aside, no Give a date. **Log work** stays, for past work.
- **A task that is gone**, or in no space of the account: "Not here any more", with **Go to Home**. A task of another of the account's spaces moves to that space's address, as an equipment does ([navigation.md](./navigation.md#addresses-that-name-another-space)).

## Task form

From **Add** on the maintenance program, or **Edit** on the task page. A new task's form is titled "New task in the program", with "Copy it from the maintenance schedule in the manual."

- **When is it due?** (new task only): **After a time or a number of hours** (default), or **On the date printed on it**. This is the [kind](../data-model.md#task-kinds), which cannot change later; the edit form shows it as text.
- **Name** (required).
- **What to do** (optional): the description.
- Interval task, under "How often the manufacturer asks for it.", followed by "If you give both, the first one reached counts." when both fields show:
  - **Every, in months** (whole number, 1 or more);
  - **Or every, in hours** (whole number, 1 or more), only when the equipment tracks hours.
- Expiry task: **Expiry date printed on it** (optional), only while the task has no intervention. Hint: "Leave empty if you don't know it yet. The app will remind you to give it."

Rules:

- Interval task: at least one of the two intervals, among the fields the form shows.
- An interval is a whole number, 1 or more, written in digits. A field that holds anything else (a decimal such as `1.05` or `3.0`, `0`, a negative number such as `-05`, an exponent such as `1e3`, or a number too large to store exactly) keeps it as typed, shows "A whole number, 1 or more." under it, and the task cannot be saved: the form never rounds the value nor drops it. A leading zero is fine (`05` is 5).
- A task that had an hours interval when its equipment's hour-meter was turned off **keeps it**, hidden: the form neither shows it, nor checks it, nor sends it. It does not count as the task's one interval, and never blocks the save. Turning the hour-meter back on shows it again.
- Saving a new task opens its page. Photos are added there, not in the form.
- A refused save keeps what was typed and says why the server refused ([localisation.md](../localisation.md#what-the-server-refuses)), "Failed to add task" or "Failed to update task" when the refusal has no code.
- When it is not known whether the task was saved (no answer, or a 502, 503 or 504 without the server's reason), the form keeps what was typed and says "No answer from the server. Check the maintenance program before saving again." for a new task, "Check the task" for an edit.

## Give the missing dates

One form for every [incomplete](../data-model.md#incomplete) task it is opened with: all of the space's from [Home](./dashboard.md#tasks-that-may-be-overdue), or the one of a task page. Title "When were they last done?", or the task's name for a single one, with "A rough date is enough. Leave empty the ones you don't know, they stay on the list."

| The task lacks | Fields | What is saved |
|---|---|---|
| `date_baseline` | **Last done** (not after today) and, for a task that also has an hours interval, **At how many hours** (optional) | An intervention on that date, with the comment "Starting point." It is in the history, where it can be edited like any other |
| `expiry_date` | **Expiry date printed on it** | The task's `current_expiry_date` |
| `hours_reading` | **Hour meter now**, once per equipment | The equipment's reading ([Update hours](../data-model.md#what-changes-the-reading)) |

- **At how many hours** goes with its **Last done**: while a task has hours and no date, **Save** is disabled and the field says "Give the Last done date too, or leave this empty."
- **"Never done?"** under the Last done fields: "Give the date the equipment entered service instead", which opens the equipment's edit form at **In service since**. The app then counts from that date.
- **A task is complete** when every value it lacks is given: its last date, its expiry date, its equipment's reading. **Save** is possible as soon as one is. What was given for a task that is not complete is saved too, and the task stays on the list for the rest. The message says how many: "2 dates saved. The app can now tell when they are due."
- Each task is saved on its own. A refused one keeps the form open and says beside it why the server refused ([localisation.md](../localisation.md#what-the-server-refuses)), and the others are saved.
- When it is not known whether a value was saved (no answer, or a 502, 503 or 504 without the server's reason), the form stays open the same way and says beside it "No answer from the server. Check the history before saving again." for a Last done, "Check the task" for an expiry date, "Check the hour meter" for a reading.
- Giving a starting point dated before the set-aside began does not end a [set-aside](../data-model.md#set-aside); one dated on or after that day ends it, like any intervention.

## Set aside

For a task that cannot be done yet. The rules are in [data-model.md](../data-model.md#set-aside).

The form, titled **Set aside**: "Life raft service leaves “Do next” and moves to “Can't do yet”."

- **What does it need first?** (required): **A professional**, **A part**, **The right moment**, **Something else**.
- **Who or what**: a short text, 100 characters at most, such as "Rigger" or "Spring haul-out". Optional, but required for **Something else**.
- **Bring it back on** (optional): a date after today. Hint: "Without a date, it stays there until you bring it back."

Saving shows "Set aside." with **Undo**. The form opened on a task already set aside, from its note's **Change**, is prefilled.

**Bring back** acts at once, with "Back with your other tasks." and **Undo**.

### Can't do yet page

Path `/s/:slug/set-aside`, from the tiles of Home. "Each of these needs something first. They come back to “Do next” on their date, or when you bring them back."

One section per reason that has tasks: **Needs a professional**, **Needs a part**, **Needs the right moment**, **Needs something else**. Each row: the task's name, its equipment, who or what, "back on 22 Feb", its timing text (so a late task still says how late it is) and **Bring back**. The row opens the task page. Rows are in urgency order. "Nothing is set aside." when there are none.

## Delete a task

From **⋯** on its page: "Delete this task? Its 3 logged jobs and all photos go with it. This can't be undone." On confirm, the task, its photos, its interventions and their photos are removed, and the equipment page opens with "Task deleted."

## Empty program

On an equipment with no task: "Copy the maintenance schedule from its manual: one task per line, with its interval. The app then tells you when each one is due.", with **Add the first task**.

## Export tasks

The user can copy a chosen set of the equipment's tasks, each with its last intervention, as a **Markdown table**, e.g. to paste into a message, a note or a work order.

### Entry point

**Export** and **Report**, under the maintenance program on the [equipment page](./equipments.md#equipment-page) and in its **⋯** menu. Neither is shown when the equipment has no tasks. **Report** opens the [equipment report](./report.md), a printable document of the tasks to do.

### Export dialog

The button opens a dialog titled *"Export tasks"*:

- A **shortcut bar**: **All**, **Overdue**, **May be overdue**, **Due soon**, **None**. Each one **replaces** the current selection:
  - **All** selects every task.
  - **Overdue** selects exactly the overdue tasks, **May be overdue** exactly the [incomplete](../data-model.md#incomplete) ones, and **Due soon** exactly the due-soon ones. An OK task is selected by none of them.
  - **None** clears the selection.
- The **task list**: one checkbox per task, with its name and its [timing text](./dashboard.md#timing-text), in the order of the equipment page. The user can tick or untick any task after using a shortcut.
- The dialog **opens with every task selected**.
- On a [decommissioned](../data-model.md#decommissioning) equipment, its tasks have no due status: **Overdue**, **May be overdue** and **Due soon** are disabled, and no timing text is shown.
- A footer with the count (*"2 selected"*), **Cancel** and **"Copy (2)"**. Copy is disabled while nothing is selected.

### The Markdown

A heading, a blank line, then one table row per selected task, in the dialog's order:

```
## 🔧 Main Engine — maintenance tasks (2026-11-29)

| Task | Description | Trigger | Status | Next due | Last done | Hours at last | Expiry date fitted | Location | Performed by | Comments |
|---|---|---|---|---|---|---|---|---|---|---|
| Oil change | 15W40 | Every 100 h or 6 months | Overdue, 3 days late | 2026-11-26 • 1 300 h | 2026-05-26 | 1 200 h |  | Marina X | Self | Filter changed too |
```

| Column | Content |
|--------|---------|
| Task | The task name |
| Description | The task description |
| Trigger | The [interval text](#interval-text) (*"Every 100 h or 6 months"*, *"Replace before its expiry date"*) |
| Status | *"Overdue"*, *"May be overdue"*, *"Due soon"* or *"OK"*, followed by the [timing text](./dashboard.md#timing-text) when it adds something: *"Overdue, 3 days late"*, *"Due soon, 15 Jan"* |
| Next due | `next_due_date` and/or `next_due_hours`, joined by ` • `. Empty for a task that lacks them (an incomplete one with no date). `next_due_hours` is in [total hours](../data-model.md#total-hours): once the equipment has an hour-meter replacement it reads *"3 000 h total"* |
| Last done | The date of the task's last intervention, or *"never"* |
| Hours at last | Its `hours_at` |
| Expiry date fitted | Its `expiry_date` (expiry tasks) |
| Location, Performed by, Comments | Its fields of the same name |

- The heading carries the equipment's icon and name, and the day of the export.
- **A column that is empty in every exported row is left out**, e.g. the hours columns on an equipment without an hour-meter, or Status on a decommissioned one. Task and Last done are always present.
- Dates are written YYYY-MM-DD, unlike on screen, since the table is pasted elsewhere; only the timing text inside Status keeps its on-screen date. Hours are in the region's number format, as on screen ([design.md](./design.md#dates-and-numbers)).
- Cell text is made table-safe: `\` and `|` are escaped (`\\`, `\|`), and line breaks become `<br>`.
- Photos are not exported.

### Copy

**Copy** writes the Markdown to the clipboard, closes the dialog, and shows *"Copied 2 tasks to the clipboard"*.

The clipboard is only available over HTTPS or on `localhost`. When the write fails (e.g. a self-hosted instance reached over plain `http` on the LAN), the Markdown is **downloaded as a file** instead, named after the equipment (`main-engine-tasks.md`), and the message says *"Clipboard unavailable — downloaded main-engine-tasks.md"*. The file name keeps the letters and digits of the equipment's name in any script; a name with none gives `equipment-tasks.md`.
