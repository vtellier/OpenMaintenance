import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: the photos of an equipment (doc/gui/photos.md, "Equipment
 * photos"; doc/gui/equipments.md, "Equipment page" parts 1 and 6 and "Flow:
 * Add or edit an equipment") — the emoji without a main photo; Add its photo
 * on the page and in the edit form; Change and Show the icon instead in the
 * edit form, each saved at once; the grid with its Main label and Add a
 * photo; Use as main photo, Stop using as main photo and Delete photo in the
 * viewer of the page's Photos part. The card's photo or emoji is pinned by
 * equipment-card-lines.spec.ts, the viewer itself by photo-viewer.spec.ts.
 * Issue: #322, #365
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/** Adds a photo to the equipment's own, at the end of their order. */
async function addOwnPhoto(page: Page, equipmentId: number, name: string) {
  const up = await page.request.post(`${API}/equipments/${equipmentId}/photos`, {
    multipart: { file: { name, mimeType: 'image/png', buffer: PNG } },
  })
  expect(up.ok(), await up.text()).toBeTruthy()
}

const png = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG })

/** Opens a photo of the grid full screen, and its ⋯ menu. */
async function openPhotoMenu(page: Page, name: string) {
  await photosPart(page).locator(`.photo-thumb__button:has([data-original-name="${name}"])`).click()
  await page.locator('.photo-viewer').getByRole('button', { name: `More actions for ${name}` }).click()
  return page.locator('.photo-viewer').getByRole('menu')
}

/** The names of the grid's photos, in the order shown. */
async function gridNames(page: Page) {
  return photosPart(page).locator('.photo-thumb__img').evaluateAll(imgs => imgs.map(i => i.getAttribute('data-original-name')))
}

/** The thumbnail that carries the "Main" label. */
const mainThumb = (page: Page) => photosPart(page).locator('.photo-thumb').filter({ has: page.getByText('Main', { exact: true }) })

const equipmentOf = async (page: Page, id: number) => (await page.request.get(`${API}/equipments/${id}`)).json()

/** The Photos part of the equipment page, scoped by its heading. */
function photosPart(page: Page) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Photos', level: 2 }) })
}

// A past date as the app formats it (doc/gui/design.md, "Dates and numbers"):
// the day and the month's abbreviation, with the year when it is not this year's.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function pastDateText(yyyyMmDd: string): string {
  const [year, month, day] = yyyyMmDd.split('-').map(Number)
  const text = `${MONTHS[month - 1]} ${day}`
  return year === new Date().getFullYear() ? text : `${text}, ${year}`
}

test('the page shows the emoji without a photo, and Add its photo sets one, saved at once', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Page Engine', icon: '⛵' })
  await page.goto(`/s/my-space/equipments/${eq.id}`)

  const picture = page.locator('.equipment-picture')
  await expect(picture).toContainText('⛵')
  await expect(picture.getByRole('img')).toHaveCount(0)

  // The file input is visually hidden, not display:none: it can take the focus.
  const addInput = page.getByLabel('Add its photo', { exact: true })
  await addInput.focus()
  await expect(addInput).toBeFocused()

  await addInput.setInputFiles({ name: 'page-photo.png', mimeType: 'image/png', buffer: PNG })
  await expect(picture.getByRole('img', { name: 'Photo Page Engine' })).toBeVisible()
  await expect(picture).not.toContainText('⛵')
  await expect(page.getByLabel('Add its photo', { exact: true })).toHaveCount(0)

  // Saved at once: a reload keeps it, and the API carries it.
  await page.reload()
  await expect(picture.getByRole('img', { name: 'Photo Page Engine' })).toBeVisible()
  const equipment = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(equipment.photo?.original_name).toBe('page-photo.png')
})

test('a refused Add its photo shows the server\'s reason, and the emoji stands', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Refused Engine', icon: '⛵' })
  await page.goto(`/s/my-space/equipments/${eq.id}`)

  expectErrors(failedRequest(`/api/equipments/${eq.id}/photo`, 415))
  await page.getByLabel('Add its photo', { exact: true })
    .setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') })

  await expect(page.locator('.equipment-main').locator('.flash--error'))
    .toHaveText('only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed')
  await expect(page.locator('.equipment-picture')).toContainText('⛵')
  await expect(page.locator('.equipment-picture').getByRole('img')).toHaveCount(0)
})

