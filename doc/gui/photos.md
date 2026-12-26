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

- Thumbnails, each opening the viewer. The equipment page shows the 6 most recent, then "All 42 photos", which shows the rest in place.
- The grid has **no label of its own on the task page**; on the past-work page it sits under the plain title **Photos**.
- **Add a photo** under the grid, on the task and past-work pages, its dashed outline keeping the 3:1 contrast [design.md](./design.md#colors) asks of outlines. Several can be chosen at once; a phone also offers its camera.
- **A photo is saved as soon as it is chosen**, with its progress: no form has to be saved first. Only [Log work](./interventions.md#step-2-details) keeps its photos until the save, as the jobs do not exist yet.
- A JPEG, PNG, WebP, GIF, HEIC or AVIF image of up to 10 MB; a HEIC or AVIF photo is turned into a JPEG on the server and kept under its name with a `.jpg` extension, so it shows in every browser. **A refused upload** shows the server's reason under the grid, e.g. "file exceeds the 10 MB limit" or "this photo could not be read"; "Could not add the photo" when there is none. The other photos of the same choice are still added. The grid is reloaded even when every photo failed: one stored while its answer was lost shows.
- **A photo whose file is gone** shows "Photo missing on the server" in its place. It can still be deleted, from its **⋯**.

## Leaving before a photo is stored

- **While a photo or a document uploads**, leaving the page asks first: a link asks "Leave without saving?", Back, reload and a closed tab get the browser's own asking. This holds for a photo of a task, of past work and of an equipment, and for a document. Asked over the [viewer](#viewer), the question takes the keys: Escape answers Keep editing and leaves the viewer open, and the arrow keys and Tab do not reach it.
- **On Edit equipment**, **Save** waits for the photo: it is disabled until the photo is stored or refused.
- **On Log work**, the photos are kept until the save: see [Saving](./interventions.md#saving) and [The result](./interventions.md#the-result).

## Viewer

Full screen, on a dark background, with the original photo.

- **Swipe**, the arrow keys, or **Previous** and **Next** go through the grid's photos. "2 of 5" says where it is.
- **Pinch or double-tap** zooms.
- **On an equipment's page**, each photo says where it comes from: "Engine oil & filter change, 24 Apr", which opens that page.
- **⋯** holds **Use as the equipment's photo**, **Download** and **Delete photo** ("Delete this photo? This can't be undone.").
- Close, Escape, or Back on a phone returns to the page, at the same place.

## Equipment photo

One photo per equipment, used wherever the equipment is shown: cards, lists, the top of its page.

- **Without one**, the equipment's emoji stands in ([Visual identity](../data-model.md#visual-identity-icon)). It stays mandatory.
- **Set it** with **Add its photo** on the equipment page when there is none, from the edit form, or from the viewer. **Change** and **Remove** are in the edit form. Each is saved at once.
- **Use as the equipment's photo** copies the photo: deleting the original later changes nothing.

## Documents

- **A row** is the common [list row](./design.md#common-parts): a file icon on a `sky` tile, the file's name, its type, size and date ("PDF · 4.7 MB · 24 Apr"), and **Open** on the right for what opens. **Tapping it opens it**:
  - a PDF opens in the browser, in a new tab, without downloading it first. A browser that cannot show PDFs downloads it, as before;
  - an image opens in the viewer;
  - any other file is downloaded.
- **⋯** on the row holds **Download** on the task and equipment pages, and **Delete** on the equipment page only ("Delete Engine manual.pdf? This can't be undone.").
- **Add a document** on the equipment page: any type, up to 50 MB, with its progress. A refused upload shows the server's reason; "Could not add the document" when there is none. The list is reloaded after a failure too: a document stored while its answer was lost shows.
- **A document whose file is gone** shows "File missing on the server" in place of its size. It does not open and can still be deleted.
