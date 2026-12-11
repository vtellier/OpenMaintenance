# 11. An hour-meter replacement is an intervention, and readings stay as read

Date: 2026-12-11 · Issue #118

## Context

An hour-meter can fail and be replaced, or be reset, while the engine keeps its running time. The app stored one number per reading and assumed a single counter for the equipment's whole life: the reading never goes backwards, and a task's hours baseline is compared with the current reading. After a replacement, readings taken on the old counter are higher than those taken on the new one, so they could not be entered, and a baseline taken on the old counter could not be compared with a reading on the new one. The case that raised it: a sailboat engine whose counter was replaced in 2014 at 1434 h, with every reading since then taken on the new counter.

## Decision

- **A replacement is an exceptional intervention with one more field**, `meter_start`, the new counter's first reading. Its `hours_at` is the old counter's last reading. An intervention is a replacement exactly when it has a `meter_start`. It is only allowed on an equipment that tracks hours, and stays a replacement for its whole life.
- **Readings are stored as read**, on the counter in use on their date (their **counter period**). Nobody converts anything when typing, and nothing stored changes when a replacement is added, edited or deleted.
- **Total hours are derived, never stored**: a reading plus, over the replacements that ended the earlier counter periods, the old counter's last reading minus the new counter's first. The server computes them and returns them as `hours_total`, like the Due status: clients never derive them.
- **Every rule that compares readings across time compares total hours**: the hours baseline, `next_due_hours`, `due_in_hours` and the urgency. The rules that compare a new reading with the current one ("never backwards", raising the reading, Reading in doubt) only ever look at readings of the counter in use now.
- **Saving a replacement never changes the equipment's reading by itself.** The page asks afterwards whether the reading was taken on the new counter, and sets it to the new counter's first reading through "Correct reading" when it was not. The same replacement can be entered the day the counter is changed, or years later, as in the sailboat case, where the current reading is already on the new counter.

## Alternatives considered

- **A per-equipment hours offset**, a number added to every reading. Rejected: it has no date, so it cannot tell an old-counter reading from a new-counter one, and the old readings still cannot be entered. It also leaves the second replacement unexplained.
- **A separate entity shown in the history.** Rejected: a counter change is work done on the equipment, with a date, a place, a person and photos, which is what an intervention already holds.
- **Storing total hours** (converting each reading when it is typed, or when a replacement is added). Rejected: the user would type numbers nobody reads on a counter, and every edit of a replacement would rewrite other rows.
- **Setting the reading to the new counter's first reading when the replacement is saved**, as the issue first proposed. Rejected: right on the day of the change, wrong for a replacement entered afterwards, where it would silently lower a reading already taken on the new counter.

## Consequences

- The next schema version adds the nullable `meter_start` column to `interventions`. Existing data is unchanged: with no replacement, total hours equal the reading.
- An equipment's history reads in two units. The History tab and the detail header show total hours next to the reading once an equipment has a replacement; the Tasks tab labels `next_due_hours` as total hours there.
- Every intervention save on an equipment with a replacement is checked against the counter period of its date, so an edit that moves a date across a replacement can be refused.