test('the edit form adds and changes the main photo, and Show the icon instead deletes nothing', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Edit Engine', icon: '⛵' })
  const editUrl = `/s/my-space/equipments/${eq.id}/edit`
  const field = page.locator('.form-field').filter({ has: page.getByText('Main photo', { exact: true }) })
  await page.goto(editUrl)

  // No main photo: Add its photo.
  await expect(field.getByText('Add its photo', { exact: true })).toBeVisible()
  const addInput = field.getByLabel('Add its photo', { exact: true })
  await addInput.focus()
  await expect(addInput).toBeFocused()
  await addInput.setInputFiles(png('edit-photo-1.png'))
  await expect(field.getByRole('img', { name: 'edit-photo-1.png' })).toBeVisible()
  await expect(field.getByRole('button', { name: 'Show the icon instead' })).toBeVisible()
  await expect(field.getByRole('button', { name: 'Remove' })).toHaveCount(0)

  // Saved at once: Cancel leaves the photo in place.
  await page.getByRole('link', { name: 'Cancel' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  expect((await equipmentOf(page, eq.id)).photo?.original_name).toBe('edit-photo-1.png')

  // Change opens the chooser, the equipment having a photo to choose from
  // (#365): a new one uploaded there is the main one, saved at once too.
  await page.goto(editUrl)
  await field.getByRole('button', { name: 'Change' }).click()
  await page.getByRole('dialog', { name: 'Choose the main photo' }).getByLabel('Upload a new one').setInputFiles(png('edit-photo-2.png'))
  await expect(field.getByRole('img', { name: 'edit-photo-2.png' })).toBeVisible()
  expect((await equipmentOf(page, eq.id)).photo?.original_name).toBe('edit-photo-2.png')

  // Show the icon instead stops using it, and the page falls back to the emoji.
  await field.getByRole('button', { name: 'Show the icon instead' }).click()
  await expect(field.getByText('Add its photo', { exact: true })).toBeVisible()
  await expect(field.getByRole('img')).toHaveCount(0)
  expect((await equipmentOf(page, eq.id)).photo).toBeFalsy()
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(page.locator('.equipment-picture')).toContainText('⛵')
  await expect(page.getByText('Add its photo', { exact: true })).toBeVisible()
  // Both photos are kept, in their order, and neither is the main one.
  await expect(photosPart(page).locator('.photo-thumb')).toHaveCount(2)
  expect(await gridNames(page)).toEqual(['edit-photo-1.png', 'edit-photo-2.png'])
  await expect(mainThumb(page)).toHaveCount(0)
})

test('Add a photo under the grid adds several at once: the first of its own becomes the main one, a refusal shows its reason', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Add Engine', icon: '⛵' })
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const photos = photosPart(page)
  await expect(photos).toContainText('No photos yet. Those you add to tasks and past work appear here too.')

  // The upload is held, to see its progress.
  let release: () => void = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(`**/api/equipments/${eq.id}/photos`, async route => {
    if (route.request().method() === 'POST') await gate
    return route.fallback()
  })
  expectErrors(failedRequest(`/api/equipments/${eq.id}/photos`, 415))

  await photos.getByLabel('Add a photo').setInputFiles([
    png('add-plate.png'),
    { name: 'add-notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') },
    png('add-purchase.png'),
  ])
  await expect(photos.locator('.photo-add')).toHaveText('Adding 1 of 3...')
  release()

  await expect(photos.locator('.photo-thumb')).toHaveCount(2)
  await expect(photos.locator('.flash--error')).toHaveText('only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed')
  await expect(photos.locator('.photo-add')).toHaveText('Add a photo')
  expect(await gridNames(page)).toEqual(['add-plate.png', 'add-purchase.png'])
  await expect(mainThumb(page).locator('img')).toHaveAttribute('data-original-name', 'add-plate.png')
  // The page updates in place: the picture shows it, and Add its photo is gone.
  await expect(page.locator('.equipment-picture').getByRole('img', { name: 'Photo Add Engine' })).toBeVisible()
  await expect(page.getByLabel('Add its photo', { exact: true })).toHaveCount(0)

  // Saved at once: a reload keeps them.
  await page.reload()
  await expect(photos.locator('.photo-thumb')).toHaveCount(2)

  // A later one is not made the main one, even with none.
  await page.request.delete(`${API}/equipments/${eq.id}/photo`)
  await page.reload()
  await photos.getByLabel('Add a photo').setInputFiles(png('add-later.png'))
  await expect(photos.locator('.photo-thumb')).toHaveCount(3)
  await expect(mainThumb(page)).toHaveCount(0)
  await expect(page.locator('.equipment-picture')).toContainText('⛵')
})

