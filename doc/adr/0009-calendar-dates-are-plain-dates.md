# 9. Calendar dates are plain dates end to end

Date: 2026-12-09 · Issue #72 · Builds on #71 and #66

## Context

The intervention date was a moment in time in the API and in storage, although it means a day: the browser sent the local midnight of the picked day as a UTC instant. The backend then did month arithmetic on that instant and formatted the result in UTC. Every user not in UTC met a symptom: east of UTC a task's next due date was one day early, and a part fitted on its printed expiry date got a shelf life of one day instead of none (#99). The other calendar dates (`commissioned_at`, `decommissioned_at`, `expiry_date`, `current_expiry_date`, `next_due_date`) were already plain `YYYY-MM-DD` dates, so a task counted from a commissioning date and one counted from an intervention date used two different conventions.

## Decision

- **A calendar date is a plain `YYYY-MM-DD` date everywhere**: `format: date` in the API, a `TEXT` column in SQLite, a date in the backend, a `YYYY-MM-DD` string in the frontend. It is never turned into an instant and back. The intervention `date` joins the others.
- **The API accepts only that form** for a calendar date. A timestamp or a date with a time is refused, not truncated, because truncating is the very guess that shifts dates.
- **The Due status works on dates.** Months are added to the date, and a rule's status follows from the whole days to its due date: overdue at 0 or less, due soon from 1 to 30, OK from 31 (since #82, the due-soon part depends on the interval: see [Due-soon window](../data-model.md#due-soon-window)). That keeps what the Dashboard already shows (a task is overdue from the first moment of its due date) and removes the "exactly at the due instant" and "evening before" cases that came from comparing instants.
- **Existing intervention timestamps become dates by rounding to the nearest UTC midnight, except that a timestamp at exactly 12:00 UTC keeps its UTC date** (add 11 hours 59 minutes, take the UTC date) in schema 14. Old clients sent local midnight, whose UTC instant is from 11 hours before to 12 hours after the UTC midnight that starts the picked day for any timezone from UTC−12 to UTC+11, so the rounding returns the picked day without knowing the timezone. Plain "+12 hours" was the first rule, but the maintainer's real data holds 331 of 357 interventions stored at exactly 12:00:00Z (older versions or an import stored noon UTC, and the old UI showed their UTC date), and "+12 hours" moved all of them one day later. The cost: UTC+12 picks local midnight at 12:00Z the day before, indistinguishable from a noon-UTC row, so it reads one day early, like UTC+13 and UTC+14. The date the user sees does not change otherwise. The details and edge cases are in [`data-model.md`](../data-model.md#upgrade-schema-14-intervention-dates-become-plain-dates).
- **"Today" on the server stays the date in UTC** for now. Giving the server the user's today is a separate decision. (Made since: [ADR 0013](./0013-the-client-sends-its-today.md).)

## Alternatives considered

- **Keep timestamps, store the user's timezone offset with each one.** Rejected: more data to carry for a value that has no time of day.
- **Convert each row with the server's local timezone.** Rejected: the server's timezone is not the timezone the rows were entered in (a container runs in UTC, a database is moved between machines).
- **Take the UTC date of the stored instant** (cut the timestamp to ten characters). Rejected: it moves every intervention entered east of UTC one day early, which is the bug.
- **Add a time of day to the rule to hide the shift** (for instance, store noon). Rejected: it leaves two conventions and a rule that is right only for some timezones.

## Consequences

- Schema 14 recreates the `interventions` table to change the column type, and an older binary refuses a schema 14 database. The startup backup is the way back.
- Users on UTC+12, UTC+13 and UTC+14 get their old intervention dates one day early once, at the upgrade.
- The Due status no longer depends on the time of day in the instant it compares, but it still depends on the server's "today" (UTC): west of UTC a task turns overdue on the evening before its date. Fixing that needs the user's today and is left open. (Fixed since: [ADR 0013](./0013-the-client-sends-its-today.md).)
- The fixed-clock tests of the Due status that pinned the instant-based behaviour (#66) change with it, on purpose.
- API clients that sent a timestamp for an intervention date (a script, the seed) must send a date.
