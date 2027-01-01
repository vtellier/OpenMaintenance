# Localisation

> **Status: partially built** — Lingui foundation, navigation/titles and bundle licenses shipped in #387. Account locale storage, the API route and account/browser precedence shipped in #390. The formats of dates and numbers shipped in #389. The codes of what the server refuses, worded by the app, shipped in #391. Home and its flows, equipment and groups, photos, documents and the icon picker became translatable in #393. The texts of the task page and form, log work, history, past work, search, the report's controls and the Markdown export became translatable in #394. Sign-in, the account screens, Settings, spaces and AI agents became translatable in #392. Only the [report's language](#the-report) existed before. Since #397 a first visit follows the browser's languages, on every page; a saved choice wins over them ([gui/design.md](./gui/design.md#dates-and-numbers)). Settings has the [Language and Region](./gui/settings.md#language-and-region) pickers since #397. French is complete since #395 and Spanish since #396.

How OpenMaintenance adapts its words and its formats to the reader. The choice of the library and its reasons are in [ADR 0018](./adr/0018-translations-use-lingui.md).

### What shipped in #387

| Feature | Status | Notes |
|---|---|---|
| **Lingui 6 foundation** | ✅ Built | Vite native macro transform, English source, PO catalogs for fr/es |
| **Locale module** | ✅ Built | Detection rules written and tested; saved browser choice |
| **Catalog freshness** | ✅ Built | CI fails when catalogs are out of sync with code |
| **Navigation** | ✅ Built | All navigation labels show in chosen language |
| **Page titles** | ✅ Built | Browser document titles and visible h1 headings translated |
| **`<html lang>`** | ✅ Built | Language in use set from first paint |
| **Live language change** | ✅ Built | Changing language works without page reload |
| **Playwright locale** | ✅ Built | Fixed to English, independent of machine locale |
| **Bundle licenses** | ✅ Built | Frontend bundle license texts generated and linked from About |
| **Detection order** | ✅ Built & tested | Unit tests cover: browser saved choice, `fr-CA`, German then French, unknown language |

### What shipped in #390

| Feature | Status | Notes |
|---|---|---|
| **Account locale storage** | ✅ Built | Schema version 22 adds nullable `language` and `region` columns to `accounts`; existing accounts start with both NULL (Automatic) |
| **Session response** | ✅ Built | `GET /api/session` carries `language` and `region` in `account`, null when not chosen |
| **Account locale route** | ✅ Built | `PUT /api/account/locale` sets or clears the signed-in account's language and/or region with validation |
| **Account/browser precedence** | ✅ Built | Account choice wins, copied to browser on session read; at most one page switch; account with no choice follows browser; detection never saved |
| **Sign-out persistence** | ✅ Built | Browser keeps its copy after sign-out; sign-in page stays in the same language |
| **Access control** | ✅ Built | Route requires session cookie, not access token; access tokens cannot reach it; on open instance answers 401; account isolation enforced |

### What shipped in #389

| Feature | Status | Notes |
|---|---|---|
| **Dates** | ✅ Built | The locale's order with the month in letters, the year rule, Home's header and the timeline's months; calendar dates are read at UTC |
| **Numbers, sizes, hours** | ✅ Built | The region's separators, a no-break space before the unit |
| **Pair `Intl` does not know** | ✅ Built | Numbers and times take the region's main locale, dates the language's usual region |
| **Ages, time left, due texts** | ✅ Built | Whole messages with plural forms, French and Spanish "many" included |
| **Sorting** | ✅ Built | Names sort by the language in use |
| **Report and Markdown export** | ✅ Built | The report keeps its own formats, the export keeps `YYYY-MM-DD` |
| **Regions** | ✅ Built | Every ISO 3166-1 alpha-2 region is applied |

### What shipped in #391

| Feature | Status | Notes |
|---|---|---|
| **Refusal codes** | ✅ Built | Every refusal a person can see carries a `code`, with `params` when its sentence holds values |
| **Refusal words** | ✅ Built | The app words every code of the contract in the three languages, with values in the reader's formats; an unknown code shows `error` |

### What shipped in #394