test('the grid shows its own photos first, in their order, the first 6 before All N photos', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Order Engine', icon: '⛵' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Photo Order Oil', months_interval: 6 })
  const up = await page.request.post(`${API}/tasks/${task.id}/files`, { multipart: { file: png('order-task.png') } })
  expect(up.ok(), await up.text()).toBeTruthy()
  const own = [1, 2, 3, 4, 5, 6].map(n => `order-own-${n}.png`)
  for (const name of own) await addOwnPhoto(page, eq.id, name)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const photos = photosPart(page)
  await expect(photos.locator('.photo-thumb')).toHaveCount(6)
  expect(await gridNames(page)).toEqual(own)
  await expect(mainThumb(page)).toHaveCount(1)

  await photos.getByRole('button', { name: 'All 7 photos' }).click()
  await expect(photos.locator('.photo-thumb')).toHaveCount(7)
  expect(await gridNames(page)).toEqual([...own, 'order-task.png'])
})

test('the viewer chooses the main photo and stops using it, the page updating in place', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Main Engine', icon: '⛵' })
  await addOwnPhoto(page, eq.id, 'main-first.png')
  await addOwnPhoto(page, eq.id, 'main-second.png')
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const viewer = page.locator('.photo-viewer')
  const picture = page.locator('.equipment-picture')

  let menu = await openPhotoMenu(page, 'main-second.png')
  await expect(menu.getByRole('menuitem')).toHaveText(['Use as main photo', 'Download', 'Delete photo'])
  await menu.getByRole('menuitem', { name: 'Use as main photo' }).click()
  await expect(page.getByRole('main').getByRole('status')).toContainText('Used as main photo.')
  await expect(mainThumb(page).locator('img')).toHaveAttribute('data-original-name', 'main-second.png')
  expect((await equipmentOf(page, eq.id)).photo?.original_name).toBe('main-second.png')

  // The viewer stays, and offers to stop using it.
  await viewer.getByRole('button', { name: 'More actions for main-second.png' }).click()
  menu = viewer.getByRole('menu')
  await expect(menu.getByRole('menuitem')).toHaveText(['Stop using as main photo', 'Download', 'Delete photo'])
  await menu.getByRole('menuitem', { name: 'Stop using as main photo' }).click()
  await expect(mainThumb(page)).toHaveCount(0)
  await expect(picture).toContainText('⛵')
  await expect(picture.getByRole('img')).toHaveCount(0)
  // Nothing is deleted.
  await expect(photosPart(page).locator('.photo-thumb')).toHaveCount(2)
  await expect(viewer).toBeVisible()
})

