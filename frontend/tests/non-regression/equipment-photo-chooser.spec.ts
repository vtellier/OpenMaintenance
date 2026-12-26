import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Locator, Page } from '../fixtures'

/**
 * Flow, not a bug: the chooser "Choose the main photo" (doc/gui/photos.md,
 * "The chooser"), opened by Add its photo on the equipment page and in the edit
 * form, and by Change there. Without a photo to choose from, both open the file
 * picker at once, which equipment-photo.spec.ts pins.
 * Issue: #365
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const png = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG })

async function upload(page: Page, url: string, name: string) {
  const up = await page.request.post(url, { multipart: { file: png(name) } })
  expect(up.ok(), await up.text()).toBeTruthy()
}

/**
 * An equipment with two photos of its own, neither of them its main one, and
 * one of a task.
 */
async function equipmentWithPhotos(page: Page, prefix: string) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: `${prefix} Engine`, icon: '⛵' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${prefix} Oil`, months_interval: 6 })
  await upload(page, `${API}/tasks/${task.id}/files`, `${prefix}-task.png`)
  await upload(page, `${API}/equipments/${eq.id}/photos`, `${prefix}-own-1.png`)
  await upload(page, `${API}/equipments/${eq.id}/photos`, `${prefix}-own-2.png`)
  const stop = await page.request.delete(`${API}/equipments/${eq.id}/photo`)
  expect(stop.ok(), await stop.text()).toBeTruthy()
  return { eq, task }
}

const equipmentOf = async (page: Page, id: number) => (await page.request.get(`${API}/equipments/${id}`)).json()

const chooserOf = (page: Page) => page.getByRole('dialog', { name: 'Choose the main photo' })

/** The names of the photos the chooser offers, in the order shown. */
const offered = (page: Page) =>
  chooserOf(page).locator('.photo-thumb__img').evaluateAll(imgs => imgs.map(i => i.getAttribute('data-original-name')))

const choice = (page: Page, name: string) => chooserOf(page).locator(`.photo-thumb__button:has([data-original-name="${name}"])`)

test('Add its photo on the page offers the grid\'s photos, and one tap makes one the main photo', async ({ page }) => {
  const { eq } = await equipmentWithPhotos(page, 'chooser-page')
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const picture = page.locator('.equipment-picture')
  await expect(picture).toContainText('⛵')

  await page.getByRole('button', { name: 'Add its photo' }).click()
  await expect(chooserOf(page).getByLabel('Upload a new one')).toBeAttached()
  expect(await offered(page)).toEqual(['chooser-page-own-1.png', 'chooser-page-own-2.png', 'chooser-page-task.png'])

  await choice(page, 'chooser-page-own-2.png').click()
  await expect(chooserOf(page)).toHaveCount(0)
  await expect(picture.getByRole('img', { name: 'chooser-page Engine' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add its photo' })).toHaveCount(0)
  expect((await equipmentOf(page, eq.id)).photo?.original_name).toBe('chooser-page-own-2.png')
})

test('a job\'s photo chosen in the chooser is copied, and marked there as the main one', async ({ page }) => {
  const { eq } = await equipmentWithPhotos(page, 'chooser-job')
  await page.goto(`/s/my-space/equipments/${eq.id}`)

  await page.getByRole('button', { name: 'Add its photo' }).click()
  await choice(page, 'chooser-job-task.png').click()
  await expect(chooserOf(page)).toHaveCount(0)
  await expect(page.locator('.equipment-picture').getByRole('img', { name: 'chooser-job Engine' })).toBeVisible()
  expect((await equipmentOf(page, eq.id)).photo?.original_name).toBe('chooser-job-task.png')

  // The chooser now offers the copy in place of the job's photo, marked Main.
  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  await page.getByRole('button', { name: 'Change' }).click()
  await expect(choice(page, 'chooser-job-task.png')).toContainText('Main')
  expect(await offered(page)).toEqual(['chooser-job-own-1.png', 'chooser-job-own-2.png', 'chooser-job-task.png'])
})

test('Upload a new one adds the photo at the end as the main one; a refusal shows its reason and keeps the chooser open', async ({ page, expectErrors }) => {
  const { eq } = await equipmentWithPhotos(page, 'chooser-upload')
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'Add its photo' }).click()
  const uploadNew = chooserOf(page).getByLabel('Upload a new one')
  await uploadNew.focus()
  await expect(uploadNew).toBeFocused()

  expectErrors(failedRequest(`/api/equipments/${eq.id}/photo`, 415))
  await uploadNew.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') })
  await expect(chooserOf(page).locator('.flash--error')).toHaveText('only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed')

  // The same input takes another file: the upload is held, to see that the
  // dialog cannot be closed meanwhile.
  let release: () => void = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(`**/api/equipments/${eq.id}/photo`, async route => {
    if (route.request().method() === 'PUT') await gate
    return route.fallback()
  })
  await uploadNew.setInputFiles(png('chooser-upload-new.png'))
  await expect(chooserOf(page).getByText('Adding...')).toBeVisible()
  await expect(chooserOf(page).getByRole('button', { name: 'Cancel' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(chooserOf(page)).toBeVisible()
  release()

  await expect(chooserOf(page)).toHaveCount(0)
  await expect(page.locator('.equipment-picture').getByRole('img', { name: 'chooser-upload Engine' })).toBeVisible()
  expect((await equipmentOf(page, eq.id)).photo?.original_name).toBe('chooser-upload-new.png')
  const photos = await (await page.request.get(`${API}/equipments/${eq.id}/photos`)).json()
  expect(photos.map((p: { original_name: string }) => p.original_name))
    .toEqual(['chooser-upload-own-1.png', 'chooser-upload-own-2.png', 'chooser-upload-new.png', 'chooser-upload-task.png'])
})

test('Change and Add its photo in the edit form open the chooser, each choice saved at once', async ({ page }) => {
  const { eq } = await equipmentWithPhotos(page, 'chooser-edit')
  const put = await page.request.put(`${API}/equipments/${eq.id}/photo`, { multipart: { file: png('chooser-edit-main.png') } })
  expect(put.ok(), await put.text()).toBeTruthy()
  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  const field = page.locator('.form-field').filter({ has: page.getByText('Main photo', { exact: true }) })
  await expect(field.getByRole('img', { name: 'chooser-edit-main.png' })).toBeVisible()

  // Change: the current main one is marked, and only it.
  await field.getByRole('button', { name: 'Change' }).click()
  await expect(choice(page, 'chooser-edit-main.png')).toContainText('Main')
  await expect(chooserOf(page).getByText('Main', { exact: true })).toHaveCount(1)
  await choice(page, 'chooser-edit-own-1.png').click()
  await expect(chooserOf(page)).toHaveCount(0)
  await expect(field.getByRole('img', { name: 'chooser-edit-own-1.png' })).toBeVisible()
  expect((await equipmentOf(page, eq.id)).photo?.original_name).toBe('chooser-edit-own-1.png')

  // Without a main photo, Add its photo opens it too, and nothing is marked.
  await field.getByRole('button', { name: 'Show the icon instead' }).click()
  await field.getByRole('button', { name: 'Add its photo' }).click()
  await expect(chooserOf(page).getByText('Main', { exact: true })).toHaveCount(0)
  await choice(page, 'chooser-edit-task.png').click()
  await expect(field.getByRole('img', { name: 'chooser-edit-task.png' })).toBeVisible()

  // Cancel changes nothing.
  await field.getByRole('button', { name: 'Change' }).click()
  await chooserOf(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(chooserOf(page)).toHaveCount(0)
  expect((await equipmentOf(page, eq.id)).photo?.original_name).toBe('chooser-edit-task.png')
})

test('with the connection lost, a failed choice and a failed upload show their reason and keep the page', async ({ page, expectErrors }) => {
  const { eq } = await equipmentWithPhotos(page, 'chooser-offline')
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'Add its photo' }).click()
  await expect(choice(page, 'chooser-offline-own-1.png')).toBeVisible()

  // The save fails, and so does the reload after it.
  const equipmentRoutes = new RegExp(`/api/equipments/${eq.id}(/|$)`)
  await page.route(equipmentRoutes, route => route.abort())
  expectErrors(failedRequest(equipmentRoutes, 'net::ERR_FAILED'))
  const reloadFailed = () => page.waitForEvent('requestfailed', r => r.url().endsWith(`/api/equipments/${eq.id}`))

  let reloaded = reloadFailed()
  await choice(page, 'chooser-offline-own-1.png').click()
  await reloaded
  await expect(chooserOf(page).locator('.flash--error')).toHaveText('Could not use the photo')
  await chooserOf(page).getByRole('button', { name: 'Cancel' }).click()

  reloaded = reloadFailed()
  await page.locator('.equipment-part').getByLabel('Add a photo').setInputFiles(png('chooser-offline-new.png'))
  await reloaded
  await expect(page.locator('#photos .flash--error')).toHaveText('Could not add the photo')
})

/** Presses the control as a keyboard user does. */
async function press(control: Locator, page: Page) {
  await control.focus()
  await page.keyboard.press('Enter')
}

test('when the button that opened the chooser is gone, the focus goes to what took its place', async ({ page }) => {
  const { eq } = await equipmentWithPhotos(page, 'chooser-focus')
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await press(page.getByRole('button', { name: 'Add its photo' }), page)
  await press(choice(page, 'chooser-focus-own-1.png'), page)
  await expect(chooserOf(page)).toHaveCount(0)
  // Add its photo is gone: the picture it added has the focus.
  await expect(page.locator('.equipment-picture')).toBeFocused()

  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  const field = page.locator('.form-field').filter({ has: page.getByText('Main photo', { exact: true }) })
  await press(field.getByRole('button', { name: 'Show the icon instead' }), page)
  const addIts = field.getByRole('button', { name: 'Add its photo' })
  await expect(addIts).toBeFocused()

  await page.keyboard.press('Enter')
  await press(choice(page, 'chooser-focus-own-2.png'), page)
  await expect(chooserOf(page)).toHaveCount(0)
  await expect(field.getByRole('button', { name: 'Change' })).toBeFocused()
})