| Feature | Status | Notes |
|---|---|---|
| **Task page and task form** | ✅ Built | Their texts are whole messages with values and plural forms, the set-aside and give-dates texts being covered by #393; fr/es fall back to English until translated |
| **Log work, history and past work** | ✅ Built | Their texts, photo texts of these screens included, are whole messages with values and plural forms; the shared photo, document and dialog parts being covered by #393; fr/es fall back to English until translated |
| **Search, report controls and Markdown export** | ✅ Built | The screens' texts and the export's headings are whole messages; the report document keeps its four languages and the export its `YYYY-MM-DD` dates; fr/es fall back to English until translated |

### What shipped in #393

| Feature | Status | Notes |
|---|---|---|
| **Home and its flows** | ✅ Built | Every text is a whole message, tile counts in the region's format |
| **Equipment and groups** | ✅ Built | Screens, dialogs, messages and page titles; the export dialog of the equipment page is covered by #394 |
| **Photos and documents** | ✅ Built | Grids, viewer, dialogs and messages |
| **Icon picker** | ✅ Built | The emoji data and the picker's labels follow the language |

### What shipped in #392

| Feature | Status | Notes |
|---|---|---|
| **Sign-in** | ✅ Built | Sign-in and its code step, set-password, invite and change password |
| **Second factor** | ✅ Built | Its screens and messages, recovery codes included |
| **Settings** | ✅ Built | Settings with its instance section |
| **Spaces** | ✅ Built | The space page, members, invites and the delete page |
| **AI agents** | ✅ Built | The access tokens and the steps to connect an agent |

### What shipped in #395

| Feature | Status | Notes |
|---|---|---|
| **French** | ✅ Built | Every message has its French wording, with no-break spaces before `: ; ? ! %` and inside « » |
| **CI** | ✅ Built | Fails when a French message is missing or a plural lacks a French category |
| **Phone layout** | ✅ Built | A browser test checks that nothing is cut off or overflows in French on the main screens, at 360 and 412 px |

### What shipped in #396

| Feature | Status | Notes |
|---|---|---|
| **Spanish** | ✅ Built | Every message has its Spanish wording |
| **CI** | ✅ Built | Fails when a Spanish message is missing or a plural lacks a Spanish category |
| **Phone layout** | ✅ Built | The phone test of #395 runs in Spanish too |

### What shipped in #397

| Feature | Status | Notes |
|---|---|---|
| **First visit** | ✅ Built | With no choice, language and region come from the browser's languages, sign-in, code, invite and set-password pages included |
| **Unchosen settings** | ✅ Built | Applying an account's choice saves only what the account chose |
| **Language in Settings** | ✅ Built | Automatic, English, Français, Español; applies without a reload, kept in the browser and the account |
| **Region in Settings** | ✅ Built | Automatic, then every region of the account API's table, with an example of a date and a number; applies without a reload, kept in the browser and the account |

### What remains planned (#385)

