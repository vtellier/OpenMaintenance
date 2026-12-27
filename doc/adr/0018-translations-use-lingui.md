# 18. Translations use Lingui, with a language and a region

Date: 2026-12-27 · Spec: #385

## Context

The app is to be read in French and Spanish as well as English (#385). That is about 1,000 texts, many of them with a count, a date or a name inside. The project keeps its runtime dependencies few ([ADR 0005](./0005-react-web-ui.md)).

The first plan had five separate settings: language, date format, time format, first day of the week and number format. Dates have since been written with the month in letters, which no reader can misread, and the browser draws the date fields and decides their first day of the week.

## Decision

- **Translations use Lingui** (MIT): two runtime packages, `@lingui/core` and `@lingui/react`, and its build tools.
- **English is written in the code** and is the source of each message. French and Spanish are PO files. Messages use ICU MessageFormat.
- **Catalogs are compiled at build time.** A missing translation fails CI.
- **Formats come from the browser's `Intl`**, with its CLDR data. No date or number library.
- **Two settings: language and region**, each Automatic by default. They replace the five.
- **The server sends codes, not translations.** A refusal carries a stable `code` and its values; the app words it.

The rules are in [localisation.md](../localisation.md).

## Consequences

- The build gains a step that rewrites messages, and contributors extract messages after changing a text.
- Changing an English text drops its translations, which have to be written again.
- The API gains codes that must stay stable. The English `error` stays, for other clients and the MCP server.
- `Intl` does not know every pair of language and region: French with the United States silently gives France's formats. The app formats numbers and times with the region's own locale in that case.
- The license texts of the packages in the bundle ship with the app.

## Alternatives considered

- **Our own module**, as the report's strings. Rejected: the project would write and maintain a message format, plural rules and checks, and translators would get no standard file.
- **FormatJS (`react-intl`).** The same message format, with JSON files. Rejected: a larger package for the same result.
- **Translating on the server.** Rejected: the texts are made in the frontend, and the server would need each reader's language on every request.
- **Five separate settings.** Rejected: numeric dates would come back, and a page cannot set the first day of the week of the browser's date field.
- **Formats that follow the language alone.** Rejected: someone who reads English in France would get American formats.
