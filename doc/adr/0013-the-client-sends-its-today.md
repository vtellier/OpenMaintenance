# 13. The client sends its today

Date: 2026-12-23 · Issue #279 · Builds on [ADR 0009](./0009-calendar-dates-are-plain-dates.md)

## Context

The Due status compares a due date with "today", and the server took the UTC date. West of UTC, a task turned overdue on the evening before its due date. East of UTC, it turned overdue some hours after midnight. ADR 0009 left the choice open.

## Decision

- **The client sends its date**, `today=YYYY-MM-DD`, with every request that answers tasks. The server still computes the whole status, so the rules stay in one place.
- **The parameter is optional.** Without it, the server uses the UTC date, so scripts and older clients keep working.
- **A date more than one day from the UTC date is ignored.** No timezone is that far, so it can only be a wrong clock.

## Alternatives considered

- **A timezone setting for the instance** (`config.yaml`). Rejected: one more setting to get wrong, and wrong for a member who is in another timezone or on a boat that crosses one.
- **A timezone per account.** Rejected: an open instance has no account, and the device already knows its date.
- **Compute the status in the client.** Rejected: every client would repeat the rules.

## Consequences

- The same task can have a different status for two members in different timezones, for some hours.
- A future server-side reminder (email, push) has no client to ask, and will need its own answer.