test('the viewer copies a task\'s photo as the main photo: the copy shows alone, says the task, and outlives the original', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Viewer Engine', icon: '⛵' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Photo Viewer Oil', months_interval: 6 })
  const upload = await page.request.post(`${API}/tasks/${task.id}/files`, { multipart: { file: png('viewer-task.png') } })
  expect(upload.ok(), await upload.text()).toBeTruthy()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const photos = photosPart(page)
  // The thumbnail is a button, and its text says what the photo belongs to,
  // not its file name (doc/gui/design.md, "Accessibility").
  await expect(photos.locator('img[data-original-name="viewer-task.png"]'))
    .toHaveAttribute('alt', 'Photo 1 of Photo Viewer Engine')
  const menu = await openPhotoMenu(page, 'viewer-task.png')
  await expect(menu.getByRole('menuitem')).toHaveText(['Use as main photo', 'Download', 'Delete photo'])
  await menu.getByRole('menuitem', { name: 'Use as main photo' }).click()
  await expect(page.getByRole('main').getByRole('status')).toContainText('Used as main photo.')

  // The viewer follows the copy: the main photo, still saying the task's.
  const viewer = page.locator('.photo-viewer')
  await expect(viewer.getByRole('link', { name: 'Photo Viewer Oil', exact: true }))
    .toHaveAttribute('href', `/s/my-space/tasks/${task.id}`)
  await expect(viewer.locator('.photo-viewer__img')).toHaveAttribute('src', new RegExp(`/api/equipments/${eq.id}/photo/`))
  await viewer.getByRole('button', { name: 'More actions for viewer-task.png' }).click()
  await expect(viewer.getByRole('menu').getByRole('menuitem')).toHaveText(['Stop using as main photo', 'Download', 'Delete photo'])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)

  // The copy shows alone, not the original beside it.
  await expect(photos.locator('img[data-original-name="viewer-task.png"]')).toHaveCount(1)
  await expect(mainThumb(page).locator('img')).toHaveAttribute('data-original-name', 'viewer-task.png')
  await expect(page.locator('.equipment-picture').getByRole('img', { name: 'Photo Viewer Engine' })).toBeVisible()

  // Deleting the original later changes nothing: the copy stays.
  const files = await (await page.request.get(`${API}/tasks/${task.id}/files`)).json()
  const del = await page.request.delete(`${API}/tasks/${task.id}/files/${files[0].name}`)
  expect(del.ok(), await del.text()).toBeTruthy()
  await page.reload()
  await expect(page.locator('.equipment-picture').getByRole('img', { name: 'Photo Viewer Engine' })).toBeVisible()
  expect((await equipmentOf(page, eq.id)).photo).toBeTruthy()
})

test('deleting the main photo says the next one takes over, only when it will', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Takeover Engine', icon: '⛵' })
  await addOwnPhoto(page, eq.id, 'takeover-first.png')
  await addOwnPhoto(page, eq.id, 'takeover-second.png')
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const viewer = page.locator('.photo-viewer')
  const confirm = page.getByRole('dialog', { name: 'Delete photo' })

  // Not the main one: the plain question.
  let menu = await openPhotoMenu(page, 'takeover-second.png')
  await menu.getByRole('menuitem', { name: 'Delete photo' }).click()
  await expect(confirm).toContainText('Delete this photo? This can\'t be undone.')
  await confirm.getByRole('button', { name: 'Keep it' }).click()
  await viewer.getByRole('button', { name: 'Close' }).click()
  await expect(viewer).toHaveCount(0)

  menu = await openPhotoMenu(page, 'takeover-first.png')
  await menu.getByRole('menuitem', { name: 'Delete photo' }).click()
  await expect(confirm).toContainText('Delete this photo? The next one becomes the main photo. This can\'t be undone.')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(viewer).toHaveCount(0)
  await expect(mainThumb(page).locator('img')).toHaveAttribute('data-original-name', 'takeover-second.png')
  expect((await equipmentOf(page, eq.id)).photo?.original_name).toBe('takeover-second.png')

  // The last one of its own: nothing takes over.
  menu = await openPhotoMenu(page, 'takeover-second.png')
  await menu.getByRole('menuitem', { name: 'Delete photo' }).click()
  await expect(confirm).toContainText('Delete this photo? This can\'t be undone.')
})

