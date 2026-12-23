# 10. A missing value only the user can give makes a task incomplete, not overdue

Date: 2026-12-11 · Issue #103

## Context

Some values can only come from the user, and they are often not at hand when an equipment or a task is created: the hour-meter reading of an equipment that tracks hours, the expiry date of the part on an expiry task, the commissioning date of an equipment whose months task was never done. The app handled each case on its own. A months task with no starting point and an expiry task with no expiry date were reported *Overdue*, with no amount (*"never done"*, *"no expiry date"*), which reads as late when it means unknown. A task with an hours interval on an equipment with no reading had no status at all, and read OK. The intervention forms used to prefill a reading of `0`, which invented a value.

## Decision

- **Incomplete is a due status of its own**, alongside overdue, due soon and OK. A task has it when a rule of the task lacks a value and no rule is overdue. It replaces *Overdue — never done* and *Overdue — no expiry date*, and gives a status to the hours rule with no reading.
- **It ranks after overdue and before due soon.** Late is certain and comes first; unknown needs the user before something that is only soon.
- **An equipment is incomplete** when it tracks hours with no reading, or when one of its tasks is incomplete. Its card and its group's section header show the worst of overdue, incomplete, due soon, OK.
- **The app never invents the value.** The create form prefills no `0` reading. Creating an incomplete equipment is a normal use.
- **It is computed, never stored.** The API adds `incomplete` to `due_status` and a `missing` list (`expiry_date`, `date_baseline`, `hours_reading`) naming what the user can fill in, on the task and on the equipment. Nothing is migrated.
- The only way out is to fill the value, or to decommission or delete the thing. There is no "ignore".

## Alternatives considered

- **Keep overdue and add a flag.** Rejected: every screen would show a red *Overdue* about a task nobody knows to be late, and the flag would have to be read next to it everywhere. A status of its own gives each screen one thing to rank and render.
- **Flag only the equipment, leave the tasks as they are.** Rejected: the Dashboard and the task row, where the user acts, would still say overdue (or OK, for the hours rule), and the equipment's badge would not say which task to fix.
- **Rank incomplete before overdue.** Rejected: a task known to be late is more certain than one whose state is unknown, and the Dashboard should lead with what is surely overdue.
- **Rank incomplete with due soon, or after it.** Rejected: an incomplete task gets no date until the user acts, so ranking it last would leave it forgotten.
- **Store the incomplete state** (a flag on the task or the equipment). Rejected: it follows from data the app already has, and a stored copy could disagree with it after an intervention is deleted or a date is edited.

## Consequences

- The API's `due_status` enum gains a value. A client that predates it ranks and renders an incomplete task as an unknown status, so the frontend and the backend ship together, as they always do.
- The tests that pinned *overdue with no date* (backend due-status rules, Dashboard, the report's Overdue cell) change on purpose.
- A task performed only without a reading still has no hours baseline and no hours status. That gap is left as it is, to be decided apart from the three cases above.
- A decommissioned equipment is never incomplete: its tasks are never due, and nothing is left to fill in.
