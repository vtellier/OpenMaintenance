# Equipment report

A **Report** page for one equipment, `/s/:slug/equipments/:id/report` ([navigation.md](./navigation.md#url-structure)), that prints a short document to hand to a professional (a yard, a mechanic) when asking for work:

1. a header: the equipment, its hour-meter reading, the day of the report;
2. optionally, **Last interventions**: past intervention days the user picks;
3. **Work to do**: the tasks the user picks, in the order the user sets, each with its delay and its last intervention (date, hour-meter, who, where).

On screen, the page has controls to pick and order what is printed, and a live preview of the document. **Print** prints the document alone, on A4 or Letter, black on white.

Frontend only: the data already comes from the API the equipment page uses. No API, backend or database change.

## Where this comes from

This spec comes from a report built by hand, outside the app, for the diesel engine of a sailboat (the one in #118), over about ten rounds of feedback with the owner, who printed it for a yard. Each rule below comes from one of those rounds. The ones that are easy to get wrong:

| Lesson | Rule in this spec |
|---|---|
| The owner only wanted a few tasks, in their own order, not the app's list. | Pick tasks with checkboxes and shortcuts, reorder them by drag, buttons or keyboard. Only picked tasks print. |
| The professional reads another language than the app's. | The document has its own language picker (EN, FR, ES, DE). |
| A task never logged showed "8 247 days late", counted from the commissioning date. That number means nothing to a reader. | An interval task with no intervention reads **Date unknown**, never a number of days. |
| Notes, task numbers, urgency and "hours late" were noise for the reader. | The table has exactly the columns below. |
| Intervention comments held invoice amounts, which should not go to a professional who is asked for a quote. | Comments are off in the printed history unless the user turns them on. |
| "Main interventions" written by hand grouped many records of one day (a refit = 18 records) into one line. | History lists **days**, one line per date, and the user ticks the days to print. |
| The owner wanted the work list to start on its own page. | When the history prints, **Work to do** starts on a new page. |
| Page breaks are ignored when the document is printed from inside a frame. A modal prints the page behind it. | The report is a full page of its own, never a modal or an iframe. |
| Narrow-screen CSS (`max-width`) also applies on paper (an A4 page is about 700 px wide), which turned the table into cards. | Every narrow-screen rule of the report is inside `@media screen`. |
| Browsers drop background colours when printing by default. A dark theme printed light text. | Print forces light colours. Nothing in the document relies on a background colour. |
| The first print came out on Letter with half a page empty and a table cut in the middle. | The document must fit both A4 and Letter. Rows never split. The table header repeats on each page. |

## Decisions

1. **Language**: a picker on the report page, independent of the app's language: English, Français, Español, Deutsch. Only the document's text is translated (the strings below). The page's controls stay in English like the rest of the app. The app's own [localisation](../localisation.md) is not built yet (#385); the report will keep its own strings, German included.
2. **Hours**: the report prints the hour-meter readings as they are stored, or total hours once the equipment has an hour-meter replacement. Every hour value goes through one lib function (see [Total hours](#total-hours-118)).
3. **History**: the user ticks intervention days to print. None is ticked by default. Comments are hidden by default.
4. **Remembered per browser**: the language, the title, the subtitle, the task selection and order, the history days and the comments switch are kept per equipment in `localStorage`. **Reset** goes back to the defaults.

## Spec

### Entry point

**Report**, under the maintenance program on the [equipment page](./equipments.md#equipment-page), beside **Export** (see [tasks.md](./tasks.md#export-tasks)), and in the page's **⋯** menu. Like Export, it is not shown when the equipment has no tasks. It is a plain link to `/s/<slug>/equipments/<id>/report` (`<a className="btn">`): a full page load, as every page is (ADR 0005).

### Route

- The route is `/s/:slug/equipments/:id/report`, a page of an equipment: it follows [the rules for addresses that name another space](./navigation.md#addresses-that-name-another-space), and `/equipments/:id/report` (from before v2.1.0) opens it under the equipment's space. Like Equipment detail, the route awaits `getEquipment` for the title: `"<name> report | OpenMaintenance"`, falling back to `"Equipment #<id> report | OpenMaintenance"`. The browser offers `document.title` as the PDF's file name when the user picks "Save as PDF".
- The page is wrapped in `<App currentPath={pathname}>`. `isActiveSection` already highlights Equipments for this path, so check it rather than change it.
- No backend change: `backend/internal/spa/spa.go` already serves `index.html` for `/s/our-boat/equipments/3/report`.

### Data

Load what `EquipmentDetailPage`'s reload loads, in an effect with an `AbortController` (React skill, "Loading data"):

- `equipmentApi.getEquipment({ id })`, then `toEquipmentRow`;
- `taskApi.listTasksByEquipment({ equipmentId, today: apiToday() })` (the user's own date, [ADR 0013](../adr/0013-the-client-sends-its-today.md)), then `toTaskRow`, sorted with `byUrgency` (`lib/urgency.ts`);
- `interventionApi.listInterventions({ slug })`, then `toInterventionRow`, filtered with `equipmentInterventions(…, equipmentId, equipmentTasks)` (`lib/interventions.ts`).

A task's **last intervention** is `lastInterventionOfTask(interventions, task.id)`, the first one under Done on the [task page](./tasks.md#task-page).

A load error shows the app's usual error state: *"Equipment not found."* on a 404, else *"Failed to load the report"*. While loading, show the usual loading state.

### The page on screen

From top to bottom (desktop):

1. **Toolbar** (screen only): a back link `← <icon> <name>` to the equipment's page, then on the right **Reset** (`button button--secondary`) and **Print** (`button button--main`, calls `window.print()`).
2. **Controls** (`.report-controls`, screen only), three groups:
   - **Document**:
     - **Report language**: a select with English, Français, Español, Deutsch.
     - **Title**: a text field, prefilled with `<icon> <name>`. Emptied, the default comes back.
     - **Subtitle**: an optional text field, empty by default, placeholder *"e.g. boat name, serial number"*.
   - **Tasks**, with the count *"3 of 20 tasks selected"*:
     - the shortcut bar **All**, **Overdue**, **May be overdue**, **Due soon**, **None**: reuse `selectionFor` and `shortcutDisabled` from `lib/taskExport.ts`. A shortcut replaces the selection and keeps the order. On the report page, **Overdue**, **May be overdue** and **Due soon** are disabled as well when they would select no task (`selectionFor` for the shortcut is empty): clicking one would only swap the document for `noTaskSelected`. **All** and **None** stay enabled whatever the list holds. This is a rule of the report page, next to the shared ones: `shortcutDisabled` keeps its decommissioned-only meaning in `lib/taskExport.ts`, and the Export dialog does not change.
     - a sort bar *"Sort:"* **Urgency**, **Oldest intervention**, **Name**. A sort reorders the whole list and keeps the selection.
     - one row per task, in the current order: a checkbox whose label is the task name, the urgency indicator (`dueIndicator` from `lib/taskRow.ts`, none on a decommissioned equipment), a drag handle, and **Move up** / **Move down** buttons.
   - **Last interventions**: one row per **intervention day** of the equipment, newest first, each with a checkbox: the date (`formatCalendarDate`), the number of interventions, and their labels, shortened with "…". Then a **Show comments** checkbox, unchecked by default. When the equipment has no intervention, the group says *"No interventions yet."*
3. **Preview**: the document itself (`article.report-doc`), styled as a white sheet as wide as the printed text (about 190 mm), so it wraps on screen as it will on paper. It updates on every change.

From 1024 px up, the controls and the preview may sit side by side (controls about 22rem wide on the left, the preview on the right). Below that they stack, controls first. Because the shell's 960 px column is narrower than both, the report page widens it from 1024 px: `.app-content:has(.report-page)` is `min(1240px, 100vw - 32px)` wide, enough for the controls and the whole sheet from about 1280 px. The sheet keeps its printed width (190 mm of text plus its padding), so on a narrower preview it scrolls sideways inside its container.

### The document (what prints)

#### 1. Header

- **Title**: the Title field, or `<icon> <name>` when it is empty, as `h1`.
- **Subtitle**: the Subtitle field, on its own line, left out when empty.
- **Meta line**, its parts joined by ` · `:
  - `Hour-meter 1,492 h` (`hourMeter`), only when the equipment tracks hours and has a reading;
  - `Decommissioned on <date>` (`decommissionedOn`), only when it is decommissioned;
  - `As of <today>` (`asOf`), always.

#### 2. Last interventions (only when at least one day is ticked)

Heading `lastInterventions`. One line per ticked day, **oldest first** (it reads as a story):

| Part | Content |
|---|---|
| Date | The day, in the report's date format |
| Hours | The highest `hours_at` among that day's interventions, or nothing when none has one |
| Text | **The labels** in bold: the task name of each standard intervention, the `exceptional_label` of each exceptional one, without duplicates, in the order they were logged (by id), joined by `, `. Then ` — ` and the day's distinct `location` values joined by ` · `, then the distinct `performed_by` values joined by ` · `. Empty values are left out, and so is ` — ` when nothing follows it. |
| Comments | Only with **Show comments**: one line per intervention that has a comment, `<label>: <comment>`, line breaks kept |

#### 3. Work to do

Heading `workToDo`, then a table of the selected tasks in the chosen order. With no task selected, the table is replaced by `noTaskSelected`.

| Column | Header (`label` / small `sub` under it) | Cell |
|---|---|---|
| No. | `colNumber` | 1, 2, 3… the position in the printed list |
| Task | `colTask` | The task name |
| Overdue | `colOverdue` / `colOverdueSub` | Two lines, see below |
| Hour-meter | `colHours` / `colHoursSub` | The last intervention's `hours_at` (`2,773 h`), or `unknown` |
| Done by | `colDoneBy` | The last intervention's `performed_by`, or `unknown` |
| Location | `colLocation` / `colLocationSub` | The last intervention's `location`, or `unknown` |

- The Hour-meter column is left out when the equipment does not track hours and no printed row has an `hours_at`.
- `unknown` is in italics.
- Values are trimmed. An empty string counts as missing.

**Overdue cell, line 1:**

| Case | Line 1 |
|---|---|
| Equipment decommissioned | `—` |
| **Interval task with no intervention of its own** | **`dateUnknown`**, in bold. Never a number: its due date counts from the commissioning date or from 0 h, which a reader cannot use. |
| Driving trigger `months` or `expiry`, `due_in_days` < 0 | `daysLate` with −`due_in_days` (`187 d`), in bold |
| … `due_in_days` = 0 | `dueToday` |
| … `due_in_days` > 0 | `dueInDays` (`in 12 d`) |
| Driving trigger `hours`, `due_in_hours` rounds below 0 | `hoursLate` with the rounded amount (`32 h`), in bold |
| … rounds to 0 | `dueNow` |
| … rounds above 0 | `dueInHours` (`in 8 h`) |
| Expiry task with no expiry date | `noExpiryDate`, in bold |
| **Incomplete** task whose missing value is the hour-meter reading (`due_trigger` `hours`, no `due_in_hours`) | `readingUnknown`, in bold |
| No rule applies (no `due_trigger`) | `—` |

The trigger and the amounts are the API's `due_trigger`, `due_in_days` and `due_in_hours` (`doc/data-model.md`, "Driving trigger and amount"). Never derive them from dates. The incomplete cases come from `due_status` and `missing` (`doc/data-model.md`, "Incomplete"); the document never says "incomplete": it says what is unknown, in the reader's terms, and an incomplete task is never printed as late.

**Overdue cell, line 2**, small: the last intervention's date, or `neverLogged` when there is none.

#### 4. Note

Under the table, small, in this order and joined by a space. Each note prints only when the document shows what it explains — a note about nothing the reader can see is noise:

- `noteOverdue`, only when some printed row's Overdue cell line 1 is a timing value: `daysLate`, `hoursLate`, `dueToday`, `dueNow`, `dueInDays` or `dueInHours`.
- `noteHours`, only when the Hour-meter column is printed.
- `noteUnknown`, only when some printed row shows `dateUnknown` in its Overdue cell, or an italic `unknown` in its Hour-meter, Done by or Location cell.
- `noteReading`, only when some printed row shows `readingUnknown`.
- `noteLocation`, only when a task row prints.

When none applies — the `noTaskSelected` document, for instance — there is no note line at all.

### Task selection and order

- **Defaults:** the order is `byUrgency`. The selection is the tasks that are overdue, incomplete or due soon: a task that read "overdue, never done" before it became incomplete is still selected, and a professional is told what is unknown rather than not told about the task. On a decommissioned equipment the order is by name (which `byUrgency` already gives with no status), and every task is selected.
- **Move:**
  - **Move up** and **Move down** move a task by one place. They are disabled at the ends.
  - **Keyboard:** ArrowUp and ArrowDown on a focused handle move the task too. Focus stays on the moved task's control.
  - **Drag:** the handle drags with **pointer events** (mouse, touch, pen): `touch-action: none` on the handle, `setPointerCapture`, the row inserted before the first row whose vertical middle is below the pointer, and auto-scroll when the pointer is near the top or bottom of the viewport. HTML5 drag and drop does not work on touch screens. Add no library.
  - The handle's accessible name is `Move <task name>`. The buttons are `Move <task name> up` and `Move <task name> down`.
- **Sorts:**
  - **Urgency**: `byUrgency`.
  - **Oldest intervention**: tasks never logged first, then by last intervention date, oldest first. Ties go by `byUrgency`.
  - **Name**: `localeCompare`, then id.
- The printed list is `order` filtered by `selected`. Printed numbers follow it.

### Language and formats

- The default report language maps the primary subtag of `navigator.language` to `en`, `fr`, `es` or `de`, else `en`. With #385, it becomes the app's language ([localisation.md](../localisation.md#the-report)). Once chosen, it is remembered (see below).
- The document's `lang` attribute is the report language (`<article lang="fr">`), so the browser hyphenates and spells correctly.
- **Dates**: `new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })` on `Date.UTC(y, m − 1, d)` for a `YYYY-MM-DD` calendar date. The UTC time zone keeps the day from shifting. Examples: fr `26 mai 2025`, en `May 26, 2025`. The app's `formatCalendarDate` is not used in the document: a printed page for a reader in another country follows the report language. The controls keep `formatCalendarDate`.
- **Hours and day counts**: `new Intl.NumberFormat(lang, { maximumFractionDigits: 0 })`, then U+00A0 and the unit. Examples: fr `2 773 h`, with a narrow no-break space from `Intl`; en `2,773 h`. A value and its unit never break across lines.
- **French text** puts a no-break space (U+00A0) before `:` and inside `« »`.

**Strings** (`{date}`, `{hours}`, `{n}`, `{total}`, `{old}`, `{new}` are placeholders):

| Key | en | fr | es | de |
|---|---|---|---|---|
| `workToDo` | Work to do | Travaux à effectuer | Trabajos a realizar | Auszuführende Arbeiten |
| `lastInterventions` | Last interventions | Dernières interventions | Últimas intervenciones | Letzte Arbeiten |
| `asOf` | As of {date} | État au {date} | Situación al {date} | Stand: {date} |
| `hourMeter` | Hour-meter {hours} | Compteur {hours} | Horómetro {hours} | Betriebsstunden {hours} |
| `hourMeterTotal` | Hour-meter {hours} · total {total} | Compteur {hours} · total {total} | Horómetro {hours} · total {total} | Betriebsstunden {hours} · gesamt {total} |
| `meterReplaced` | Hour-meter replaced on {date} ({old} → {new}) | Compteur remplacé le {date} ({old} → {new}) | Horómetro reemplazado el {date} ({old} → {new}) | Stundenzähler ersetzt am {date} ({old} → {new}) |
| `decommissionedOn` | Decommissioned on {date} | Hors service depuis le {date} | Fuera de servicio desde el {date} | Außer Betrieb seit {date} |
| `colNumber` | No. | N° | N.º | Nr. |
| `colTask` | Task | Tâche | Tarea | Aufgabe |
| `colOverdue` | Overdue | Retard | Retraso | Überfällig |
| `colOverdueSub` | and last known date | et dernière date connue | y última fecha conocida | und letztes bekanntes Datum |
| `colHours` | Hour-meter | Compteur | Horómetro | Zählerstand |
| `colTotalHours` | Total hours | Heures totales | Horas totales | Gesamtstunden |
| `colHoursSub` | at last intervention | à la dernière intervention | en la última intervención | bei der letzten Arbeit |
| `colDoneBy` | Done by | Travaux faits par | Realizado por | Ausgeführt von |
| `colLocation` | Location | Lieu | Lugar | Ort |
| `colLocationSub` | of last intervention | de la dernière intervention | de la última intervención | der letzten Arbeit |
| `dateUnknown` | Date unknown | Date inconnue | Fecha desconocida | Datum unbekannt |
| `neverLogged` | never logged | jamais enregistrée | nunca registrada | nie erfasst |
| `unknown` | unknown | inconnu | desconocido | unbekannt |
| `daysLate` | {n} d | {n} j | {n} d | {n} T |
| `hoursLate` | {n} h | {n} h | {n} h | {n} h |
| `dueInDays` | in {n} d | dans {n} j | en {n} d | in {n} T |
| `dueInHours` | in {n} h | dans {n} h | en {n} h | in {n} h |
| `dueToday` | today | aujourd'hui | hoy | heute |
| `dueNow` | now | maintenant | ahora | jetzt |
| `noExpiryDate` | no expiry date | pas de date d'expiration | sin fecha de caducidad | kein Ablaufdatum |
| `readingUnknown` | Reading unknown | Relevé inconnu | Lectura desconocida | Stand unbekannt |
| `noTaskSelected` | No task selected. | Aucune tâche sélectionnée. | Ninguna tarea seleccionada. | Keine Aufgabe ausgewählt. |
| `noteOverdue` | Overdue: days (or hours) past the task's due date. | Retard : jours (ou heures) écoulés depuis l'échéance de la tâche. | Retraso: días (u horas) transcurridos desde el vencimiento de la tarea. | Überfällig: Tage (oder Stunden) seit der Fälligkeit der Aufgabe. |
| `noteHours` | Hour-meter: reading at the task's last intervention. | Compteur : relevé à la dernière intervention de la tâche. | Horómetro: lectura en la última intervención de la tarea. | Zählerstand: Stand bei der letzten Arbeit an der Aufgabe. |
| `noteTotalHours` | Total hours: at the task's last intervention, across every hour-meter. | Heures totales : à la dernière intervention de la tâche, tous compteurs confondus. | Horas totales: en la última intervención de la tarea, sumando todos los horómetros. | Gesamtstunden: bei der letzten Arbeit an der Aufgabe, über alle Stundenzähler. |
| `noteUnknown` | Date unknown: no intervention logged for the task. | Date inconnue : aucune intervention enregistrée pour la tâche. | Fecha desconocida: ninguna intervención registrada para la tarea. | Datum unbekannt: keine Arbeit für die Aufgabe erfasst. |
| `noteReading` | Reading unknown: the hour-meter has no reading yet. | Relevé inconnu : le compteur n'a pas encore de relevé. | Lectura desconocida: el horómetro aún no tiene lectura. | Stand unbekannt: der Zähler hat noch keinen Stand. |
| `noteLocation` | Location: where the last intervention was done. | Lieu : endroit de la dernière intervention. | Lugar: donde se hizo la última intervención. | Ort: wo die letzte Arbeit ausgeführt wurde. |

In the fr column, the space before `:` is U+00A0.

### Remembered per browser

- **Key:** `openmaintenance:report:<equipmentId>`. Value: JSON `{ "v": 1, "lang", "title", "subtitle", "order", "selected", "days", "comments" }`.
  - `title` is `null` while the default is used, so renaming the equipment updates the report.
  - `order` holds the ids of every task. `selected` holds the selected ids. `days` holds the ticked `YYYY-MM-DD` days.
- **When written:** on every change. Read once, in `useState`'s initializer, through the lib (the React skill's "Lists" section, "State kept per browser").
- **Reconciled on read** against the loaded data:
  - Ids of tasks that no longer exist are dropped.
  - Tasks missing from `order` are appended at the end, in `byUrgency` order, unselected.
  - Days with no intervention any more are dropped.
  - A value that is not valid JSON, has another `v`, or has the wrong shape is ignored, and the defaults apply.
- **Storage errors:** every `localStorage` access is in a `try`/`catch`. The page works without storage, for example in a private window.
- **Reset** removes the key and returns every control to its default.

### Print layout

All in `frontend/src/style.css`, in one `@media print` block:

- `@page { margin: 10mm; }`. Do **not** force `size`: the user's printer may use A4 or Letter.
- **Print only the document:** hide the navigation (`.navbar-desktop`, `.navbar-mobile`, and `.spacebar-mobile`, the space switcher's bar), the toolbar and `.report-controls`. Remove the shell's padding (`main.app-content`, and the space left for the tab bar), and the sheet's border, shadow and width limit.
- **Colours:** force the light colours whatever the theme. The stylesheet's dark tokens sit on `:root, [data-theme="dark"]`, so override the tokens for `:root`, `[data-theme="dark"]` and `[data-theme="light"]` alike, with `color-scheme: light`. Text is black on white. Emphasis is bold, italics and borders, never a background colour.
- **Fonts:** the app's own font (Inter, shipped with the app, the system font as fallback); the report adds none. No printed text under 10 px.
- **Table:**
  - `thead { display: table-header-group }`, so the header repeats on each page.
  - `tr { break-inside: avoid }`, so a row never splits.
  - Compact padding, so that **20 tasks, with their heading and the note, fit on one A4 or Letter page**.
- **Page break:** when the history prints, the Work to do section starts on a new page (`break-before: page`). Without the history, it follows the header on the same page.
- **Narrow screens:** every screen-only rule of the report is inside `@media screen`, so it never applies to paper; the stacked layout is the default and the side-by-side one a `@media screen and (min-width: 1024px)` override.

### Narrow screens

The page works at 375 px:

- The controls stack.
- The page body never scrolls sideways.
- The preview keeps its printed width and scrolls sideways inside its own container (`overflow-x: auto`).
- The drag handle and the move buttons are at least 32 px.
- The shortcut and sort buttons are at least 32 px tall, like the handle and the move buttons. The rule lives on `.button.report-shortcut`, with the report's own rules.

### Total hours (#118)

Every hour value of the document goes through one lib function, e.g. `reportHours(intervention, equipment)`. On an equipment with no [hour-meter replacement](../data-model.md#hour-meter-replacement) it returns the reading as stored, and the document is unchanged. Once the equipment has one, the reader needs one continuous scale, so:

- every hour value (the Last interventions' Hours, the Work to do column) is the API's [total hours](../data-model.md#total-hours), `hours_total`; the day's highest is the highest total;
- the meta line reads `Hour-meter 1,491 h · total 2,925 h` (`hourMeterTotal`);
- the Work to do column header is `colTotalHours` (*"Total hours"*) instead of `colHours`, and its note is `noteTotalHours` instead of `noteHours`;
- the meta block gets one line per replacement, oldest first: `Hour-meter replaced on May 27, 2014 (1,434 h → 0 h)` (`meterReplaced`).

The four strings are in the [table above](#language-and-formats). The report never computes a total itself.

### Out of scope

- New equipment fields (serial number, boat name): the Title and Subtitle fields cover them.
- Server-side PDF, email, sharing.
- Choosing columns. Task descriptions and comments in the Work to do table.
- Photos and documents: neither the photos of a task (#26) nor those of an intervention are printed.
- Several equipments in one report.
- Translating the rest of the app.
- Changes to the Markdown Export (#221). The Export dialog gets its own Incomplete shortcut and wording in [tasks.md](./tasks.md#export-tasks), as part of #103.

## Related

- #221: the Markdown Export. Reuse `selectionFor` and `shortcutDisabled`, and leave the Export dialog as it is.
- #118: total hours across an hour-meter replacement; it plugs into `reportHours`.
- #103: incomplete tasks, which this page words as unknown values. See [data-model.md](../data-model.md#incomplete).
- #72: calendar dates in the API. The report reads dates through `lib/rows.ts` like every page, so it is unaffected.
- `doc/localisation.md`: the app-wide localisation, not built yet (#385).


