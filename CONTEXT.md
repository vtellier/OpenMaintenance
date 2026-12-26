# OpenMaintenance

Tracking the maintenance of owned equipment (boats, cars, homes): what its manufacturer asks for, when it is due, and what was done.

These are the terms of the code, the API and the specs. The screens use everyday words for some of them, listed in [doc/gui/design.md](./doc/gui/design.md#words-on-screen).

## Language

### Maintenance

**Equipment**:
A maintained thing, or a component of one, that tasks and interventions belong to (e.g. "Main Engine", "Life jacket (red)").
_Avoid_: Asset, item

**Decommissioned equipment**:
An equipment no longer in service (sold, removed, replaced), kept for its history. It records its date of decommissioning, the counterpart of its date of commissioning. Its tasks are never due.
_Avoid_: Retired, archived, deleted

**Group**:
A named set of equipments that organises the Equipments list (e.g. "Winches": port winch, starboard winch, port and starboard cabin-top winches). It has no tasks, interventions or status of its own. An equipment belongs to at most one group.
_Avoid_: Category, folder, system, tag

**Maintenance program**:
The tasks of an equipment: what its manufacturer asks for, and how often, copied from its manual. Helping its owner respect it is the first goal of the app.
_Avoid_: Service plan, schedule, checklist

**Task**:
A recurring maintenance checkpoint on one equipment, which says when it is next due.
_Avoid_: Job, schedule

**Interval task**:
A task due again after a number of months and/or hours counted from when it was last done.

**Expiry task**:
A task for a part that carries a printed expiry date, due when that date is reached rather than after an interval (e.g. "Replace CO2 cartridge"). The task stands for the part; parts are not modelled on their own.
_Avoid_: Part, obsolescence task

**Expiry date**:
The date printed on a part after which it must be replaced, recorded on the intervention that fits the part. One per expiry task: when several identical parts are replaced together, the earliest date is the one that counts.
_Avoid_: Obsolescence date, use-by date, best-before

**Current expiry date**:
The expiry date of the part already fitted when an expiry task is created, before any intervention records one.

**Intervention**:
A recorded maintenance action on an equipment, either for a task (standard) or a one-off (exceptional).
_Avoid_: Log entry

**Job**:
An intervention, on screen: "Save 3 jobs", "Delete this job". Never used for a task.

**Hour-meter replacement**:
An exceptional intervention recording that an equipment's hour-meter was changed or reset while the equipment kept its running time. It holds the date, the old counter's last reading and the new counter's first reading. An equipment can have several over its life.
_Avoid_: Meter reset, meter swap, offset

**Counter period**:
The days during which one hour-meter was in use on an equipment: from a replacement's date, included, to the next replacement's date, excluded. Every reading belongs to the counter period of its date, and is recorded as read on that counter.
_Avoid_: Meter era, segment

**Total hours**:
The equipment's running time at a reading, across every hour-meter it had: the reading plus what the earlier counters ran up to their replacement. With no replacement, it equals the reading.
_Avoid_: Real hours, engine hours, absolute hours, adjusted reading

**Reading**:
The number shown by an hour-meter, as read, never adjusted. The equipment keeps the current one, of the hour-meter in use.

**Reading in doubt**:
The current reading, when the intervention it may have come from was deleted or lowered. The user keeps it or corrects it; the app never lowers it by itself.

**Report**:
A printable document about one equipment, made of the tasks chosen as work to do and, optionally, chosen past intervention days, to hand to a professional.
_Avoid_: Export (the Markdown copy of the maintenance program), work order

**Due status**:
How a task stands today, worst first: overdue, incomplete, due soon, OK. Computed on each read, never stored; the tasks of a decommissioned equipment have none.

**Incomplete**:
The state of a task, or of an equipment, that lacks a value only the user can give (an expiry date, the starting point of a months interval, an hour-meter reading). It is not late and not on time: it is unknown, and the app never invents the value. It ranks after overdue and before due soon.
_Avoid_: Overdue (for a missing value), unknown, invalid, pending

**Set aside**:
The state of a task that cannot be done yet because it needs something first: a professional, a part, the right moment, or something else. It can have a date on which it comes back by itself. It stays as due as it was: setting a task aside moves it out of "Do next", never its due date.
_Avoid_: Snoozed, postponed, waiting, blocked, on hold

**Date baseline**:
The date a months interval is counted from: the task's last intervention, else the equipment's date of commissioning. A task with neither is incomplete.
_Avoid_: Start date, anchor

**Hours baseline**:
The total hours an hours interval is counted from: those of the task's latest intervention that has a reading, or 0 for a task never done. A task done only without a reading has none.

**Calendar date**:
A day on the calendar (`YYYY-MM-DD`) with no time of day and no timezone: an intervention date, a commissioning or decommissioning date, an expiry date, a next due date. Opposed to a timestamp, a moment in time (when something was created or uploaded).
_Avoid_: Timestamp (for these), datetime

**Attachment**:
A file the user adds: a document (e.g. a manual or an invoice) or a photo to an equipment, or a photo to a task or to an intervention.
_Avoid_: Upload, blob, file

**Main photo**:
The one of an equipment's own photos that stands for it wherever it is shown. Optional: an equipment can have photos and no main photo, and its icon then stands in.
_Avoid_: Cover, avatar, primary picture, the equipment's photo

### Access

**Instance**:
One running OpenMaintenance and its data.
_Avoid_: server, site, deployment

**Open instance**:
An instance with no account: anyone who reaches it uses it without signing in. Its data is in one space.
_Avoid_: guest mode, anonymous mode, no-auth mode

**Account**:
What a person signs in with: a username and a password. "User" stays the person.
_Avoid_: user (for the account), login, profile

**Admin**:
An account that also manages the instance: its accounts, invites, backups and updates. Like any account, it sees only the spaces it is a member of.
_Avoid_: superuser, root, owner (owners belong to spaces)

**Set-password link**:
A one-time link, valid for a day, where the person behind an account chooses its password: when the account is created, or when the operator or an admin resets a forgotten one.
_Avoid_: reset link, activation link, magic link

**Second factor**:
An optional proof, after the password, that the person holds their phone: a 6-digit code from an authenticator app, which changes every 30 seconds. Each account turns its own on or off.
_Avoid_: 2FA, MFA, OTP, TOTP (in the UI), two-step verification

**Recovery code**:
A one-time code, made in a set of 10 when the second factor is turned on, that replaces a code from the app when the phone is lost.
_Avoid_: backup code (backups are the instance's archives), scratch code

**Pending session**:
The state between a right password and a right code, for an account with a second factor: a session that opens nothing but the code step, for 5 minutes.
_Avoid_: half session, partial sign-in

**Access token**:
What an agent presents to act for an account: a secret with a level of access (read; read and change; read, change and delete), a list of the account's spaces and an end. It works only on the MCP server, and is not a session.
_Avoid_: API key, API token, password

**Agent**:
The AI assistant, such as Claude or Mistral, that uses an access token.
_Avoid_: bot, assistant, client

**Invite**:
A one-time link, valid for a week: whoever opens it chooses a username and a password, and gets an account. An admin's invite gives an account in no space. An owner's invite is into their space, and someone who already has an account joins with it.
_Avoid_: invitation code, sign-up link, referral

### Spaces

**Space**:
The data some people share on an instance: equipments, with their groups, tasks, interventions and attachments (e.g. "Our boat", "Brother's house"). Every equipment belongs to exactly one space. A space has a name, and a slug that names it in URLs (`our-boat`), unique on the instance.
_Avoid_: workspace, household, team, organisation, tenant

**Member**:
An account in a space: it sees and changes all the space's data. Each member is an owner or not.
_Avoid_: user, collaborator, participant

**Owner**:
A member who also manages the space: invites people into it, changes roles, removes members, renames or deletes it. A space always has at least one.
_Avoid_: admin (an admin manages the instance), creator

**Current space**:
The space the app shows: the one in the page's address (`/s/our-boat/…`), chosen in the space switcher. `/` opens the last one used on the device.
_Avoid_: active space, selected space
