# File Storage

## Approach

Files are stored on disk in a `files/` directory alongside the SQLite database. The database does not store file content — only a reference to the file path. File metadata (size, MIME type) is read from the file at serve time.

This keeps the database lean, backup simple (archive the directory containing both the `.db` and `files/`), and avoids BLOB performance issues.

## The attachments module

Every rule on this page lives in one module, `backend/internal/attachments` (#127, [ADR 0004](./adr/0004-attachments-below-db.md)). It owns the attachment tables (`equipment_files`, `equipment_photos`, `task_files`, `intervention_files`) and the bytes under `files/`: no other code reads or writes either. Their migrations stay with the others in `db`.

- **Kinds.** A document, a photo of an equipment's own, a task photo and an intervention photo are four kinds of attachment that differ only by data: their table and owner column, their directory, their cap, the types they allow, and whether they are served as a download or inline.
- **Owners.** Callers name whose attachments they mean: the documents or the photos of an equipment, the photos of a task or the photos of an intervention, with the ids its directory needs. A task is the third owner kind (#26); its photos have the same cap, types and inline serving as an intervention's. The caller checks first that the owner exists; the module knows only its own tables, with one exception: counting a space's attachments reads `equipments`, `tasks` and `interventions` to find the owners in that space.
- **What it does.** Store an upload, list attachments (with `missing`), give what is needed to serve one, delete one, count photos, delete everything an owner has, move an intervention's photos to another equipment, and check the referenced files at startup and for the backup.
- **What stays outside.** URLs and the API's `File` object belong to the handlers, so a photo's URL does not depend on where its bytes are. Where the data lives (the database path and the directory beside it) belongs to `filestore`.
- **Refusals** carry their reason, built from the kind's cap and allowed types, so the message cannot drift from the rule. Handlers map them to `413`, `415` or `404`.

## Directory location

The `files/` directory lives in the same directory as the database file. There is no configuration key — it is always derived from `database.path`.

| `database.path` | Files directory |
|-----------------|-----------------|
| `./maintenance.db` | `./files/` |
| `/data/maintenance.db` | `/data/files/` |
| `./data/maintenance.db` | `./data/files/` |

The backend creates the directory on startup if it does not exist.

The database and its `files/` directory always travel together: moving one without the other is caught by the [startup check](#startup-check-for-missing-files). See [configuration.md — Moving your data](./configuration.md#moving-your-data).

## Filesystem layout

Files are organised under the equipment they belong to, even for tasks and interventions (which are always children of an equipment). A task never moves to another equipment ([data-model.md](./data-model.md#rules)), so its directory never has to. This keeps all data for one equipment together.

```
files/
  equipments/
    {equipment_id}/
      files/
        {uuid}.{ext}                        ← equipment documents
      photo/
        {uuid}.{ext}                        ← the equipment's own photos
      tasks/
        {task_id}/
          {uuid}.{ext}                      ← task photos
      interventions/
        {intervention_id}/
          {uuid}.{ext}                      ← intervention photos
```

Files are stored under a generated UUID to avoid collisions and path special-character issues.

## Database schema additions

### `equipment_files` — documents attached to an equipment

| Column | Type | Notes |
|--------|------|-------|
| `equipment_id` | INTEGER | FK → equipment.id |
| `file_path` | TEXT PK | Relative path (e.g. `files/equipments/12/files/abc123.pdf`) |
| `original_name` | TEXT | Filename as uploaded by the user (e.g. `manual.pdf`). Used for display and download. |
| `uploaded_at` | TIMESTAMP | |

### `equipment_photos` — photos of an equipment's own

Added by the schema 18 migration, and rebuilt by schema 20 (#365) to hold several photos per equipment. It has the columns of `task_files`, and three more. It is registered as a kind of the attachments module, so the startup check and the orphan cleanup cover it.

| Column | Type | Notes |
|--------|------|-------|
| `equipment_id` | INTEGER | FK → equipments.id |
| `file_path` | TEXT PK | Relative path (e.g. `files/equipments/12/photo/abc123.jpg`) |
| `original_name` | TEXT | Filename as uploaded by the user. |
| `uploaded_at` | TIMESTAMP | |
| `position` | INTEGER | Its place in the order the user chose, from 0. |
| `is_main` | INTEGER | `1` for the main photo, else `0`. A partial unique index allows one per equipment. |
| `copied_from` | TEXT | The `file_path` of the task or intervention photo it was copied from; NULL for an upload. Not a foreign key: once the original is deleted or has moved to another equipment, it names nothing and is ignored. |

### `task_files` — photos attached to a task

Added by the schema 15 migration (#26): an empty table, so an upgrade changes no row. Like `intervention_files` it is registered as a kind of the attachments module, so the startup check and the orphan cleanup cover it.

| Column | Type | Notes |
|--------|------|-------|
| `task_id` | INTEGER | FK → tasks.id |
| `file_path` | TEXT PK | Relative path (e.g. `files/equipments/12/tasks/7/abc123.jpg`) |
| `original_name` | TEXT | Filename as uploaded by the user. |
| `uploaded_at` | TIMESTAMP | |

### `intervention_files` — photos attached to an intervention

| Column | Type | Notes |
|--------|------|-------|
| `intervention_id` | INTEGER | FK → interventions.id |
| `file_path` | TEXT PK | Relative path (e.g. `files/equipments/12/interventions/42/abc123.jpg`) |
| `original_name` | TEXT | Filename as uploaded by the user. |
| `uploaded_at` | TIMESTAMP | |
| `upload_key` | TEXT | The browser's random key (#363), added by schema 19; NULL for rows that predate it and for uploads without one. A copy carries the same key. |

## API endpoints

### Equipment documents (issue #3)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/equipments/{id}/files` | List all documents. |
| `POST` | `/api/equipments/{id}/files` | Upload a document. |
| `GET` | `/api/equipments/{id}/files/{filename}` | Serve a document. |
| `DELETE` | `/api/equipments/{id}/files/{filename}` | Delete a document. |

### Equipment photos

An equipment has any number of photos of its own, in an order, and at most one of them is its main photo (#365).

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/equipments/{id}/photos` | List [all the photos of the equipment](#all-the-photos-of-an-equipment), its tasks' and interventions' included. |
| `POST` | `/api/equipments/{id}/photos` | Upload a photo, added at the end. It becomes the main one when the equipment had none of its own. `201` with the `File`. |
| `PUT` | `/api/equipments/{id}/photos/order` | Set the order: `{"names": ["b.jpg", "a.jpg"]}`, every photo of its own exactly once. `204`. |
| `DELETE` | `/api/equipments/{id}/photos/{filename}` | Delete a photo of its own. When it was the main one, the next in the order becomes it, or the first when it was the last. `204`. |
| `PUT` | `/api/equipments/{id}/photo` | Set the main photo. Upload it, added at the end; or, with a JSON body `{"from": "<url>"}`, name one of the equipment's own photos, or a photo of one of its tasks or interventions, which is copied and added at the end. Answers the `File`. |
| `DELETE` | `/api/equipments/{id}/photo` | Stop using the main photo. **The photo is kept.** `204`, also when there is none. |
| `GET` | `/api/equipments/{id}/photo/{filename}` | Serve one of its own photos, main or not. |

- The equipment's responses carry the main photo as `photo`.
- **Setting the main photo deletes nothing**: the previous one stays among the photos. Until #365, `PUT` replaced it and `DELETE` deleted it.
- A task's or an intervention's photo already copied to this equipment is not copied again: its copy becomes the main one.
- `from` naming anything else than a photo of this equipment answers `400` "Photo not found on this equipment".
- An order that names a photo twice, leaves one out or names one that is not there answers `409` "The photos have changed. Close and try again." and stores nothing.
- Deleting a photo, and choosing which one takes over, is one transaction; the file is deleted after it.

### All the photos of an equipment

`GET /api/equipments/{id}/photos` answers its own photos in their order, then its tasks' and its interventions', newest first. Each is a `File` with:

- its `source`: `{type: "equipment" | "task" | "intervention", id, name, date}`, `name` being the task's name or the one-off repair's label, and `date` the intervention's;
- `main`: `true` for the main photo;
- `copied_from`: for a copy whose original is still a photo of this equipment's tasks or interventions, the original's `source`. Absent otherwise.

A photo that has such a copy is left out of this list, so it shows once. Its task or its intervention still lists it, and it is back in this list when the copy is deleted. It is one query per kind.

### Task photos (issue #26)

A task is a row addressed by id (`/api/tasks/{id}`), so its photo endpoints are nested directly under the task, like an intervention's: not under the equipment, and without the space ([ADR 0008](./adr/0008-space-in-the-path-of-lists-and-creates.md)). The on-disk layout still groups the files under the owning equipment, resolved server-side from the task. A task never changes equipment, so the URLs and the directory stay as they are for the task's life.

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/tasks/{id}/files` | List all photos for this task. |
| `POST` | `/api/tasks/{id}/files` | Upload a photo. |
| `GET` | `/api/tasks/{id}/files/{filename}` | Serve a photo. |
| `DELETE` | `/api/tasks/{id}/files/{filename}` | Delete a photo. |

Each route loads the task and checks its space like every route by id ([spaces.md](./spaces.md#access)): a task that does not exist, or whose equipment is in a space the caller is not in, answers `404 {"error": "Task not found"}` before anything is read or written. A photo that is not the task's answers `404` as well.

The task's responses carry a read-only `photo_count`, like an intervention's: `GET /api/tasks/{id}`, `POST` and `PUT` on a task, and both task lists (`/api/spaces/{slug}/tasks`, `/api/equipments/{id}/tasks`). Lists get their counts from one grouped query over the space's photos; a count that cannot be read is `0`.

### Intervention photos (issue #25)

Interventions are a flat resource in the API (`/interventions/{id}`), so their
photo endpoints are nested directly under the intervention — not under the
equipment. This deliberately leaves room for interventions that are **not bound
to an equipment** one day (e.g. a standalone log entry); the URL would stay
valid even if the equipment link were dropped. The on-disk layout still groups
the files under the owning equipment today, resolved server-side from the
intervention. For the same reason the URLs do not change when an intervention
moves to another equipment (see [Move](#move-intervention-changes-equipment)).

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/interventions/{id}/files` | List all photos for this intervention. |
| `POST` | `/api/interventions/{id}/files` | Upload a photo. The multipart form takes an optional `upload_key` field (#363): a random key the browser made when the photo was chosen, stored with the photo and answered in its `File`; over 64 characters is refused with `400`. |
| `GET` | `/api/interventions/{id}/files/{filename}` | Serve a photo. |
| `DELETE` | `/api/interventions/{id}/files/{filename}` | Delete a photo. |

**One photo on several interventions.** When several jobs are logged together, each photo is sent once: `POST /api/interventions/{id}/files/{filename}/copy` with `{"intervention_ids": [43, 44]}` copies it to the others and answers `201` with the created `File`s, in that order. Each intervention has its own file, so deleting one changes nothing for the others. All of them must be in the same space (`400` "intervention not found"), 50 at most. If one copy fails, none is kept. A copy carries the source's `upload_key` (#363).

The `{filename}` path segment in the serve/delete endpoints is always the **stored UUID filename** (e.g. `abc123.pdf`), not the user's original name. The original name is carried in the `File` object's `original_name` field (see below), never in the URL.

## Validation & limits

Uploads are validated server-side before anything is written to disk. Limits are fixed defaults for now; they may later be promoted to `config.yaml` keys.

| Kind | Allowed types | Max size |
|------|---------------|----------|
| Equipment, task and intervention photos (#25, #26, #363) | `image/jpeg`, `image/png`, `image/webp`, `image/gif`, HEIC/HEIF (HEVC-coded), AVIF | 10 MB, on the file as uploaded |
| Equipment documents (#3, #119) | any type | 50 MB |

Rules:

- **Content sniffing, not extension trust.** The MIME type used for the allowlist check is detected from the file's leading bytes (Go's `http.DetectContentType`), not from the supplied filename. The stored extension is derived from the detected type for images, and from the original filename for documents.
- **HEIC and AVIF are told from their `ftyp` box** (#363). Go's sniffing answers `application/octet-stream` for both, so the module reads the box itself: the major brand, and the compatible brands when the major one is generic (`mif1`, `msf1`), must name HEVC or AV1 coding. A HEIF file coded with neither is refused. A HEIC or AVIF file named `.jpg` is accepted all the same.
- **A HEIC or AVIF photo is converted to JPEG on upload** (#363, [ADR 0016](./adr/0016-heic-photos-are-converted-to-jpeg.md)). Only the JPEG is kept, at quality 90; the uploaded file is not. The original name keeps its extension changed to `.jpg` (`IMG_0042.HEIC` is listed and downloaded as `IMG_0042.jpg`), and `mime_type` and `size` are the JPEG's. The main picture only, its geometry and colour converted as [HEIC and AVIF photos](#heic-and-avif-photos) describes; nothing else of the file is kept, neither the place nor the camera. Decoding runs on the request's goroutine, one thread, one decoding at a time under the lock of the small copies; a panic or a file that cannot be decoded is refused with `415` and the reason `this photo could not be read`. JPEG, PNG, WebP and GIF photos and all documents are stored byte for byte, as today.
- **Size** is enforced from the request `Content-Length` and again while streaming, so a lying header cannot exceed the cap.
- **Rejections** return `413 Payload Too Large` when over the size cap, `415 Unsupported Media Type` when the detected type is not allowed or the photo cannot be read. The body is `{"error": "<reason>"}` with the reason's `code` and `params` ([localisation.md](./localisation.md#what-the-server-refuses)), and the reason states the limit that was broken: `file exceeds the 50 MB limit` for a document, `file exceeds the 10 MB limit` for a photo, `only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed` for a type that is not allowed, `this photo could not be read` for a photo that cannot be decoded. The number comes from the cap itself, so the message cannot drift from it. No file or DB row is created on rejection, and an equipment's main photo stays as it was.

### HEIC and AVIF photos

What the conversion to JPEG applies (#363, [ADR 0016](./adr/0016-heic-photos-are-converted-to-jpeg.md)), on the colour planes themselves, never through a full RGB copy:

- **Geometry, exactly once.** The `clap` (clean aperture), `irot` (rotation) and `imir` (mirror) boxes of the main item are the authority: the picture is cropped to its clean aperture and turned as they say. The decoder applies a clean aperture that falls on the chroma grid and leaves any other to the caller; recomputing the aperture against the decoded size answers the whole picture, or fails, for one already applied, so no aperture is applied twice. The EXIF orientation is only a fallback for a file that carries neither `irot` nor `imir`, and the JPEG carries no orientation of its own.
- **Colour, converted to the JPEG's.** The declared matrix and range are applied — Go reads YCbCr planes as full-range BT.601 whatever the file signals. Display P3, declared by colour codes or by an ICC profile, is converted to sRGB; any other profile is read as sRGB. More than 8 bits per channel is reduced to 8, an HDR transfer code is not undone (the samples are read as they are), and transparency is composited on white. The JPEG is written full-range BT.601, 8 bits, 4:2:0, with no metadata: neither the ICC profile nor the EXIF survives.
- **Grids of tiles** are stitched into one picture, and the grid item's own boxes apply to the stitched picture.
- **Film grain** an AVIF declares is left out: it would be synthesised into a second picture as large as the first.

### Limits of a conversion

A conversion adds at most 300 MB of memory, whatever the file. The limits are read from the headers before anything is decoded, and the kind of the picture is read from the coded pictures themselves, not from what the boxes claim.

| Picture | HEIC | AVIF |
|---------|------|------|
| 8 bits per channel | 50 megapixels | 50 megapixels |
| 4:2:2 or 4:4:4 colour together with transparency, 8 bits | 30 megapixels | 30 megapixels |
| more than 8 bits, 4:2:0 or grey, without transparency | 14 megapixels | 50 megapixels |
| more than 8 bits, 4:2:2, 4:4:4 or with transparency | 14 megapixels | 14 megapixels |

Above its limit, a photo is refused with `413` and the reason `the photo has more than N megapixels`, N being that limit.

Refused with `415`, `this photo could not be read`, because a small file could otherwise ask for unbounded work or memory:

- a grid with more tiles than its own output size accounts for, or whose tiles are coded, all together, at more than four times that size (at 4 megapixels, when the output is under 1);
- items that name the same bytes over and over, or an item holding more than one picture;
- a picture with more than one alpha picture, or a grid given as the alpha of a tile;
- in a HEIC, a picture of more than 16 slices or one that is not intra-coded, and a picture the conversion would read that has an essential property the decoder does not know: the decoder would take another in its place;
- in an AVIF, super-resolution, which no still photo encoder turns on.

The video part of a file (`moov`) is never read.

## Response shapes

### `File` object

Every list and upload response returns one or more `File` objects:

| Field | Type | Notes |
|-------|------|-------|
| `name` | string | Stored UUID filename, used as the `{filename}` URL segment (e.g. `abc123.pdf`). |
| `original_name` | string | Filename as uploaded (e.g. `manual.pdf`); a HEIC or AVIF photo converted on upload keeps its name with the extension changed to `.jpg` (#363). |
| `size` | integer | Size in bytes, read from disk; `0` when `missing`. |
| `mime_type` | string | Detected MIME type; the JPEG's for a photo converted on upload (#363). |
| `uploaded_at` | string (date-time) | ISO 8601 timestamp. |
| `url` | string | Relative serve URL for the file. |
| `missing` | boolean | `true` when the file is absent from disk (its row exists, the file does not), `false` otherwise. The entry can still be deleted; serving it returns `404 Not Found`. |
| `upload_key` | string or null | The random key the browser made when the photo was chosen (#363), sent as the `upload_key` form field of the upload. Only an intervention photo carries one; a copy keeps the same key. Null for every other file and for an intervention photo uploaded without a key. |

### List endpoints

`GET …/files` returns a JSON array of `File` objects (empty array when none). `POST …/files` returns the single created `File` object with `201 Created`. Serving a missing file returns `404 Not Found`. A list keeps an entry whose file is gone from disk and flags it with `missing: true`, so the app can say so and the entry can be deleted (issue #122).

## File lifecycle

### Upload

1. Validate the parent entity exists.
2. Validate type and size (see [Validation & limits](#validation--limits)); reject before writing on failure.
3. Convert a HEIC or AVIF photo to JPEG (see [Validation & limits](#validation--limits)); a photo that cannot be decoded is refused before anything is written.
4. Generate a random filename (32 hex characters). The extension comes from the detected MIME type for images — `.jpg` for a converted one — or the original filename for documents. If no random name can be drawn, the upload fails; there is no fixed fallback name.
5. Write the file to its target path on disk, flush it (`fsync`) and check its close. If any of these fails, remove the file and stop: no row is inserted.
6. Insert a row in the appropriate DB table, recording `original_name`.

### Serve

Read the file path from the DB, stream the file from disk with `Content-Type` set to the MIME type sniffed from its leading bytes. The type is not stored in the row: listing an owner's files reads 512 bytes of each, an accepted cost since an owner has few files and storing it would need a migration. Documents are served with `Content-Disposition: attachment; filename="<original_name>"` so downloads keep their original name; photos are served inline so they can be displayed.

**Opening a document in the browser.** `GET /api/equipments/{id}/files/{filename}?view=1` serves it with `Content-Disposition: inline`, and only when its sniffed type is `application/pdf` or one of the four photo types. Any other type stays a download, whatever the parameter: an HTML or SVG file shown from the app's own address could act as the signed-in user. `X-Content-Type-Options: nosniff` applies as everywhere. An inline PDF answers its own `Content-Security-Policy` — `default-src 'none'; object-src 'self'; frame-ancestors 'none'` — instead of the app's, whose `object-src 'none'` leaves the browsers' PDF viewers blank; it allows no script. Verified in Chrome, not in Safari. Downloads and inline images keep the app's policy, and [server.md](./server.md#security-headers-230) says how and why.

### Small copies of photos

A phone photo weighs several MB, and lists and grids show many. The photo routes (equipment, task, intervention) take a `size`:

| `size` | Longest side | For |
|---|---|---|
| `small` | 200 px | Rows |
| `medium` | 1000 px | Cards, grids, the top of a page |
| none | the original | The viewer, **Download** |

- **Made on the first request, by the server**, as a JPEG, so the photos of before v3.0.0 and any future client get them too. See [ADR 0015](./adr/0015-the-server-makes-small-copies-of-photos.md).
- **Turned the right way up**: the orientation a phone writes in the photo is applied, as the copy no longer carries it. Nothing else of the photo's data (place, camera) is in the copy.
- **Kept in `cache/photos/`**, beside `files/`. It is not in the backups, can be deleted at any time, and is made again when needed. A copy is removed with its photo.
- **One copy is made at a time**, so a grid of new photos does not fill the memory of a small server. A second request for the same copy waits for it.
- **The original is served instead**, never an error, when a copy cannot be made: an image of more than 50 megapixels, one that cannot be decoded, a full disk. A photo already smaller is served as it is.
- **An animated GIF** gives a still copy.
- **Browsers may keep photos** (`Cache-Control: private, max-age=31536000, immutable`): an address always names the same image.

### Delete

1. Delete the DB row.
2. Delete the file from disk. Log on failure, do not abort.

### Move (intervention changes equipment)

An intervention can be edited onto another equipment: moved to a task of another equipment, or, for an exceptional intervention, given another `equipment_id`. Its photos follow it, from `files/equipments/{old}/interventions/{id}/` to `files/equipments/{new}/interventions/{id}/`, and their `file_path` rows are rewritten to match.

The filesystem and the database cannot share a transaction, so the steps are ordered so that a DB row never points at a missing file, even if the process stops midway:

1. Copy each photo to the new equipment's directory and flush it to disk.
2. In one DB transaction, save the intervention and rewrite its photos' `file_path` to the copies.
3. Delete the originals and the old intervention directory. Log on failure, do not abort.

The attachments module runs the three steps. The caller hands it the save of the intervention, which runs in the step 2 transaction, since the module does not write interventions itself.

If step 1 or 2 fails, the copies are removed and the edit is rejected: the intervention and its photos stay where they were. An interruption can only leave unreferenced files behind (copies before step 2, originals after it), which [startup orphan cleanup](#startup-orphan-cleanup) recovers.

A photo whose file is already missing from disk does not block the move: there is nothing to copy, but its row is still rewritten, so it stays with its intervention and can be deleted through the API.

### Entity deletion cascade

Deleting an equipment, a task or an intervention deletes its attachments too. The `db` delete functions call the attachments module themselves, so no delete path can leave attachments behind:

1. In one DB transaction, delete the owner, everything it owns and their attachment rows: for an equipment, its photos, its tasks, all its interventions (exceptional ones included), its documents and their photos; for a task, its photos, its interventions and their photos; for an intervention, its photos.
2. Once that transaction is committed, remove the directories from disk: `files/equipments/{id}/` for an equipment (its tasks' and interventions' photos are under it), `files/equipments/{eq}/interventions/{id}/` for an intervention, and for a task `files/equipments/{eq}/tasks/{id}/` and that of each of its interventions. Log on failure, do not abort: the delete has succeeded, and a leftover is an unreferenced file, which [startup orphan cleanup](#startup-orphan-cleanup) recovers.

If any statement of step 1 fails, the transaction is rolled back and nothing is deleted: the owner, what it owns, the attachment rows and their files all stay as they were, and the API answers `500`.

Deleting a space deletes each of its equipments this way, all in one transaction, and removes their directories once it is committed ([spaces.md](./spaces.md#deleting-a-space)).

Deleting an equipment hands the module the ids of its tasks as well as of its interventions, so the rows of their photos go in the same transaction; a failure of that step rolls everything back like any other.

**What the delete page counts.** The photos of the [delete page](./gui/spaces.md#delete-page-sslugspacedelete) are those of the space's interventions and of its tasks: the sum of both lists' `photo_count`. The module gives each list its counts for one space with a single query per kind, through the owners of that kind that are in the space (a task or an intervention reaches the space through its equipment).

### Startup check for missing files

On every startup, once the database file exists and **before the startup backup** (so before anything is written), the backend checks every file path referenced by `equipment_files`, `equipment_photos`, `task_files` and `intervention_files` against the `files/` directory next to the database. A database that predates attachments, or references no file at all, passes as before.

| Referenced files found | Outcome |
|------------------------|---------|
| All of them, or nothing is referenced | Startup continues as normal. |
| Some missing | Startup continues and logs a warning with the number missing and the first few missing paths. In the app, those files show as missing on the server (`missing: true`: the documents and the photos say so); they cannot be downloaded until they are put back, and their entries can be deleted. |
| **None of them** | Startup is refused. No backup is written and no backup is rotated away, so a service manager restarting the app in a loop can never push good backups out. |

The refusal names the database path, the expected `files/` directory and the number of missing files, and says to move the `files/` directory next to the database. The usual cause is a `database.path` changed to a copy of the database taken without its `files/` directory.

The check lives in one place, the attachments module. The startup backup reuses it to tell whether the archive it just wrote is complete, and skips rotation when it is not (see [configuration.md — Backups](./configuration.md#backups)).

### Startup orphan cleanup

On startup, after migrations:

1. **Skip the cleanup entirely when the [startup check](#startup-check-for-missing-files) found any missing file.** A database that does not match its `files/` directory (for example `database.path` pointing at an older copy of the database) makes every file uploaded since that copy look like an orphan. The cleanup repeats the check itself once the migrations are done, so it does not depend on the earlier one.
2. Walk the `files/` directory tree, skipping `files/.orphans/`.
3. For each file found, check if a corresponding DB row exists. The referenced paths are read from every kind of attachment the attachments module knows (`equipment_files`, `equipment_photos`, `task_files` and `intervention_files`), so a new kind is covered without a change to the cleanup: task photos (#26) were added by registering their kind, and a test fails when a table with a `file_path` column is not registered as one. A task photo is therefore never moved while its row exists, and the photos of a task deleted by an interrupted delete are recovered like any other orphan. A file is referenced when it is the file a row's path leads to, compared by file identity rather than by the spelling of the path: the same test as the missing-file check, so a file that passes that check is never moved (a `./` or doubled separator in the row, a symlinked directory, a differently cased name on a case-insensitive volume).
4. **Move** any file with no matching DB reference to `files/.orphans/`, keeping its path relative to `files/`. Nothing is ever deleted: the operator empties `files/.orphans/` by hand once satisfied.

This recovers from partially failed deletes and interrupted moves without ever losing a file.

Details:

- **Order with the startup backup.** The cleanup runs after the backup, so the backup still archives every file where it was. Later backups archive `files/.orphans/` too, as part of the `files/` tree.
- **Name collision.** A target that already exists in `files/.orphans/` is never overwritten: the file being moved gets a numeric suffix before its extension (`abc.pdf` becomes `abc.1.pdf`, then `abc.2.pdf`), so both are kept.
- **Log.** One line when files were moved: how many, the first few paths, and where they went. Nothing is logged when there is nothing to move. A skipped pass logs one line saying so. A file that cannot be moved stays where it is, the others are still moved, and a warning is logged; the startup is never refused over it.
- **Empty directories** left behind by the move are left in place. Only regular files are moved; a symlink under `files/` is not touched.
- **No `files/` directory** (nothing attached yet): nothing happens, and `files/` is not created. `files/` may be a symlink to another volume: its target is walked.
- **Backup directory inside `files/`.** A `backup.path` configured inside `files/` is not walked: its archives are not attachments. It and `files/.orphans/` are recognised by identity, not by path, so a symlink or a differently spelled path to them does not matter.
- **Unreadable directory.** A directory under `files/` that cannot be read (the `lost+found` of a volume root, mode 000) is skipped with one warning; the rest of `files/` is still processed.
- **Server only.** The cleanup runs when the server starts, not for server commands such as `account add`.

The pre-#78 repair of misplaced intervention photos was dropped: a check of the maintainer's real data (copy of 2026-12-09) found none.

## Backup impact

The startup backup archives the database **and** the `files/` tree into a single timestamped `.tar.gz` (e.g. `maintenance.20260101-120000.tar.gz`), so restoring a backup brings back the attachments together with the rows that reference them. A missing `files/` directory (no attachment uploaded yet) is fine. Format, rotation, legacy `.bak` backups and restore are described in [configuration.md — Backups](./configuration.md#backups).
