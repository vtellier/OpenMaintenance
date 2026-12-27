# Localisation

> **Status: partially built** — Lingui foundation, navigation/titles and bundle licenses shipped in #387. The remainder (#385) is planned, not built. Only the [report's language](#the-report) existed before. Today the app speaks English by default; with a saved choice it speaks French or Spanish. Dates still read "24 Apr" ([gui/design.md](./gui/design.md#dates-and-numbers)), and numbers follow the browser.

How OpenMaintenance adapts its words and its formats to the reader. The choice of the library and its reasons are in [ADR 0018](./adr/0018-translations-use-lingui.md).

### What shipped in #387

| Feature | Status | Notes |
|---|---|---|
| **Lingui 6 foundation** | ✅ Built | Vite native macro transform, English source, PO catalogs for fr/es |
| **Locale module** | ✅ Built | Detection rules written and tested; saved browser choice; detection **not switched on** for account settings |
| **Catalog freshness** | ✅ Built | CI fails when catalogs are out of sync with code |
| **Navigation** | ✅ Built | All navigation labels show in chosen language |
| **Page titles** | ✅ Built | Browser document titles and visible h1 headings translated |
| **`<html lang>`** | ✅ Built | Language in use set from first paint |
| **Live language change** | ✅ Built | Changing language works without page reload |
| **Playwright locale** | ✅ Built | Fixed to English, independent of machine locale |
| **Bundle licenses** | ✅ Built | Frontend bundle license texts generated and linked from About |
| **Detection order** | ✅ Built & tested | Unit tests cover: browser saved choice, `fr-CA`, German then French, unknown language |

### What remains planned (#385)

The following parts of the spec are **not yet built**:
- Account-based language and region settings
- Region-based date/number formatting
- Server refusal codes and translated messages
- Full translation of all screens, modals, messages
- Settings UI for language and region
- Detection switched on (account settings override browser)

## Two settings

| Setting | What it decides | Values |
|---|---|---|
| **Language** | The words | Automatic, English, Français, Español |
| **Region** | How dates, times and numbers are written | Automatic, or a country or region |

They are independent: English with France reads "24 Apr" and "1 500 h". English is the source language, and the fallback for anything missing.

They are in [Settings](./gui/settings.md#language-and-region), and a change applies at once, without a reload.

### Which language is used

The first of these that gives one:

1. the account's choice, when signed in;
2. the choice saved in the browser;
3. the first language of the browser's list (`navigator.languages`, in its order) that the app speaks, compared by its primary subtag: `fr-CA` gives French, and German then French gives French;
4. English.

### Which region is used

The first of these that gives one:

1. the account's choice, when signed in;
2. the choice saved in the browser;
3. the region of the first tag of the browser's list that has one: `fr-CA` gives Canada;
4. the usual region of the language in use: United States for English, France for French, Spain for Spanish.

The language and the region together make the locale given to `Intl`, a BCP 47 tag such as `en-FR`.

## Where the choice is kept

- **In the browser**, in `localStorage`: `openmaintenance:locale:language` and `openmaintenance:locale:region`. A key is absent while its setting is Automatic.
- **In the account** of a signed-in person, so it follows them from one device to another ([accounts.md](./accounts.md#language-and-region)).

How the two work together:

- **The account wins.** Its choice is copied to the browser when the session is read. The first paint uses the browser's copy; if the account differs, the page switches once.
- **An account with no choice** follows the browser. What the app detects is never saved: only a choice made in Settings is.
- **Automatic** clears the setting in both places.
- **After signing out**, the browser keeps its copy, so the sign-in page stays in the same language.
- **When the account cannot be reached**, the choice is kept in the browser and Settings says so.

## Formats

Everything goes through the browser's `Intl`, with the locale above.

| What | Rule | en-US | en-GB | fr-FR | es-ES |
|---|---|---|---|---|---|
| Date | Day and month, the month always in letters; the year as in [gui/design.md](./gui/design.md#dates-and-numbers) | Apr 24 | 24 Apr | 24 avr. | 24 abr |
| Number | The region's separators | 12,500 | 12,500 | 12 500 | 12.500 |
| Hours | The number, a no-break space, "h" | 12,500 h | 12,500 h | 12 500 h | 12.500 h |

- **Ages and time left** ("12 days ago") are messages with a plural, and keep the limits of gui/design.md: days up to 60, then months.
- **Names are sorted** by the rules of the language in use.
- **A calendar date** is never moved by a timezone ([data-model.md](./data-model.md#calendar-dates-and-timestamps)).
- **When `Intl` does not know the pair**, such as French with the United States, it silently uses the language's usual region. Numbers and times then use the region's own main locale (`en-US`), and dates keep the language's words and order.
- **The browser's date and number fields** are drawn by the browser, in its own language. The app cannot change them.

## Words

- **Everything the app says is translated**: screens, page titles, messages, confirmations, the [tour](./gui/dashboard.md#tour), the labels read by screen readers, and the emoji picker with its search.
- **A sentence is one message**, with its values inside and its plural forms. It is never joined from pieces.
- **Tone**: "vous" in French, "tú" in Spanish. Spanish is neutral, based on Spain's usage.
- **Terms** follow a glossary in the three languages, made from [CONTEXT.md](../CONTEXT.md) and the [words on screen](./gui/design.md#words-on-screen). It is written before the translations, and lives here.
- **`<html lang>`** holds the language in use from the first paint.
- **Browser document titles** are translated for every page, with user-created names (equipment, task, intervention labels) passed as values inside the message. The app name "OpenMaintenance" remains unchanged in all languages.
- **Visible page titles and headings** are translated for every page. Static headings use the `<Trans>` macro. Dynamic headings with user-created names use ICU MessageFormat with the name passed as a value, translating the surrounding words but never the name itself.

### What the server refuses

A refusal that a person can see carries a stable `code`, and `params` when its sentence holds values. The app words it in the reader's language, with their formats. `error` stays, in English: for other clients, for the MCP server, and for a code the app does not know.

### What is not translated

- What people type: names, notes, comments.
- Server logs, [server commands](./accounts.md#server-commands), `config.yaml`, and the [MCP server](./mcp.md).
- The documentation.

## The report

The [equipment report](./gui/report.md) has its own language, chosen on its page, because the professional who reads it may read another one than the user: English, French, Spanish or German. It exists today and starts in the browser's language; with #385 it starts in the app's. Its dates and numbers follow the report's language, never the region.

The [Markdown export](./gui/tasks.md) is in the app's language, with its dates as `YYYY-MM-DD`.

## Translation files

- English is written in the code. French and Spanish are PO files, which translation tools open. Messages use ICU MessageFormat.
- French and Spanish have three plural forms: one, many (millions) and other.
- CI fails when a translation is missing, or when the files are not up to date with the code.
- Adding a language takes a new file and an entry in the list of languages.
