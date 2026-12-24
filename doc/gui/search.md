# Search

Finds everything written in the current space, from every screen.

## Where it is

- **Phone**: the **Search** tab opens the page `/s/:slug/search`, with the cursor in the field.
- **Computer**: the search box of the top bar. Results show in a panel under it while typing; **Enter** opens them on the page. The `/` key moves the focus to the box.

The page's address holds the words (`?q=15W40`), so Back returns to the same results.

## What it searches

| Results | Found by |
|---|---|
| **Tasks** | Name, description |
| **Equipment** | Name, description, the name of its group |
| **Documents** | File name |
| **Past work** | Comment, place, done by, the label of a one-off repair, the name of its task |

Not searched: the text inside PDFs and photos, and the other spaces.

- **Capitals and accents do not matter**: "helice" finds "Hélice".
- **Every word must be there**, in any order and in any of the row's fields. A word can be part of a longer one: "filt" finds "filter".
- **From 2 characters on.**
- **Decommissioned equipment** and what belongs to it is found too, marked "Out of service".

## Results

Sections in the order of the table, each with the first 20 and "Show all 34" when there are more.

- **Order**: rows whose name matches first, then the others; within each, tasks by urgency, past work and documents by date, newest first, and equipment by name.
- **A row** shows a picture, its name, its equipment and the passage that matches, with the words highlighted. A task shows its [timing text](./dashboard.md#timing-text), past work its date.
- **A row opens** the task, the equipment or the past work; a document opens [as from its equipment](./photos.md#documents).
- **Nothing found**: "Nothing found for “gaskett”. Text inside PDFs and photos isn't searched."
- **Before typing**: "Finds everything written in Our boat: names, descriptions, comments on past work and document names."
- The search runs 200 ms after the last key. A late answer never replaces the results of a newer search.

## API

`GET /api/spaces/{slug}/search?q=<words>&today=<YYYY-MM-DD>`, for the space's members; `404` "Space not found" for others, like every list ([spaces.md](../spaces.md#lists-and-creates-name-the-space)).

- **Answer**: `tasks`, `equipments`, `documents` and `interventions`, each with `total` and `items`. A `section` parameter with one of these names answers all of its items, without the limit of 20.
- **An item** holds what its row shows: the `id` (a document's `url`), the name, the equipment's `id` and name, the picture's address, the task's due fields or the date.
- **The passage** is a list of pieces, `[{text, match}]`, so no client works out positions in the text. It is cut to about 100 characters around the first match.
- **`400`** "Type at least 2 characters" for a shorter `q`; `400` over 100 characters.
- **How**: the server reads the space's texts and compares them without capitals or accents, in Go (`golang.org/x/text`, already used). SQLite cannot ignore accents by itself, and a space holds hundreds of rows, not millions. There is no index to keep up to date.