test('the viewer\'s Delete photo removes the photo from where it comes from, after the confirmation', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Delete Engine', icon: '⛵' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Photo Delete Oil', months_interval: 6 })
  for (const name of ['delete-task-a.png', 'delete-task-b.png']) {
    const up = await page.request.post(`${API}/tasks/${task.id}/files`, {
      multipart: { file: { name, mimeType: 'image/png', buffer: PNG } },
    })
    expect(up.ok(), await up.text()).toBeTruthy()
  }
  const put = await page.request.put(`${API}/equipments/${eq.id}/photo`, {
    multipart: { file: { name: 'delete-own.png', mimeType: 'image/png', buffer: PNG } },
  })
  expect(put.ok(), await put.text()).toBeTruthy()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const photos = photosPart(page)
  await expect(photos.locator('.photo-thumb')).toHaveCount(3)

  // The equipment's own photo is its main one here: it offers to stop being it.
  await photos.locator('.photo-thumb__button:has([data-original-name="delete-own.png"])').click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for delete-own.png' }).click()
  await expect(viewer.getByRole('menu').getByRole('menuitem')).toHaveText(['Stop using as main photo', 'Download', 'Delete photo'])
  // Escape closes the menu first; the viewer stays.
  await page.keyboard.press('Escape')
  await expect(viewer.getByRole('menu')).toHaveCount(0)
  await viewer.getByRole('button', { name: 'Close' }).click()
  await expect(viewer).toHaveCount(0)

  // Delete photo on a task's photo: the confirmation, then it goes from the task.
  await photos.locator('.photo-thumb__button:has([data-original-name="delete-task-a.png"])').click()
  await viewer.getByRole('button', { name: 'More actions for delete-task-a.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()
  const confirm = page.locator('.photo-confirm')
  await expect(confirm).toContainText('Delete this photo? This can\'t be undone.')
  // The preview's text says what the photo belongs to, not its file name.
  await expect(confirm.locator('img')).toHaveAttribute('alt', /^Photo \d+ of Photo Delete Engine$/)
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(viewer).toHaveCount(0)
  await expect(photos.locator('img[data-original-name="delete-task-a.png"]')).toHaveCount(0)
  await expect(photos.locator('.photo-thumb')).toHaveCount(2)
  const files = await (await page.request.get(`${API}/tasks/${task.id}/files`)).json()
  expect(files.map((f: { original_name: string }) => f.original_name)).toEqual(['delete-task-b.png'])

  // Delete photo on the equipment's own photo removes it: the emoji returns.
  await photos.locator('.photo-thumb__button:has([data-original-name="delete-own.png"])').click()
  await viewer.getByRole('button', { name: 'More actions for delete-own.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()
  await page.locator('.photo-confirm').getByRole('button', { name: 'Delete' }).click()
  await expect(viewer).toHaveCount(0)
  const equipment = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(equipment.photo).toBeFalsy()
  await expect(page.locator('.equipment-picture')).toContainText('⛵')
  await expect(page.getByText('Add its photo', { exact: true })).toBeVisible()
})

test('the delete confirmation is the shared dialog over the viewer, and Back closes both', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Confirm Engine', icon: '⛵' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Photo Confirm Oil', months_interval: 6 })
  const up = await page.request.post(`${API}/tasks/${task.id}/files`, {
    multipart: { file: { name: 'confirm-task.png', mimeType: 'image/png', buffer: PNG } },
  })
  expect(up.ok(), await up.text()).toBeTruthy()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await photosPart(page).locator('.photo-thumb__button:has([data-original-name="confirm-task.png"])').click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for confirm-task.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()

  // The shared confirm (doc/gui/design.md, "Common parts"): a dialog that takes
  // the focus, over the viewer — not behind it, where Delete is unusable.
  const confirm = page.getByRole('dialog', { name: 'Delete photo' })
  await expect(confirm).toBeVisible()
  await expect(confirm).toContainText('Delete this photo? This can\'t be undone.')
  await expect(confirm.getByRole('button', { name: 'Keep it' })).toBeFocused()
  await confirm.getByRole('button', { name: 'Keep it' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(viewer).toBeVisible()

  // Back pops the viewer's history entry: the confirm must not stay open over a closed viewer.
  await viewer.getByRole('button', { name: 'More actions for confirm-task.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()
  await expect(confirm).toBeVisible()
  await page.evaluate(() => window.history.back())
  await expect(viewer).toHaveCount(0)
  await expect(confirm).toHaveCount(0)
})

test('a failed delete shows its reason in the confirmation, which stays open', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Fail Engine', icon: '⛵' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Photo Fail Oil', months_interval: 6 })
  const up = await page.request.post(`${API}/tasks/${task.id}/files`, {
    multipart: { file: { name: 'fail-task.png', mimeType: 'image/png', buffer: PNG } },
  })
  expect(up.ok(), await up.text()).toBeTruthy()

  // The delete refuses.
  await page.route(`**/api/tasks/${task.id}/files/*`, route =>
    route.request().method() === 'DELETE'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'disk is full' }) })
      : route.fallback())
  expectErrors(failedRequest(new RegExp(`^/api/tasks/${task.id}/files/`), 500))

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await photosPart(page).locator('.photo-thumb__button:has([data-original-name="fail-task.png"])').click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for fail-task.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()

  const confirm = page.getByRole('dialog', { name: 'Delete photo' })
  await confirm.getByRole('button', { name: 'Delete' }).click()
  // The reason shows in the confirmation, which stays open over the viewer —
  // not in the page behind the overlays, where nobody sees it.
  await expect(confirm.locator('.flash--error')).toHaveText('Failed to delete photo')
  await expect(confirm).toBeVisible()
  await expect(viewer).toBeVisible()

  // Keeping closes the confirmation; the photo is still in the grid.
  await confirm.getByRole('button', { name: 'Keep it' }).click()
  await expect(confirm).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(photosPart(page).locator('img[data-original-name="fail-task.png"]')).toBeVisible()
})

