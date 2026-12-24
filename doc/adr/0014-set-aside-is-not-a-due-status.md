# 14. Setting a task aside is not a due status

Date: 2026-12-24 · Issue #313

## Context

Many overdue tasks cannot be done now: they need a professional, a part, a haul-out. They fill the first screen and hide the work that could be done today. The user wants them out of the way without forgetting them, and without pretending they are not late.

## Decision

- **A task can be set aside**, with a reason and an optional return date. It is a second fact about the task, stored on it, next to its due status and never mixed with it.
- **The due status, the next due date and the urgency do not change.** Every place that shows a task set aside still says how late it is.
- **The return date is compared with the client's today** when the task is read ([ADR 0013](./0013-the-client-sends-its-today.md)). No scheduled job changes rows.
- **Logging the work ends it**, when the work is dated on or after the day the task was set aside.

## Alternatives considered

- **Postponing the due date** (a snooze). Rejected: the app would show a date the manufacturer never gave, and the history could not tell a respected program from a postponed one.
- **A fifth due status.** Rejected: a task is late *and* waiting. One status would have to hide the other, and the ranking, the report and the export would all need a new case.
- **An importance level**, so that minor tasks rank lower. Rejected by the maintainer: every task would have to be rated, and importance does not say what the task needs.

## Consequences

- Every list decides what it does with a task set aside; [data-model.md](../data-model.md#set-aside) says which. The report and the export treat it like any other.
- The reasons are a fixed list, so Home can count them. "Something else" with its text covers the rest.
