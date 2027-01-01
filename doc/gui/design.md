# Design

What every screen of the web UI shares: the principles, the words, the look and the common parts. The native apps ([ADR 0005](../adr/0005-react-web-ui.md)) follow the same principles and words with their own platform's controls.

## Principles

1. **The maintenance program comes first.** The tasks of an equipment are what its manufacturer asks for, and how often. The app exists to help its owner respect that program, and its texts say so.
2. **Read first, edit on demand.** Tapping a thing opens a page to read it. Editing is a separate button.
3. **The phone looks up and logs, the computer plans and organises.** Both do everything, but each has its own layout.
4. **Red means late, and nothing else.** A delete button is red only in the dialog that confirms the delete.
5. **Never invent a value.** What the app does not know, it says it does not know ([Incomplete](../data-model.md#incomplete)).
6. **Say what happened, and let the user take it back.** Every save ends with a short message, with **Undo** where it says so below.

## Words on screen

The screens use everyday words. The code, the API and the database keep their names, and so do these specs when they speak of the data. [CONTEXT.md](../../CONTEXT.md) holds the definitions.

| In the code and the specs | On screen | Instead of |
|---|---|---|
| Dashboard | Home | Dashboard |
| equipment, equipments | Equipment | Equipments |
| the tasks of an equipment | Maintenance program | Tasks |
| task | Task | |
| a task's description | What to do | Description |
| an equipment's description | Notes | Description |
| intervention | Job (one of them), "Done on…", "Done before", History (all of them) | Intervention |
| to log an intervention | Log work | Log intervention, and Done on a task. **Done** still closes a dialog |
| exceptional intervention | One-off repair | Exceptional intervention |
| `location` | Place | Location |
| `comments` | Comment | Comments |
| hour-meter, `hours` | Hour meter | Hour-meter |
| `commissioned_at` | In service since | Date of commissioning |
| `decommissioned_at` | Out of service since | Decommissioned on |
| decommissioned | Out of service | Decommissioned |
| overdue | "15 days late", "32 h over"; "2 overdue" for a count, "Overdue" for a heading | Overdue — 15d ago |
| incomplete | May be overdue | Incomplete |
| set aside | Set aside (the action, and the mark on a row), Can't do yet (the section and the note) | |

The printed [report](./report.md) keeps its own words: it is read by someone who has never seen the app.

### Dates and numbers

Dates, numbers, file sizes and hours follow the reader's language and region ([localisation.md](../localisation.md#formats)). With no saved choice, both follow the browser ([localisation.md](../localisation.md#which-language-is-used)). The other specs write their examples in English, and some write a date "24 Apr": the app writes it in the order of the locale.

- **A date** reads "Apr 24" in the United States, "24 Apr" in the United Kingdom, "24 avr." in French and "24 abr" in Spanish. The month is always in letters, so the date cannot be misread, whatever the reader's country.
- **Its year** shows when it is not this year's: "Apr 24, 2027". A date in the next 120 days leaves its year out even across New Year. The **Dates** button of [History](./history.md) always shows it.
- **Home's header** names the day, and the month in full: "Thursday, December 24". The [timeline](./dashboard.md#coming-up) names its months short: "Dec", "janv.".
- **A calendar date** is never moved by a timezone ([data-model.md](../data-model.md#calendar-dates-and-timestamps)).
- **Time that has passed or is left** is in days up to 60 days, then in months: "12 days ago", "5 months ago". How late a task is stays in days.
- **Ages, time left and due texts** are whole sentences with their plural forms, never joined from pieces: "1 day late", "15 days late".
- **Numbers** take the region's separators: "12,500", "12 500" or "12.500".
- **Hours and file sizes** keep a no-break space before their unit: "1,500 h", "4.7 MB". French writes sizes in "o", "Ko", "Mo" and "Go".
- **Lists of names** are sorted by the rules of the language in use.
- **The Markdown export** keeps `YYYY-MM-DD`: it is pasted elsewhere. Its hours follow the region.
- **The printed [report](./report.md)** follows the report's own language, never the region.

## Look

### Colors

Each color has a light and a dark value. A component names the token, never a value.

| Token | Light | Dark | For |
|---|---|---|---|
| `bg` | `#ffffff` | `#0c1d24` | The page |
| `soft` | `#f3f7f7` | `#152d36` | Cards, the timeline |
| `mint` | `#e3f0f0` | `#1f3f4a` | Secondary buttons, notes, the emoji's background, Home's info [Do next message](./dashboard.md#do-next) |
| `line` | `#dbe6e7` | `#274550` | Dividers |
| `ink` | `#12303a` | `#eaf4f5` | Text |
| `muted` | `#4d6670` | `#a3bcc3` | Secondary text |
| `link` | `#0d4b5e` | `#8fd3df` | Links, the text of secondary buttons |
| `deep` | `#0d4b5e` | `#0a3543` | The header |
| `coral` | `#ff7a59` | `#ff7a59` | The main action of a screen, the focus outline, today on the timeline. Its text is `#2b0f07` |
| `late` | `#a8330f` | `#ffab90` | Overdue |
| `warning` | `#9a4a08` | `#ffb877` | Due soon, may be overdue, an old hour meter |
| `peach`, `sky`, `leaf` | `#f9d9b8`, `#cfe3f3`, `#dcebd2` | `#573a20`, `#1d3f56`, `#2c4527` | Backgrounds: the warning block, the tiles of [Can't do yet](./dashboard.md#cant-do-yet), the set-aside note of a [task page](./tasks.md#task-page), and `leaf` also Home's green [Do next message](./dashboard.md#do-next) |
| `dot` | `#1c7f93` | `#6cc7d6` | A coming task on the timeline |
| `done` | `#2b7a3d` | `#8fd99a` | The tick of Home's green [Do next message](./dashboard.md#do-next), on `leaf`: contrast 4.26 light and 6.32 dark, for the 3:1 asked of icons |

- **Text has a contrast of 4.5:1 or more** on its background, in both themes; icons and outlines 3:1.
- **A color never carries the meaning alone**: a text always says it too.
- **A screen has one coral button at most in view**, its main action. On Home, it is the first card's **Log work**; the **Give dates** of the may-be-overdue block is the dark button.

### Type, shape and pictures

- **Figtree**, served by the app like the present fonts (SIL Open Font License), replaces Inter. JetBrains Mono stays for codes and keys. No font comes from another site.
- **Sizes**: page title 30 px, section title 21 px, card title 16 px, text 16 px, secondary text 14 px. Nothing is smaller than 12 px. A page title keeps the prototype's tight leading (line-height 1.1), so it sits close to what it introduces. Page titles and section titles have weight 800 everywhere; not concerned: the "may be overdue" title (16 px, weight 700), the titles inside the search panel, and the printed report.
- **Line height**: the app's base line height is 1.45. Texts with their own line height keep it.
- **Rounded shapes**: cards 22 px, buttons fully round, pictures in a list 14 px.
- **Pictures first**: an equipment shows its [main photo](./photos.md#main-photo), or its emoji on a `mint` background.
- **Icons** are drawn as inline SVG lines in one file of the app. No icon library.

## Common parts

The app builds its own small set and adds no UI library.

| Part | Rules |
|---|---|
| **Button** | Main (coral), secondary (`mint`), dark (`ink` background, `bg` text), text only. On a colored note, a button sits on the `bg` color. 44 px high at least. |
| **List row** | Picture or icon, title, one line under it, a value on the right. The whole row is the link. |
| **Card** | Picture on top, title, one line. |
| **Page top bar** | On a page below a section: **Back** with the name of where it leads, then **Edit** and **⋯**. |
| **⋯ menu** | The rarer actions, **Delete** last. |
| **Form** | A dialog on a computer, a full-screen sheet on a phone, with **Save** always in view. Closing it with changes asks first: "Leave without saving?". So does leaving the page: a link asks the same question, Back and reload get the browser's own asking. While it saves, its fields are locked and **Cancel**, Escape and a click outside do nothing; after a refused save, everything is usable again with what was typed, and what was not saved still counts as a change. Once saved, a form that opens another page closes, so a user who stays, because the page holds something else unsaved, finds the page usable. Back to a page left by a save or by **Leave** shows it loaded anew. A field or select keeps a visible outline — the 3:1 every outline keeps ([Colors](#colors)). |
| **Confirm** | Says what goes away and that it cannot be undone. **Delete** in red, **Keep it** focused. |
| **Message** | At the bottom, for 7 seconds: "Set aside." with **Undo** when there is one. It waits while the pointer or the focus is on it, and is announced to screen readers. |
| **Photo grid and viewer** | [photos.md](./photos.md). |

**Undo** exists for logging work ([interventions.md](./interventions.md#undo)), for **Set aside** and for **Bring back**. A delete has no undo: it asks first.

## Layout

- **One breakpoint for the layout, 1024 px**, the one of the [navigation](./navigation.md#navigation-pattern-responsive). Below it, one column and the bottom tabs. From it up, the top bar, a 1200 px page at most, and two columns on the equipment and task pages.
- **From 360 px wide, nothing scrolls sideways**, except the printed sheet of the report.
- **On a phone (640 px and narrower), every page keeps 20 px side margins**, as Home does.
- **While a page loads**, its title and grey shapes of its content show, never a blank page. **A load that fails** says so in place, with **Try again**.

## Accessibility

- Everything works with the keyboard, with a visible focus outline.
- A dialog takes the focus, closes with Escape and gives the focus back.
- Every icon button has a name. Every photo has a text: what it belongs to.
- The timeline is a list for screen readers: task, equipment, date.
- Movement is short, and off when the device asks for less motion.
