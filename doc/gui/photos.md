# Photos and documents

How the app shows and adds pictures and files. The storage and the routes are in [file-storage.md](../file-storage.md).

## Where they show

| Page | Photos | Documents |
|---|---|---|
| [Task](./tasks.md#task-page) | The task's | Its equipment's |
| [Past work](./history.md#past-work-page) | The intervention's | |
| [Equipment](./equipments.md#equipment-page) | All of them: its own, its tasks' and its past work's | Its own |

A photo is never only a count: wherever photos exist, they are there to see.

In a list, a task's picture is its first photo, or its equipment's picture. Past work's is its first photo, or a check mark.

**A job with 2 photos or more** shows their number on its picture, in the rows of past work — [Done N times](./tasks.md#task-page) on the task page, [Done before](./equipments.md#equipment-page) on the equipment page and [History](./history.md#history-page), which stay identical: a pill over the bottom right corner of the 52 px picture, 3 px from its edges, at least 20 px wide and 20 px high, the number alone in 12 px text of weight 700, `ink` background, `bg` text. One photo or none shows nothing. For screen readers, the row's name says "2 photos", not "2". Not on the pictures of tasks, equipment, cards or search results.

## Photo grid

- Thumbnails, each opening the viewer. The equipment page shows the first 6, then "All 42 photos", which shows the rest in place.
- **On the equipment page**, the equipment's own photos come first, in [their order](#order-of-the-photos), then those of its tasks and past work, newest first. The [main photo](#main-photo) carries a small "Main" label.
- The grid has **no label of its own on the task page**; on the past-work page it sits under the plain title **Photos**.
- **Add a photo** under the grid, on the equipment, task and past-work pages, its dashed outline keeping the 3:1 contrast [design.md](./design.md#colors) asks of outlines. Several can be chosen at once; a phone also offers its camera.
- **A photo is saved as soon as it is chosen**, with its progress: no form has to be saved first. Only [Log work](./interventions.md#step-2-details) keeps its photos until the save, as the jobs do not exist yet.
- A JPEG, PNG, WebP, GIF, HEIC or AVIF image of up to 10 MB; a HEIC or AVIF photo is turned into a JPEG on the server and kept under its name with a `.jpg` extension, so it shows in every browser. **A refused upload** says under the grid why the server refused ([localisation.md](../localisation.md#what-the-server-refuses)), e.g. "file exceeds the 10 MB limit" or "this photo could not be read"; "Could not add the photo" when there is none. The other photos of the same choice are still added. The grid is reloaded even when every photo failed: one stored while its answer was lost shows.
- **A photo whose file is gone** shows "Photo missing on the server" in its place. It can still be deleted, from its **⋯**.

## Leaving before a photo is stored

- **While a photo or a document uploads**, leaving the page asks first: a link asks "Leave without saving?", Back, reload and a closed tab get the browser's own asking. This holds for a photo of a task, of past work and of an equipment, and for a document. Asked over the [viewer](#viewer), the question takes the keys: Escape answers Keep editing and leaves the viewer open, and the arrow keys and Tab do not reach it.
- **On Edit equipment**, **Save** waits for the main photo: it is disabled until the photo is stored or refused.
- **On Log work**, the photos are kept until the save: see [Saving](./interventions.md#saving) and [The result](./interventions.md#the-result).

## Viewer

Full screen, on a dark background, with the original photo.

- **Swipe**, the arrow keys, or **Previous** and **Next** go through the grid's photos. "2 of 5" says where it is.
- **Pinch or double-tap** zooms.
- **On an equipment's page**, each photo says where it comes from: "Engine oil & filter change, 24 Apr", which opens that page. A copy made from a job's photo says the job's, as long as the original exists.
- **⋯** holds **Use as main photo**, or **Stop using as main photo** on the main one, then **Download** and **Delete photo** ("Delete this photo? This can't be undone."). When another photo [takes over](#main-photo), the question says so: "Delete this photo? The next one becomes the main photo. This can't be undone."
- Close, Escape, or Back on a phone returns to the page, at the same place.

## Equipment photos

An equipment has any number of photos of its own (#365): its serial number plate, its state at purchase. They are added with **Add a photo** under the grid of its page.

### Main photo

One of the equipment's own photos can be its **main photo**, used wherever the equipment is shown: cards, lists, the top of its page.

- **It is optional.** An equipment can have photos and no main photo. Its emoji then stands in, as it does without any photo ([Visual identity](../data-model.md#visual-identity-icon)). The emoji stays mandatory.
- **The first photo** added to an equipment that has none of its own becomes the main one. Later ones do not, even when there is no main photo: the user may have wanted none.
- **Choosing another** keeps the previous one among the photos. Nothing is deleted.
- **Stop using as main photo** keeps the photo, and no other takes its place.
- **Deleting the main photo** makes the next one, in the order, the main photo; the first one when it was the last. Only the equipment's own photos count: when none is left, the emoji stands in.
- **A photo of a task or of past work** can be the main one. It is copied to the equipment's own photos, so deleting the original later changes nothing. The equipment page then shows the copy only, not the original beside it; the task or the past work keeps its own. Choosing the same photo again uses the copy there is.

It is chosen from:

- **the viewer**, on the equipment, task and past-work pages;
- **the top of the equipment page**, with **Add its photo** when there is no main photo;
- **the edit form**, with **Add its photo**, or **Change** and **Show the icon instead**, which stops using it and deletes nothing.

**Add its photo** and **Change** open the chooser. Without any photo to choose from, they open the device's file picker at once. Each choice is saved at once.

### The chooser

A dialog, a full-screen sheet on a phone: "Choose the main photo".

- **Upload a new one** first: the photo is added to the equipment's own, at the end, and becomes the main one.
- Then the photos of the equipment page's grid, in the same order, all of them, the current main one marked. One tap chooses it and closes the dialog. A photo missing on the server is left out.
- A refusal shows its reason in the dialog, which stays open.

### Order of the photos

**Arrange**, beside the title **Photos** of the equipment page, when the equipment has 2 photos of its own or more. It opens a [form](./design.md#common-parts), "Arrange the photos", with one row per photo of its own: a handle, the thumbnail, its name, **Move up** and **Move down**.

- Moving works as for the [tasks of the report](./report.md#task-selection-and-order): by dragging the handle, with the buttons, or with the arrow keys on the handle.
- **Save** keeps the order. A new photo goes to the end.
- The order does not choose the main photo: moving a photo first does not make it the main one.
- The photos of tasks and past work are not in the form: they stay newest first.
- When the photos have changed since the form opened, **Save** is refused, "The photos have changed. Close and try again.", and nothing is stored.

## Documents

- **A row** is the common [list row](./design.md#common-parts): a file icon on a `sky` tile, the file's name, its type, size and date ("PDF · 4.7 MB · 24 Apr"), and **Open** on the right for what opens. **Tapping it opens it**:
  - a PDF opens in the browser, in a new tab, without downloading it first. A browser that cannot show PDFs downloads it, as before;
  - an image opens in the viewer;
  - any other file is downloaded.
- **⋯** on the row holds **Download** on the task and equipment pages, and **Delete** on the equipment page only ("Delete Engine manual.pdf? This can't be undone.").
- **Add a document** on the equipment page: any type, up to 50 MB, with its progress. A refused upload says why the server refused ([localisation.md](../localisation.md#what-the-server-refuses)); "Could not add the document" when there is none. The list is reloaded after a failure too: a document stored while its answer was lost shows.
- **A document whose file is gone** shows "File missing on the server" in place of its size. It does not open and can still be deleted.
