# OpenMaintenance

Tracking the maintenance of owned equipment (boats, cars, homes): what must be done, when, and what was done.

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
_Avoid_: Log entry, job

**Attachment**:
A file the user adds to an equipment (a document, e.g. a manual or an invoice) or to an intervention (a photo).
_Avoid_: Upload, blob, file

### Access

**Instance**:
One running OpenMaintenance and its data.
_Avoid_: server, site, deployment

**Open instance**:
An instance with no account: anyone who reaches it uses it without signing in.
_Avoid_: guest mode, anonymous mode, no-auth mode

**Account**:
What a person signs in with: a username and a password. "User" stays the person.
_Avoid_: user (for the account), login, profile

**Admin**:
An account that also manages the instance, not only its data.
_Avoid_: superuser, root, owner (owners belong to spaces)

**Set-password link**:
A one-time link, valid for a day, where the person behind an account chooses its password: when the account is created, or when the operator or an admin resets a forgotten one.
_Avoid_: reset link, activation link, magic link

**Invite**:
A one-time link, valid for a week, that an admin creates and sends: whoever opens it chooses a username and a password, and gets an account.
_Avoid_: invitation code, sign-up link, referral
