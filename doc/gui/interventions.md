# Log work (interventions)

An **intervention** records that a task was performed, or a one-off repair. The screens say **Log work** and **job**. Several are often logged together, at the end of a day's work, so one screen logs one job or many.

## Where it opens from

- **Log work** in the navigation: nothing ticked yet.
- **Log work** on a task page, or on a card of Home: that task is ticked, and the screen opens at [step 2](#step-2-details).
- **Log work** on the equipment page: step 1, showing that equipment's tasks.

Path `/s/:slug/log`, with `?task=12` or `?equipment=4`.

## Step 1: choose the jobs

"Tick everything you did. You give the date and place once."

- **A filter** by task or equipment name, under the title.
- **The tasks**, each with a checkbox, its name, its equipment and its timing text on the right of the row, in urgency order, in three sections: **Overdue**, **Can't do yet**, **Everything else**. A last section, **Out of service**, folded, holds the tasks of the [decommissioned](../data-model.md#decommissioning) equipment: past work can still be logged.
- **Something else?**: **One-off repair**, a text ("What did you fix?"), and the equipment it was on, those in service first. For work that is not part of a maintenance program: it goes to the history and changes no due date. It can be logged alone or with ticked tasks.
- **Continue with 3 jobs**, always in view. The count is the ticked tasks, plus one when the one-off repair has a text. At 0 the button is disabled and reads "Tick at least one task".

The filter never unticks a task. The button's count covers the ticked tasks it hides.

## Step 2: details

Everything is prefilled, so one job on today's date takes one tap.

1. **The jobs**, each with its equipment. With more than one, each has **+ Comment**, which opens a "Comment for this job only". **Add or remove jobs** goes back to step 1 and loses nothing.
2. **Date** (required, today by default, not after today: "Cannot be after today.").
3. **Main engine, hours**: one field per equipment among the jobs that tracks hours, prefilled with its current reading, or empty when it has none. An empty field logs no reading.
   - The reading is the one of the counter **in use on the date** ([counter periods](../data-model.md#counter-periods)). When the equipment has a [replacement](../data-model.md#hour-meter-replacement) after that date, a hint says so: "Reading of the hour meter in use on that date, replaced on 27 May 2014 at 1,434 h."
   - A value below the current reading shows a warning and is accepted: "Lower than the current 512 h. The equipment keeps its reading." Only for a date in the current counter period.
   - When the date is moved to the past and the prefilled reading was not touched, a hint asks to check it: "This is today's reading. What did it show that day?"
4. **New expiry date**: one per expiry task among the jobs, required. Any date, past included; when several identical parts are replaced together, the earliest.
5. **Photos**: **Add photos**, kept on the page until the save. A photo the browser cannot display (HEIC, in most browsers) shows, in place of its preview, a tile of the same size with an image icon and the file's name; it is sent like the others.
6. **Comment** ("Comment for all jobs" with more than one), **Place** and **Done by** (all optional).
7. "The date, photos, place, name and this comment go on every job above.", with more than one job.
8. **Save 3 jobs**, always in view, disabled until the required fields are filled.

**What each job gets**: the date, the reading of its equipment, the place, the name, and its own comment followed by the common one, on a new line.

## Saving

- **A reading that changed elsewhere is not put back** ([below](#a-reading-that-changed-elsewhere)).
- **All the jobs are saved together, or none** ([data-model.md](../data-model.md#logging-several-jobs)). A refused save keeps everything as typed and says under the job concerned why the server refused ([localisation.md](../localisation.md#what-the-server-refuses)).
- **When it is not known whether the jobs were saved** (no answer, or a 502, 503 or 504 without the server's reason, as a proxy gives), everything is kept as typed and the page says "No answer from the server. Check the history before saving again." It warns only: saving again can log the jobs twice.
- **Then the photos are sent**: each once, and the server copies it to the other jobs. A photo that fails does not undo the jobs: the result says "1 photo could not be added", with why the server refused ([localisation.md](../localisation.md#what-the-server-refuses)) when it says, and **Try again**.
- **Try again** first reads which photos each job already has, and sends or copies only what is missing: a photo stored while its answer was lost is not stored twice. A photo is told by the upload key the browser made when it was chosen (#363), answered in each `File`'s `upload_key` — the stored photos are not downloaded for this.
- **Leaving with something filled in** asks first: "Leave without saving?"

### A reading that changed elsewhere

An hour-meter field left as prefilled holds the equipment's reading as it was when the page opened. Meanwhile it can be corrected or raised in another tab or on another device, and saving the old value would undo that.

- **Just before saving**, the page reads again the equipments of the hour-meter fields.
- **When the reading of an untouched field has changed**, nothing is saved: the field takes the new reading, and a note under it says "The reading changed to 500 h since you opened this page. Check it, then save again." ("The reading was removed since you opened this page. Check it, then save again." when there is none any more).
- **A reading the user typed**, or cleared, is saved as typed. Its "Lower than the current..." warning compares with the reading read again.
- **When the equipments cannot be read**, nothing is saved, everything is kept as typed, and the page says "Could not check the hour meter, so nothing was saved. Try again."
- Nothing is read when no field is left as prefilled.

A change made between that read and the save still goes unnoticed.

The same rule holds for the other fields prefilled with the current reading: **Old counter's last reading** of an [hour-meter replacement](#hour-meter-replacement-mode), **Hour meter** of [past work](#edit-past-work) once another equipment is picked, [Update hours](./equipments.md#flow-update-hour-meter) and [Read the hour meters](./dashboard.md#hour-meters). A dialog's note says "since you opened this form". The reading a job was logged with, shown when editing it, is not concerned.

### The result

A dialog, "3 jobs logged": each task with its next date, "Next: 24 Apr or 612 h", or "Still 12 days late" for one logged with an old date. A one-off repair reads "In the history". **Done** returns to the page Log work was opened from, or to Home.

While a photo could not be added, leaving the result asks first, as the photo is kept nowhere else ([photos.md](./photos.md#leaving-before-a-photo-is-stored)): **Done** and Escape ask "Leave without saving?", Back, reload and a closed tab get the browser's own asking.

### Undo

The result has **Undo**, until it is closed. It removes these jobs and their photos, and puts back what they changed: the equipment's reading and its freshness, the tasks' set-aside and current expiry date. It then returns to step 2 with everything as it was typed.

When something changed since (a job edited, a later reading), it changes nothing and says "Something changed since. Delete these jobs from the history instead."

## Side effects

- The next due date of each task is recomputed. On an expiry task, it is the date entered.
- An equipment's reading is raised to the value entered when it is higher, and `hours_updated_at` becomes "now"; an equal or lower value changes neither ([What changes the reading](../data-model.md#what-changes-the-reading)).
- A task that was [set aside](../data-model.md#set-aside) comes back when the job is dated on or after the day it was set aside.
- A one-off repair changes no due date.

## Edit past work

From **Edit** on the [past-work page](./history.md#past-work-page). One intervention at a time:

- **What was done**: the equipment and the task, as text, with **Change** to pick another task, another equipment, or a one-off repair instead.
- **What was fixed** (one-off repair only, required).
- **Date**, **Hour meter** (when the equipment tracks hours; empty for work logged without a reading), **New expiry date** (expiry task, required), **Place**, **Done by**, **Comment**, with the rules of step 2.

Saving applies the same hour-meter rules as logging. When no answer comes (as under [Saving](#saving)), the form says "No answer from the server. Check the history before saving again." So does an [hour-meter replacement](#hour-meter-replacement-mode). On an equipment with replacements, a reading outside its counter period's range is refused by the server, and the form shows why ([data-model.md](../data-model.md#readings-within-a-counter-period)).

## Delete past work

From **⋯** on its page: "Delete this job? Its photos go with it, and the task's next date is worked out again. The equipment's hour meter reading is not lowered. This can't be undone."

### Reading in doubt (after a delete or an edit)

When the deleted intervention, or the edited one whose reading was lowered, cleared or moved to another equipment, recorded the equipment's current reading, the reading may have come from it (see [data-model.md](../data-model.md#reading-in-doubt)). Once the delete or the edit is saved, a modal asks:

- Title: *"Keep the hour meter reading?"*
- Text: *"This job recorded 500 h, the current reading of Main Engine. The reading may have come from it."*
- **Keep the reading** (primary, focused: the default). Closes the modal; nothing changes, freshness included. Closing the modal any other way (overlay click) also keeps it.
- **Correct the reading**: opens [Correct reading](./equipments.md#flow-correct-the-reading) for that equipment, prefilled as [data-model.md](../data-model.md#reading-in-doubt) says: the highest reading left in the current counter period, else the latest replacement's first reading, else empty.

When the current reading is higher than the intervention's, nothing is asked: the reading is kept.

On an equipment with hour-meter replacements, only interventions of the current counter period put the reading in doubt; moving one's date before the latest replacement counts as no longer recording the reading. The correction is then prefilled with the highest reading left in the current period, or the latest replacement's new counter's first reading.

Deleting the equipment's **latest** hour-meter replacement (or moving its date before another one) puts the counter before it back in use. The same modal asks, with the text *"This replacement started the counter Main Engine's reading, 1 491 h, was read on."*; **Correct the reading** is prefilled with the replacement's old counter's last reading. The delete confirmation of a replacement reads: *"Delete this hour meter replacement? Total hours and the next dates are worked out again. The equipment's reading is not changed."*

Nothing is asked either when another intervention left on the equipment still recorded the current reading (the reading is still backed by the history), or when the equipment's reading, reloaded once the change is saved, no longer equals the one in doubt (it changed meanwhile, e.g. in another tab).

## Hour-meter replacement mode

The [edit form](#edit-past-work) records an [hour-meter replacement](../data-model.md#hour-meter-replacement) when opened from **Hour meter replaced**, in the **⋯** menu of the equipment page, or when editing a replacement from its [page](./history.md#past-work-page). In this mode:

- **What was done** shows the equipment, and cannot be changed: a replacement cannot move.
- **What was fixed** is prefilled *"Hour meter replaced"* on a new one, and editable.
- **Hour meter** is labelled **Old counter's last reading**, required; prefilled with the equipment's current reading on a new one.
- **New counter's first reading** (required, `0` or more, defaults to `0`) comes right after it, with the hint *"What the new or reset counter showed when it started, usually 0."*
- Date, Place, Done by and Comment are as on any past work. Photos are added on its page.
- Save is disabled until the date, the label and both readings are filled.

The form's title is *"Hour meter replaced"* (new) or *"Edit the hour meter replacement"*. Log work never offers this mode.

### Which counter is the reading on?

After saving a replacement (new or edited) that is the equipment's latest, when its reading is not the new counter's first reading, a modal asks (see [data-model.md](../data-model.md#which-counter-the-reading-is-on)):

- Title: *"Which counter is the reading on?"*
- Text: *"Main Engine reads 1 491 h. Was that read on the new hour meter, fitted on 27 May 2014?"* With no reading: *"Main Engine has no reading yet."*
- **Keep the reading** (primary, focused: the default): *"Yes, keep 1 491 h"*. Nothing changes. Closing the modal any other way also keeps it. When there is no reading, the button reads *"Not now"*.
- **Set it to 0 h** (the button shows the new counter's first reading, whatever it is): the reading becomes the new counter's first reading, through `PUT /equipments/{id}/hours/correction`, and its freshness becomes "now". Used when the counter was changed today and the reading is still the old one's.
