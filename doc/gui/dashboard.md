# Home (Dashboard)

The landing screen of a space. It answers: *"What should I do next, to stay on the maintenance programs of my equipment?"*

The specs and the code call it the Dashboard; the screen says **Home** ([design.md](./design.md#words-on-screen)).

## Content

From top to bottom. A section with nothing to show is left out, except in [an empty space](#empty-space).

1. [Header](#header)
2. [Do next](#do-next)
3. [Tasks that may be overdue](#tasks-that-may-be-overdue)
4. [Hour meters](#hour-meters)
5. [Coming up](#coming-up)
6. [Can't do yet](#cant-do-yet)
7. [Equipment](#equipment)

The tasks of a [decommissioned](../data-model.md#decommissioning) equipment are never on Home: they have no due status.

### Header

On the `deep` background: the space's name, today's date, and the space's [drawing](../spaces.md#drawing) on the right. On a phone, the Settings button is at the top right. With two spaces or more, the name is the [space switcher](./navigation.md#the-space-switcher).

### Do next

Title **Do next**, subtitle "To stay on your maintenance programs", and the count on the right: "9 overdue".

- **What it holds**: the **overdue** tasks that are not [set aside](../data-model.md#set-aside), in [urgency order](../data-model.md#ranking-tasks-by-urgency).
- **The first three are cards**: the equipment's picture, the task's name, the equipment's name and how late it is. The first card is the largest on a phone.
- **A card opens the [task page](./tasks.md#task-page).** Its buttons are **Log work**, which opens [Log work](./interventions.md) with this task and takes the free width beside **Set aside**, and **Set aside**, which opens [its form](./tasks.md#set-aside). On a phone, only the first card has the buttons.
- **"See 6 more overdue"**, full width under the cards, unfolds the others as rows, and becomes **"Show fewer"**.
- **Nothing overdue**: Do next has no card when no task is overdue and not [set aside](../data-model.md#set-aside). An empty space keeps [its own text](#empty-space). Three counts decide, over the tasks Home already uses: **late aside** (set aside and overdue), **all aside** (set aside, whatever their due status), and **may be overdue** (at least one [incomplete](../data-model.md#incomplete) task, set aside or not, as in [the block below](#tasks-that-may-be-overdue)).
- **The first message**:

  | May be overdue | Late aside | What shows |
  |---|---|---|
  | no | 0 | Green message. Title **"Well done!"**, text "Nothing is late: you are up to date with every maintenance program." |
  | no | 1 or more | Green message. Title **"Well done!"**, text "Every late task you can do now is done." |
  | yes | 0 | Plain text, no tick, no congratulations: "No task is known to be late.", as the app cannot promise more. |
  | yes | 1 or more | Plain text, no tick, no congratulations: "No other task is known to be late." |

- **The second message, the info**, right under the first, when *all aside* is 1 or more, in all four cases:

  | Case | Text |
  |---|---|
  | All of them late | "5 late tasks are set aside until you have what they need." / "1 late task is set aside until you have what it needs." |
  | None late | "2 tasks are set aside until you have what they need." / "1 task is set aside until you have what it needs." |
  | Some late | "6 tasks are set aside until you have what they need, 5 of them late." |

  Its link **"See them"** ("See it" for one) opens the [Can't do yet page](./tasks.md#cant-do-yet-page). It shows only while Do next has no card: with cards, the [Can't do yet](#cant-do-yet) section is enough, and that section, lower on the page, stays as it is.
- **Their look**: both are blocks as wide as the section, with the card radius (22 px), an icon of 28 px on the left and the text beside it — 14 px above the first, 10 px between the two. The green message has a `leaf` background, `ink` text and a tick in a circle in the `done` color ([design.md](./design.md#colors)); the info message a `mint` background, `ink` text, an "i" in a circle in `ink` and the link in `link`, on the right. Not dismissible, no animation; the icons are decorative, the text carries the meaning. The orange "may be overdue" block keeps its place under them.

A task that is due soon is not here: it is on the timeline when it has a date in the period, and under [Hour meters](#hour-meters) when its hours are running out.

### Tasks that may be overdue

An orange block with a warning sign, right under the cards, when at least one task is [incomplete](../data-model.md#incomplete). It matters as much as a late task: the app cannot warn about a date it does not have.

- **Title**, at the card-title size ([design.md](./design.md#type-shape-and-pictures)): "1 task may be overdue", "3 tasks may be overdue".
- **Text**: the first two tasks as links, with their equipment, then "and 1 more", then what is missing:

  | What is missing, over all these tasks | Text |
  |---|---|
  | Only when they were last done (`date_baseline`) | "The app doesn't know when they were last done." |
  | Only an expiry date (`expiry_date`) | "The app doesn't know their expiry date." |
  | Only a reading (`hours_reading`) | "The app doesn't know the hour meter's reading." |
  | More than one of these | "The app needs a date or a reading to follow them." |

- **One button**, "Give a date" or "Give dates" ("Give the reading" when only readings are missing) — the dark button (`ink` background, `bg` text), not coral: Home's one coral button is the first card's **Log work** ([design.md](./design.md#colors)). It opens [one form for all of them](./tasks.md#give-the-missing-dates).
- A task that is set aside stays in the block: what it lacks is a value, not the work.

### Hour meters

For each equipment with an hour meter: its reading, the hours left before its next work, and the reminder to read it again. They are together because the hours left are only as right as the last reading.

```
Hour meters
2 are due for a reading. If they have run since,            ( Read them )
fewer hours are left than shown.

[pic] Main engine                1,284 h, read 12 days ago
      [==============-----------]
      59 of 100 h used                         at most 41 h left
      Oil change and 2 more within 10 h

[pic] Watermaker                 537 h, read 2 days ago
      [=======------------------]
      537 of 2,000 h used                           1,463 h left
      High-pressure pump seals
```

- **What it covers**: every equipment in service that tracks hours, whether its reading is old or not. Without any, the section is left out.
- **Order**: the fewest hours left first, then those with no hours left to show, by name. The first three show; **"See 2 more"** unfolds the others, and becomes **"Show fewer"**.
- **An equipment's line**: its picture, its name and its reading with its age, "1,284 h, read 12 days ago". The age is in the `warning` color after **7 days** (`hours_updated_at`). It opens the equipment's page.
- **The next work** is the task with the fewest hours left (`due_in_hours`), among its tasks that have an hours interval, are not overdue and are not [set aside](../data-model.md#set-aside). A task counted in both months and hours is one of them, even when it is on the timeline too.
- **The bar** is that task's hours interval: "59 of 100 h used" on the left, "41 h left" on the right. Full means due. The bar and the hours left are in the `warning` color when the hours left are in the [due-soon window](../data-model.md#due-soon-window).
- **"At most"**: with a reading older than 7 days, "at most 41 h left", as the equipment may have run since.
- **Under the bar**, the task's name, which opens the [task page](./tasks.md#task-page), then "and 2 more within 10 h" when others come within 10 h after it. So a task due soon by its hours is always named or counted here.
- **Overdue by hours**: "2 overdue by hours, in Do next", under the bar of the next task, or alone when no other task has hours left. The bar never stands for an overdue task.
- **No bar** when no task has hours left to show: the line has the name and the reading only.
- **No reading yet**: "No reading yet" in place of the reading, and no bar.

**The reminder** is a line at the top of the section. The section never has a second one.

- **An equipment is due for a reading** when its reading is older than 7 days, or when it has none, unless the [block above](#tasks-that-may-be-overdue) already asks for it.
- **Text**: "Main engine is due for a reading. If it has run since, fewer hours are left than shown.", or "2 are due for a reading. If they have run since, fewer hours are left than shown." When none of them shows hours left, only the first sentence.
- **One button**, **Read it** or **Read them**, opens one form for all those due, the ones not unfolded included: those with no reading yet first, then the oldest reading.
- **Nothing due**: the line goes away, and **Update** beside the title opens the same form for every equipment of the section.

**The form**, titled "Read the hour meters": "Leave the number as it is when it has not run since."

- One field per hour meter, "Main engine, read 12 days ago", prefilled with the current reading, never the total hours. It cannot be lower. An equipment with no reading yet has an empty field, "Tender outboard, no reading yet", which may stay empty.
- **Save** confirms every field that holds a number, changed or not (`PUT /equipments/{id}/hours`): the reminder goes away for a week. An emptied field is not saved, and its equipment stays due.
- A reading left as prefilled that changed elsewhere is not saved: nothing is, and the field takes the new one ([the rule](./interventions.md#a-reading-that-changed-elsewhere)).
- Each reading is saved on its own. A refused one keeps the form open and says beside it why the server refused ([localisation.md](../localisation.md#what-the-server-refuses)), and the others are saved.
- The message says "Hour meter updated." or "Hour meters updated.", then "2 more overdue." when the new readings made tasks overdue: they are now in Do next, higher on the page.

### Coming up

A timeline of the next due dates, over every equipment.

```
Coming up                     [x] Show late tasks   ( 3 months | 6 months | 1 year )
                              Dec |      Jan        Feb        Mar
Strip, clean and grease   ========| 61 days late
Fuel filter               |       |    o 15 Jan
Fire extinguisher check   |       |                 o 21 Feb
Life raft service         |       |                 ( ) 22 Feb, back on your list
```

- **Period**: 3 months, 6 months or 1 year from today. It starts on 3 months.
- **Late tasks**: a checkbox beside the period, "Show late tasks" ("Late tasks" on a phone) — on a phone the period switch sits left of the checkbox, as in the approved prototype. Checked, the late tasks shown in Do next come first, each with a bar from its due date to today. A task overdue by its hours has no such date: it gets a dot on today, "32 h over". A set-aside task is not among them. It starts checked on a computer and unchecked on a phone.
- Both choices are remembered per browser.
- **One line per task, by date**: its name, its equipment, a dot at its next due date (`next_due_date`) and the date. A due-soon task's date is in the `warning` color. The line opens the task page.
- **A line stands for the next time only**: a monthly task has one dot, not three.
- **A set-aside task with a return date** has a hollow dot at that date, "22 Feb, back on your list", and none at its due date. One without a return date is not on the timeline: it is under Can't do yet.
- **Tasks counted only in hours are not on the timeline**, nor listed under it, even when due soon: they have no date, as nobody knows when the hours will be reached. They show under [Hour meters](#hour-meters) instead. A task counted in both months and hours has its dot when its date is in the period, with its hours on the same line: "15 Jan or 118 h".
- **A task's text sits left of its dot** near the right edge, so it is never cut.
- **The axis** names the months: every one while they do not touch, and past that an even thinning — every second or third — so that no month is skipped between two named ones unless all are thinned out evenly. When the start's month would touch the next, the start's month is the one left out: the names then start at the next month, and the even thinning applies from there. Today is a coral line. With late tasks shown, the axis starts at the oldest due date, 75 days ago at most; an older bar is cut at the edge.
- **Nothing in the period**: "Nothing in this period."

### Can't do yet

Title **Can't do yet**, subtitle "Set aside until you have what they need." One tile per reason that has tasks, up to three on one row on a phone as on a computer: "3 need a professional", "1 needs a part", "1 needs the right moment", "1 needs something else". A tile opens the [Can't do yet page](./tasks.md#cant-do-yet-page).

### Equipment

Title **Equipment**, with "See all 10" on the right. The 4 equipments in service with the [worst status](../data-model.md#equipment-status) first (5 on a computer), then by name, as [cards](./equipments.md#card).

## Timing text

How a task stands, in words. Every screen, the Markdown export included, uses the same text, made from `due_status`, `due_trigger`, `due_in_days` and `due_in_hours` ([data-model.md](../data-model.md#driving-trigger-and-amount)), never guessed from a date.

| Status | Driving trigger | Short text | On the task page |
|---|---|---|---|
| Overdue | months, `due_in_days` below 0 | "15 days late" | "15 days late. It was due on 9 Dec." |
| Overdue | months, 0 | "Due today" | "Due today." |
| Overdue | hours, rounds below 0 | "32 h over" | "32 h over. It was due at 480 h." |
| Overdue | hours, rounds to 0 | "Due now" | "Due now, at 480 h." |
| Overdue | expiry, below 0 | "Expired 3 days ago" | "Expired 3 days ago, on 21 Dec." |
| Overdue | expiry, 0 | "Expires today" | "Expires today." |
| Incomplete | any | "May be overdue" | What it lacks, as [below](#what-a-task-lacks) |
| Due soon, OK | months | "15 Jan" | "Next on 15 Jan, in 22 days." |
| Due soon, OK | hours | "118 h left" | "Next at 630 h, 118 h left." |
| Due soon, OK | expiry | "Expires 15 Jan" | "Expires on 15 Jan, in 22 days." |
| OK | none | "No date yet" | "No date yet: log it once with the hour meter's reading." |

- One day reads "1 day late", "in 1 day". Hours are rounded to the nearest whole hour.
- **Colors**: `late` for overdue, `warning` for due soon and may be overdue, `muted` for OK.
- **On an equipment with an [hour-meter replacement](../data-model.md#hour-meter-replacement)**, "at 630 h" is in total hours and says so: "at 3,000 h total".
- **"No date yet"** is the one case with no status of its own: a task counted in hours, done but never with a reading ([Hours baseline](../data-model.md#hours-baseline)).

### What a task lacks

| `missing` | On the task page |
|---|---|
| `date_baseline` | "It may be overdue: the app doesn't know when it was last done." |
| `expiry_date` | "It may have expired: the app doesn't know its expiry date." |
| `hours_reading` | "It may be overdue: the app doesn't know the hour meter's reading." |
| two of them | Both sentences, one after the other |

## Empty space

A space with no equipment yet, or no task yet. The four sections of the table stay, each with one line that says what will be there, so a new user sees what the app does and the [tour](#tour) has something to point at.

| Section | Text |
|---|---|
| Do next | "The most urgent work of your maintenance programs will be here." With **Add your first equipment**, or **Add a task** when there is an equipment. |
| Coming up | "What is due in the next months will show on a timeline." |
| Can't do yet | "Work that needs a professional or a part first can wait here." |
| Equipment | "Your boat's engine, your car, your boiler: each with its maintenance program, photos and documents." |

Once the space has a task, a section with nothing to show follows its own rule above. The guided start for new users is issue #312.

## Tour

Six steps, shown over the real screen: the part concerned is lit, the rest is darkened, and a card next to it explains it.

| Step | Points at | Title | Text |
|---|---|---|---|
| 1 | The first card of Do next | Start here | "The app follows the maintenance program of each equipment and puts the most urgent work first. Open a card to see what to do." |
| 2 | Its **Set aside** button | Can't do it now? | "Set it aside and say what it needs first: a professional, a part, the right moment or something else." |
| 3 | Coming up | See what is coming | "What the maintenance programs ask for in the next 3 months to a year. Tap a line to open the task." |
| 4 | **Log work** | Log what you did | "Tick everything you did, several tasks at once. The app works out the next dates." |
| 5 | Search | Find anything | "Names, descriptions, comments and documents. Try an oil grade or a part name." |
| 6 | Equipment, in the navigation | All your equipment | "Each one has its maintenance program, copied from the manual, with its photos, documents and history." |

- **When**: the first time Home opens in a browser, for a new user and after the upgrade alike. Whether it was seen is remembered per browser. **Settings → Show the tour** plays it again.
- **Next**, **Back** and **Skip**; Escape skips. "2 of 6" says where it is. Ending or skipping marks it as seen.
- **A step whose part is not on the screen** points at its section instead (the section of an empty space); without that either, the step is left out.
- It never opens over another dialog, nor on a page other than Home.