test('a photo missing on the server is deleted from its ⋯ menu', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Missing Engine', icon: '⛵' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Photo Missing Oil', months_interval: 6 })
  // The list is stubbed: the backend cannot be told to lose a file from the browser.
  const missing = {
    name: 'gone.png', original_name: 'gone.png', size: 0, mime_type: 'image/png',
    uploaded_at: '2026-11-01T10:00:00Z', url: `/api/tasks/${task.id}/files/gone.png`, missing: true,
    source: { type: 'task', id: task.id, name: 'Photo Missing Oil' },
  }
  let deleted = false
  await page.route(`**/api/equipments/${eq.id}/photos`, route =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: deleted ? [] : [missing] })
      : route.fallback())
  await page.route(`**/api/tasks/${task.id}/files/gone.png`, route => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    deleted = true
    return route.fulfill({ status: 204 })
  })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const photos = photosPart(page)
  const thumb = photos.locator('.photo-thumb')
  await expect(thumb).toHaveCount(1)
  await expect(thumb).toContainText('Photo missing on the server')
  await expect(thumb.getByRole('img')).toHaveCount(0)
  // It opens nothing full-screen, but its ⋯ deletes it (doc/gui/photos.md, "Photo grid").
  await thumb.locator('.photo-thumb__missing').click()
  await expect(page.locator('.photo-viewer')).toHaveCount(0)
  await thumb.getByRole('button', { name: 'More actions for gone.png' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  const confirm = page.getByRole('dialog', { name: 'Delete photo' })
  await expect(confirm).toContainText('Photo missing on the server')
  await expect(confirm.getByRole('img')).toHaveCount(0)
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(photos).toContainText('No photos yet.')
})

test('the viewer says where each photo comes from: a task\'s photo opens its task page, a past work\'s its page, the equipment\'s own reads as plain text', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Source Engine', icon: '⛵' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Photo Source Oil', months_interval: 6 })
  const done = new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString().slice(0, 10)
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: done })
  for (const [url, name] of [
    [`${API}/tasks/${task.id}/files`, 'source-task.png'],
    [`${API}/interventions/${inv.id}/files`, 'source-done.png'],
  ] as const) {
    const up = await page.request.post(url, { multipart: { file: { name, mimeType: 'image/png', buffer: PNG } } })
    expect(up.ok(), await up.text()).toBeTruthy()
  }
  const put = await page.request.put(`${API}/equipments/${eq.id}/photo`, {
    multipart: { file: { name: 'source-own.png', mimeType: 'image/png', buffer: PNG } },
  })
  expect(put.ok(), await put.text()).toBeTruthy()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const photos = photosPart(page)
  const viewer = page.locator('.photo-viewer')

  // A task's photo reads the task's name and opens the task's page.
  await photos.locator('.photo-thumb__button:has([data-original-name="source-task.png"])').click()
  await expect(viewer.getByRole('link', { name: 'Photo Source Oil', exact: true }))
    .toHaveAttribute('href', `/s/my-space/tasks/${task.id}`)
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)

  // A past work's photo reads "Photo Source Oil, 15 Nov" and opens its past-work page (#324).
  await photos.locator('.photo-thumb__button:has([data-original-name="source-done.png"])').click()
  const doneText = `Photo Source Oil, ${pastDateText(done)}`
  await expect(viewer.locator('.photo-viewer__source')).toHaveText(doneText)
  await expect(viewer.getByRole('link', { name: doneText, exact: true }))
    .toHaveAttribute('href', `/s/my-space/history/${inv.id}`)
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)

  // The equipment's own photo reads the equipment's name as plain text: the
  // page it would open is the one already open.
  await photos.locator('.photo-thumb__button:has([data-original-name="source-own.png"])').click()
  await expect(viewer.locator('.photo-viewer__source')).toHaveText('Photo Source Engine')
  await expect(viewer.locator('a.photo-viewer__source')).toHaveCount(0)
})
