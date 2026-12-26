# History

Everything that was done in the space, newest first, and the page of each past work.

## History page

Path `/s/:slug/history`.

- **One section per year.** Each row: a picture (its first photo, or a check mark centred on its tile, with [the photo count](./photos.md#where-they-show) when the job has 2 or more), what was done, its equipment and the start of its comment, and its date on the right, ending at the right edge of the row on a phone as on a computer. The title is never cut: it wraps.
- The page's own **+ Log work**, top right, is a [secondary button](./design.md#common-parts): the screen's one coral button is the navigation's **Log work** ([design.md](./design.md#colors)).
- **A row opens the [past-work page](#past-work-page).** It has no button.
- **On a computer** (1024 px and wider), the row also shows the reading, the place and who did it, in columns that stay aligned.
- **A one-off repair** looks like the others, with its own label as its title.
- **An [hour-meter replacement](../data-model.md#hour-meter-replacement)** reads "1,434 h → 0 h": the old counter's last reading, then the new counter's first. Once an equipment has one, each reading is followed by its [total hours](../data-model.md#total-hours): "2 h (total 1,436 h)".
- The page shows the first 50 rows, then **Show more**, in place.

### Filters

- **Equipment** (all by default): "All equipment", then the [groups](../data-model.md#group) under a **Groups** heading (icon and name, alphabetically; left out when there are none), then the equipment, alphabetically.
  - A **group** shows the past work of all its equipment **now**: membership is not recorded on interventions, so an equipment moved to another group takes its history with it.
  - A [decommissioned](../data-model.md#decommissioning) equipment stays in the list, in its alphabetical place, marked "Old dinghy (out of service)". Its past work is never hidden.
- **Dates** (from, to). On a phone, behind a **Dates** button that says what it holds: "Since 1 Jan 2025".
- On a computer, the three fields — equipment, From, To — sit aligned on one line.
- The filters are in the address (`?equipment=4`, `?group=2`, `?from=…&to=…`), so Back returns to them, and the equipment page can link to its own history.
- To find a word in the history, [search](./search.md).

### Empty

- Nothing logged: "Nothing logged yet. Work you log appears here.", with **Log work**, or with **Add your first equipment** when there is none.
- Filters that match nothing: "Nothing matches these filters.", with **Clear the filters**.

## Past-work page

Path `/s/:slug/history/:id`. One intervention, to read.

1. **What was done**: the task's name or the one-off repair's label, then "Done on 24 Apr", with "· one-off repair" when it is one.
2. **Comment**, with its line breaks. "No comment." when empty.
3. **Photos**, with **Add a photo** ([photos.md](./photos.md)).
4. **Facts**, each only when it has a value: Equipment, Hour meter (with the total, as in the list), Place, Done by, New expiry date.
5. **Open the task** (not on a one-off repair, which has none) and **Open Main engine**.

- **Edit** opens [its form](./interventions.md#edit-past-work). **⋯** holds **Edit** and **Delete this job** ([interventions.md](./interventions.md#delete-past-work)).
- **Back** returns to the page it was opened from, History otherwise.
- One that is gone, or in another space, behaves as a [task page](./tasks.md#task-page) does.