The marks of this page and of [Settings](./gui/settings.md#language-and-region) are still to be removed (#397).

## Two settings

| Setting | What it decides | Values |
|---|---|---|
| **Language** | The words | Automatic, English, Français, Español |
| **Region** | How dates, times and numbers are written | Automatic, or a country or region |

They are independent: English with France reads "24 Apr" and "1 500 h". English is the source language, and the fallback for anything missing.

They are in [Settings](./gui/settings.md#language-and-region), and a change applies at once, without a reload.

### Supported languages and known regions

`PUT /api/account/locale` validates both fields atomically:

- **Language**: must be one of `"en"`, `"fr"`, `"es"` (BCP 47 primary subtags), or null to clear. An unsupported language refuses the entire request with `400` and `code: "unsupported_language"`.
- **Region**: must be a valid ISO 3166-1 alpha-2 country code from the complete table, or null to clear. An unknown region refuses the entire request with `400` and `code: "unknown_region"`. The complete list of accepted codes is the public-domain ISO 3166-1 alpha-2 table from `/usr/share/zoneinfo/iso3166.tab`. When neither language nor region is set, both are null and the app follows the browser.

Both fields are independent: setting a language with no region, or a region with no language, is accepted. The locale given to `Intl` combines them as a BCP 47 tag (e.g. `en-FR`).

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

A region is an ISO 3166-1 alpha-2 code of the table the [account API](./accounts.md#language-and-region) accepts. A code outside it, from the browser or from storage, is not applied.

The language and the region together make the locale given to `Intl`, a BCP 47 tag such as `en-FR`.

## Where the choice is kept

- **In the browser**, in `localStorage`: `openmaintenance:locale:language` and `openmaintenance:locale:region`. A key is absent while its setting is Automatic.
- **In the account** of a signed-in person, stored as nullable `language` and `region` columns (schema version 22), so it follows them from one device to another ([accounts.md](./accounts.md#language-and-region)).

How the two work together:

- **The account wins.** Its choice is copied to the browser when the session is read. The first paint uses the browser's copy; if the account differs, the page switches once.
- **An account with no choice** (both NULL) follows the browser. What the app detects is never saved: only a choice made explicitly is stored.
- **Automatic** clears the setting in both places (stored as NULL in the account, absent key in the browser).
- **After signing out**, the browser keeps its copy, so the sign-in page stays in the same language.
- **When the account cannot be reached**, the choice is kept in the browser and Settings says so.

The signed-in account manages its choice through `PUT /api/account/locale` ([accounts.md](./accounts.md#language-and-region)).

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
- **When `Intl` does not know the pair**, such as French with the United States, it silently uses the language's usual region. Numbers and times then use the region's own main locale, that of its main language in CLDR (`en-US`, `en-CA` for Canada), in Latin digits, and dates keep the language's words and order. A browser that has no data for that main locale, as Chromium for Iceland's, writes numbers as the language's usual region does, never as the machine does.
- **The browser's date and number fields** are drawn by the browser, in its own language. The app cannot change them.

## Words

- **Everything the app says is translated**: screens, page titles, messages, confirmations, the [tour](./gui/dashboard.md#tour), the labels read by screen readers, and the emoji picker with its search.
- **A sentence is one message**, with its values inside and its plural forms. It is never joined from pieces.
- **Tone**: "vous" in French, "tú" in Spanish. Spanish is neutral, based on Spain's usage.
- **Terms** follow a glossary in the three languages, made from [CONTEXT.md](../CONTEXT.md) and the [words on screen](./gui/design.md#words-on-screen). It is written before the translations, and lives here.
- **`<html lang>`** holds the language in use from the first paint.
- **Browser document titles** are translated for every page, with user-created names (equipment, task, intervention labels) passed as values inside the message. The app name "OpenMaintenance" remains unchanged in all languages.
- **Visible page titles and headings** are translated for every page. Static headings use the `<Trans>` macro. Dynamic headings with user-created names use ICU MessageFormat with the name passed as a value, translating the surrounding words but never the name itself.

### Glossary
The glossary records every term the app shows, in English, and maps each one to the existing French and Spanish words of the [equipment report](./gui/report.md#language-and-formats), or states why they differ.
Sources: [CONTEXT.md](../CONTEXT.md), [gui/design.md#words-on-screen](./gui/design.md#words-on-screen), [gui/dashboard.md#timing-text](./gui/dashboard.md#timing-text), and [data-model.md#derived-due-status](./data-model.md#derived-due-status).

| English term | Source | On screen as | French (report) | Spanish (report) | Notes |
|---|---|---|---|---|---|
| **Equipment** | CONTEXT.md | Equipment | — | — | Domain term. Report uses the same. |
| **Decommissioned equipment** | CONTEXT.md | Out of service | — | — | Domain: decommissioned; on screen: "Out of service". |
| **Group** | CONTEXT.md | — | — | — | Domain term for equipment grouping. Not in report. |
| **Maintenance program** | CONTEXT.md | Maintenance program | — | — | Domain: the tasks of an equipment. On screen replaces "tasks". |
| **Task** | CONTEXT.md | Task | Tâche | Tarea | report: `colTask` |
| **Interval task** | CONTEXT.md | Task | — | — | Domain distinction. Not in report. |
| **Expiry task** | CONTEXT.md | Task | — | — | Domain distinction. Not in report. |
| **Expiry date** | CONTEXT.md | — | — | — | Domain. Report: no direct mapping; see `noExpiryDate`. |
| **Current expiry date** | CONTEXT.md | — | — | — | Domain. Not in report. |
| **Intervention** | CONTEXT.md | Job, "Done on…", "Done before", History | — | — | Domain: intervention; on screen: Job for one, History for all. |
| **Job** | CONTEXT.md | Job | — | — | On screen word for intervention. Report uses Travaux/Intervenciones contextually, not as a heading. |
| **Hour-meter replacement** | CONTEXT.md | — | — | — | Domain. Not in report. |
| **Counter period** | CONTEXT.md | — | — | — | Domain. Not in report. |
| **Total hours** | CONTEXT.md | — | Heures totales | Horas totales | report: `colTotalHours`, `noteTotalHours` |
| **Reading** | CONTEXT.md | — | relevé | lectura | report: appears in `noteReading` etc. |
| **Reading in doubt** | CONTEXT.md | — | — | — | Domain. Not in report. |
| **Report** | CONTEXT.md | Report | — | — | Domain. The document itself. |
| **Due status** | CONTEXT.md | — | — | — | Domain: overdue, incomplete, due soon, OK. |
| **Incomplete** | CONTEXT.md | May be overdue | — | — | Domain status. On screen: "May be overdue". Report: implicit via `dateUnknown`, `readingUnknown`. |
| **Set aside** | CONTEXT.md | Set aside, Can't do yet | — | — | Domain: set aside; on screen action and mark. Section: "Can't do yet". Not in report strings. |
| **Date baseline** | CONTEXT.md | — | — | — | Domain. Not in report. |
| **Hours baseline** | CONTEXT.md | — | — | — | Domain. Not in report. |
| **Calendar date** | CONTEXT.md | — | — | — | Domain. Not in report. |
| **Attachment** | CONTEXT.md | — | — | — | Domain. Not in report. |
| **Main photo** | CONTEXT.md | — | — | — | Domain. Not in report. |
| **Instance** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Open instance** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Account** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Admin** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Set-password link** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Second factor** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Recovery code** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Pending session** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Access token** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Agent** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Invite** | CONTEXT.md | — | — | — | Access. Not in report. |
| **Space** | CONTEXT.md | — | — | — | Spaces. Not in report. |
| **Member** | CONTEXT.md | — | — | — | Spaces. Not in report. |
| **Owner** | CONTEXT.md | — | — | — | Spaces. Not in report. |
| **Current space** | CONTEXT.md | — | — | — | Spaces. Not in report. |
| **Dashboard** | design.md | Home | — | — | On screen: Home. Not in report. |
| **the tasks of an equipment** | design.md | Maintenance program | — | — | On screen wording. |
| **a task's description** | design.md | What to do | — | — | On screen wording. |
| **an equipment's description** | design.md | Notes | — | — | On screen wording. |
| **to log an intervention** | design.md | Log work | — | — | On screen wording. |
| **exceptional intervention** | design.md | One-off repair | — | — | On screen wording. |
| **`location`** | design.md | Place | — | — | On screen wording. |
| **`comments`** | design.md | Comment | — | — | On screen wording. |
| **`commissioned_at`** | design.md | In service since | — | — | On screen wording. |
| **`decommissioned_at`** | design.md | Out of service since | — | — | On screen wording. |
| **`decommissioned`** | design.md | Out of service | — | — | On screen wording. |
| **Due status: Overdue** | data-model.md | Overdue, "{n} days late", "{n} h over" | Retard, {n} j, {n} h | Retraso, {n} d, {n} h | report: `colOverdue`, `daysLate`, `hoursLate` |
| **Due status: Incomplete** | data-model.md | May be overdue | — | — | On screen. Report: uses `dateUnknown`, `readingUnknown`, `noExpiryDate`. |
| **Due status: Due soon** | data-model.md | — | — | — | Domain. Not directly in report; report shows timing. |
| **Due status: OK** | data-model.md | — | — | — | Domain. Not in report. |
| **due_in_days = 0** | dashboard.md | Due today | aujourd'hui | hoy | report: `dueToday` |
| **due_in_hours rounds to 0** | dashboard.md | Due now | maintenant | ahora | report: `dueNow` |
| **due_in_days < 0** | dashboard.md | "{n} days late" | {n} j | {n} d | report: `daysLate` |
| **due_in_hours < 0** | dashboard.md | "{n} h over" | {n} h | {n} h | report: `hoursLate` |
| **due_in_days > 0** | dashboard.md | "in {n} d" | dans {n} j | en {n} d | report: `dueInDays` |
| **due_in_hours > 0** | dashboard.md | "in {n} h" | dans {n} h | en {n} h | report: `dueInHours` |
| **Set aside** | data-model.md | Set aside | — | — | Domain action/state. Not in report strings. |
| **Can't do yet** | dashboard.md | Can't do yet | — | — | Section title. Not in report strings. |
| **Do next** | dashboard.md | Do next | — | — | Section title. Not in report strings. |
| **Expired {n} days ago** | dashboard.md | Expired {n} days ago | — | — | On task page for expiry tasks. Source: [timing text](./gui/dashboard.md#timing-text). |
| **Expires today** | dashboard.md | Expires today | — | — | On task page for expiry tasks. Source: [timing text](./gui/dashboard.md#timing-text). |
| **Expires {date}** | dashboard.md | Expires {date} | — | — | On task page for expiry tasks. Source: [timing text](./gui/dashboard.md#timing-text). |
| **No date yet** | dashboard.md | No date yet | — | — | On task page: "No date yet: log it once with the hour meter's reading." Source: [timing text](./gui/dashboard.md#timing-text). |
| **It may be overdue: the app doesn't know when it was last done** | dashboard.md | It may be overdue: the app doesn't know when it was last done | — | — | When task lacks date_baseline. Source: [What a task lacks](./gui/dashboard.md#what-a-task-lacks). |
| **It may have expired: the app doesn't know its expiry date** | dashboard.md | It may have expired: the app doesn't know its expiry date | — | — | When task lacks expiry_date. Source: [What a task lacks](./gui/dashboard.md#what-a-task-lacks). |
| **It may be overdue: the app doesn't know the hour meter's reading** | dashboard.md | It may be overdue: the app doesn't know the hour meter's reading | — | — | When task lacks hours_reading. Source: [What a task lacks](./gui/dashboard.md#what-a-task-lacks). |

**Words to avoid (from CONTEXT.md):**
- Task: avoid Job (in domain); on screen, Job = Intervention. In report, Task = Tâche/Tarea.
- Overdue: avoid for Incomplete. On screen, Incomplete reads "May be overdue".
- Set aside: avoid Snoozed, postponed, waiting, blocked, on hold.

#### French glossary
Each English term from the inventory above has exactly one French term for the app. Words to avoid are listed where confusion is possible. Report wording is preserved; differences are noted.

**Tone**: French uses "vous" (formal second person) throughout.

| English term | French term | Words to avoid | Report difference |
|---|---|---|---|
| **Equipment** | Équipement | Matériel, appareil | — |
| **Decommissioned equipment** | Équipement hors service | Équipement retiré, archivé | — |
| **Group** | Groupe | Catégorie, dossier, système, étiquette | — |
| **Maintenance program** | Programme de maintenance | Plan de service, planning, liste de contrôle | — |
| **Task** | Tâche | Travail, job | report: Tâche |
| **Interval task** | Tâche périodique | Tâche récurrente | Not in report |
| **Expiry task** | Tâche à échéance | Tâche de péremption, pièce | Not in report |
| **Expiry date** | Date d'expiration | Date de péremption, date limite | Not in report; report uses pas de date d'expiration |
| **Current expiry date** | Date d'expiration actuelle | — | Not in report |
| **Intervention** | Intervention | Travail, job | report: Travaux (contextual) |
| **Job** | Intervention | Tâche, travail | on screen = Intervention; report uses Travaux |
| **Hour-meter replacement** | Remplacement du compteur | Réinitialisation du compteur, échange | Not in report |
| **Counter period** | Période du compteur | Ère du compteur, segment | Not in report |
| **Total hours** | Heures totales | Heures réelles, heures moteur | report: Heures totales |
| **Reading** | Relevé | Lecture | report: relevé |
| **Reading in doubt** | Relevé incertain | — | Not in report |
| **Report** | Rapport | Export, bon de travail | — |
| **Due status** | État d'échéance | — | Not in report |
| **Incomplete** | Incomplet | En retard, inconnu, invalide | on screen: Peut être en retard; report uses Date inconnue etc. |
| **Set aside** | Mis de côté | Reporté, en attente, bloqué, en pause | Not in report |
| **Date baseline** | Date de référence | Date de départ, ancrage | Not in report |
| **Hours baseline** | Heures de référence | — | Not in report |
| **Calendar date** | Date civile | Horodatage, date-heure | Not in report |
| **Attachment** | Pièce jointe | Fichier, téléchargement | Not in report |
| **Main photo** | Photo principale | Photo de couverture, avatar | Not in report |
| **Instance** | Instance | Serveur, site, déploiement | Not in report |
| **Open instance** | Instance ouverte | Mode invité, anonyme | Not in report |
| **Account** | Compte | Utilisateur, profil, connexion | Not in report |
| **Admin** | Administrateur | Superutilisateur, racine, propriétaire | Not in report |
| **Set-password link** | Lien de définition du mot de passe | Lien de réinitialisation, lien d'activation | Not in report |
| **Second factor** | Deuxième facteur | 2FA, MFA, OTP, code à usage unique | Not in report |
| **Recovery code** | Code de récupération | Code de secours, code de sauvegarde | Not in report |
| **Pending session** | Session en attente | Session partielle, demi-session | Not in report |
| **Access token** | Jeton d'accès | Clé API, mot de passe API | Not in report |
| **Agent** | Agent | Robot, assistant | Not in report |
| **Invite** | Invitation | Code d'invitation, lien d'inscription | Not in report |
| **Space** | Espace | Espace de travail, foyer, équipe, organisation | Not in report |
| **Member** | Membre | Utilisateur, collaborateur, participant | Not in report |
| **Owner** | Propriétaire | Administrateur, créateur | Not in report |
| **Current space** | Espace courant | Espace actif, espace sélectionné | Not in report |
| **Dashboard** | Accueil | Tableau de bord | on screen: Accueil |
| **the tasks of an equipment** | Programme de maintenance | les tâches | on screen: Programme de maintenance |
| **a task's description** | Que faire | la description de la tâche | on screen: Que faire |
| **an equipment's description** | Notes | la description de l'équipement | on screen: Notes |
| **to log an intervention** | Enregistrer un travail | enregistrer une intervention, faire un travail, compléter | on screen: Enregistrer un travail |
| **exceptional intervention** | Réparation ponctuelle | intervention exceptionnelle | on screen: Réparation ponctuelle |
| **`location`** | Lieu | Emplacement | on screen: Lieu |
| **`comments`** | Commentaire | Commentaires | on screen: Commentaire |
| **`commissioned_at`** | En service depuis | Mis en service le, Date de mise en service | on screen: En service depuis |
| **`decommissioned_at`** | Hors service depuis | Hors service le, Date de mise hors service | on screen: Hors service depuis |
| **`decommissioned`** | Hors service | Retiré, archivé | on screen: Hors service |
| **Due status: Overdue** | En retard | — | report: Retard |
| **Due status: Incomplete** | Incomplet | En retard | on screen: Peut être en retard |
| **Due status: Due soon** | Bientôt dû | — | Not in report |
| **Due status: OK** | OK | À jour | Not in report |
| **due_in_days = 0** | À faire aujourd'hui | aujourd'hui | report: aujourd'hui |
| **due_in_hours rounds to 0** | À faire maintenant | maintenant | report: maintenant |
| **due_in_days < 0** | {n} jours en retard | {n} j | report: {n} j |
| **due_in_hours < 0** | {n} h en retard | {n} h | report: {n} h |
| **due_in_days > 0** | dans {n} jours | dans {n} j | report: dans {n} j |
| **due_in_hours > 0** | dans {n} heures | dans {n} h | report: dans {n} h |
| **Set aside** | Mis de côté | Reporté, en attente, bloqué, en pause, suspendu | Not in report |
| **Can't do yet** | Pas encore réalisable | — | Not in report |
| **Do next** | À faire en priorité | — | Not in report |
| **Expired {n} days ago** | Expiré il y a {n} jours | — | Not in report |
| **Expires today** | Expire aujourd'hui | — | Not in report |
| **Expires {date}** | Expire le {date} | — | Not in report |
| **No date yet** | Aucune date pour l'instant | — | Not in report |
| **It may be overdue: the app doesn't know when it was last done** | Elle peut être en retard : l'application ne sait pas quand elle a été faite la dernière fois | — | Not in report |
| **It may have expired: the app doesn't know its expiry date** | Elle peut avoir expiré : l'application ne connaît pas sa date d'expiration | — | Not in report |
| **It may be overdue: the app doesn't know the hour meter's reading** | Elle peut être en retard : l'application ne connaît pas le relevé du compteur d'heures | — | Not in report |

**French words to avoid:**
- **Tâche/Job**: in domain, avoid Travail or Job for Task; on screen Job = Intervention. In report, Task = Tâche.
- **Overdue/Incomplete**: avoid En retard for Incomplete; on screen Incomplete reads Peut être en retard.
- **Set aside**: avoid Reporté, en attente, bloqué, en pause, suspendu.

#### Spanish glossary
Each English term from the inventory above has exactly one Spanish term for the app. Words to avoid are listed where confusion is possible. Report wording is preserved; differences are noted.

**Tone**: Spanish uses "tú" (informal second person) throughout, neutral Spain-based usage.

| English term | Spanish term | Words to avoid | Report difference |
|---|---|---|---|
| **Equipment** | Equipo | Material, aparato | — |
| **Decommissioned equipment** | Equipo fuera de servicio | Equipo retirado, archivado | — |
| **Group** | Grupo | Categoría, carpeta, sistema, etiqueta | — |
| **Maintenance program** | Programa de mantenimiento | Plan de servicio, planning, lista de control | — |
| **Task** | Tarea | Trabajo, job | report: Tarea |
| **Interval task** | Tarea periódica | Tarea recurrente | Not in report |
| **Expiry task** | Tarea con caducidad | Tarea de caducidad, pieza | Not in report |
| **Expiry date** | Fecha de caducidad | Fecha de vencimiento, fecha límite | Not in report; report uses sin fecha de caducidad |
| **Current expiry date** | Fecha de caducidad actual | — | Not in report |
| **Intervention** | Intervención | Trabajo, job | report: Intervenciones (contextual) |
| **Job** | Intervención | Tarea, trabajo | on screen = Intervención; report uses Intervenciones |
| **Hour-meter replacement** | Sustitución del horómetro | Reinicio del horómetro, intercambio | Not in report |
| **Counter period** | Período del horómetro | Era del horómetro, segmento | Not in report |
| **Total hours** | Horas totales | Horas reales, horas motor | report: Horas totales |
| **Reading** | Lectura | Relevé | report: lectura |
| **Reading in doubt** | Lectura en duda | — | Not in report |
| **Report** | Informe | Exportación, orden de trabajo | — |
| **Due status** | Estado de vencimiento | — | Not in report |
| **Incomplete** | Incompleto | En retraso, desconocido, inválido | on screen: Puede estar en retraso; report uses Fecha desconocida etc. |
| **Set aside** | Apartado | Pospuesto, aplazado, en espera, bloqueado, en pausa | Not in report |
| **Date baseline** | Fecha de referencia | Fecha de inicio, anclaje | Not in report |
| **Hours baseline** | Horas de referencia | — | Not in report |
| **Calendar date** | Fecha | Marca de tiempo, fecha-hora | Not in report |
| **Attachment** | Adjunto | Archivo, descarga | Not in report |
| **Main photo** | Foto principal | Foto de portada, avatar | Not in report |
| **Instance** | Instancia | Servidor, sitio, despliegue | Not in report |
| **Open instance** | Instancia abierta | Modo invitado, anónimo | Not in report |
| **Account** | Cuenta | Usuario, perfil, conexión | Not in report |
| **Admin** | Administrador | Superusuario, raíz, dueño | Not in report |
| **Set-password link** | Enlace para establecer contraseña | Enlace de restablecimiento, enlace de activación | Not in report |
| **Second factor** | Segundo factor | 2FA, MFA, OTP, código de un solo uso | Not in report |
| **Recovery code** | Código de recuperación | Código de respaldo, código de seguridad | Not in report |
| **Pending session** | Sesión pendiente | Sesión parcial, media sesión | Not in report |
| **Access token** | Token de acceso | Clave API, contraseña API | Not in report |
| **Agent** | Agente | Robot, asistente | Not in report |
| **Invite** | Invitación | Código de invitación, enlace de registro | Not in report |
| **Space** | Espacio | Espacio de trabajo, hogar, equipo, organización | Not in report |
| **Member** | Miembro | Usuario, colaborador, participante | Not in report |
| **Owner** | Propietario | Administrador, creador | Not in report |
| **Current space** | Espacio actual | Espacio activo, espacio seleccionado | Not in report |
| **Dashboard** | Inicio | Panel | on screen: Inicio |
| **the tasks of an equipment** | Programa de mantenimiento | las tareas | on screen: Programa de mantenimiento |
| **a task's description** | Qué hacer | la descripción de la tarea | on screen: Qué hacer |
| **an equipment's description** | Notas | la descripción del equipo | on screen: Notas |
| **to log an intervention** | Registrar trabajo | registrar una intervención, hacer un trabajo, completar | on screen: Registrar trabajo |
| **exceptional intervention** | Reparación puntual | intervención excepcional | on screen: Reparación puntual |
| **`location`** | Ubicación | Emplazamiento | on screen: Ubicación |
| **`comments`** | Comentario | Comentarios | on screen: Comentario |
| **`commissioned_at`** | En servicio desde | Fecha de puesta en servicio | on screen: En servicio desde |
| **`decommissioned_at`** | Fuera de servicio desde | Fecha de puesta fuera de servicio | on screen: Fuera de servicio desde |
| **`decommissioned`** | Fuera de servicio | Retirado, archivado | on screen: Fuera de servicio |
| **Due status: Overdue** | En retraso | — | report: Retraso |
| **Due status: Incomplete** | Incompleto | En retraso | on screen: Puede estar en retraso |
| **Due status: Due soon** | Próxima a vencer | — | Not in report |
| **Due status: OK** | OK | Al día | Not in report |
| **due_in_days = 0** | Hoy | hoy | report: hoy |
| **due_in_hours rounds to 0** | Ahora | ahora | report: ahora |
| **due_in_days < 0** | {n} días de retraso | {n} d | report: {n} d |
| **due_in_hours < 0** | {n} h de retraso | {n} h | report: {n} h |
| **due_in_days > 0** | en {n} días | en {n} d | report: en {n} d |
| **due_in_hours > 0** | en {n} h | en {n} h | report: en {n} h |
| **Set aside** | Apartado | Pospuesto, aplazado, en espera, bloqueado, en pausa, suspendido | Not in report |
| **Can't do yet** | No se puede hacer aún | — | Not in report |
| **Do next** | Lo primero | — | Not in report |
| **Expired {n} days ago** | Caducó hace {n} días | — | Not in report |
| **Expires today** | Caduca hoy | — | Not in report |
| **Expires {date}** | Caduca el {date} | — | Not in report |
| **No date yet** | Todavía no hay fecha | — | Not in report |
| **It may be overdue: the app doesn't know when it was last done** | Puede estar en retraso: la aplicación no sabe cuándo se hizo por última vez | — | Not in report |
| **It may have expired: the app doesn't know its expiry date** | Puede haber caducado: la aplicación no conoce su fecha de caducidad | — | Not in report |
| **It may be overdue: the app doesn't know the hour meter's reading** | Puede estar en retraso: la aplicación no conoce la lectura del horómetro | — | Not in report |

**Spanish words to avoid:**
- **Tarea/Trabajo**: in domain, avoid Trabajo or Job for Task; on screen Job = Intervención. In report, Task = Tarea.
- **Overdue/Incomplete**: avoid En retraso for Incomplete; on screen Incomplete reads Puede estar en retraso.
- **Set aside**: avoid Pospuesto, aplazado, en espera, bloqueado, en pausa, suspendido.

### What the server refuses

A refusal that a person can see carries a stable `code`, and `params` when its sentence holds values. The app words it in the reader's language, with their formats. `error` stays, in English: for other clients, for the MCP server, and for a code the app does not know. The codes and their params are listed in `ErrorCode` of [openapi.yaml](../backend/api/openapi.yaml).

These carry no code:

- what only a faulty client can cause, such as a body that cannot be read or a value no screen can send;
- a failure of the server, `500` ([server.md](./server.md#errors));
- the answers of the [MCP server](./mcp.md)'s endpoint;
- a host name the instance does not answer to ([server.md](./server.md#host-names-227)), where the app cannot load.

### What is not translated

- What people type: names, notes, comments.
- Server logs, [server commands](./accounts.md#server-commands), `config.yaml`, and the [MCP server](./mcp.md).
- The documentation.

## The report

The [equipment report](./gui/report.md) has its own language, chosen on its page, because the professional who reads it may read another one than the user: English, French, Spanish or German. It starts in the app's language, and a language chosen on the page is remembered. Its dates and numbers follow the report's language, never the region.

The [Markdown export](./gui/tasks.md) is in the app's language, with its dates as `YYYY-MM-DD`.

## Translation files

- English is written in the code. French and Spanish are PO files, which translation tools open. Messages use ICU MessageFormat.
- French and Spanish have three plural forms: one, many (millions) and other.
- CI fails when a translation is missing, or when the files are not up to date with the code.
- Adding a language takes a new file and an entry in the list of languages.
