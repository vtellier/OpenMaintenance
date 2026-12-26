import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: "Arrange" beside the title Photos of the equipment page
 * (doc/gui/photos.md, "Order of the photos"): the form "Arrange the photos",
 * moving with Move up, Move down, the arrow keys on the handle and by
 * dragging, Save, the refusal when the photos have changed, and closing with
 * changes.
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

/** An equipment with these photos of its own, the first its main one, at its page. */
async function equipmentPage(page: Page, name: string, own: string[]) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name, icon: '⛵' })
  for (const photo of own) await upload(page, `${API}/equipments/${eq.id}/photos`, photo)
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  return eq
}

const photosPart = (page: Page) =>
  page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Photos', level: 2 }) })

const arrangeButton = (page: Page) => photosPart(page).getByRole('button', { name: 'Arrange', exact: true })

const form = (page: Page) => page.getByRole('dialog', { name: 'Arrange the photos' })

/** The names of the form's rows, in their order. */
const rows = (page: Page) => form(page).locator('.arrange-row__name').allTextContents()

const gridNames = (page: Page) =>
  photosPart(page).locator('.photo-thumb__img').evaluateAll(imgs => imgs.map(i => i.getAttribute('data-original-name')))

const storedNames = async (page: Page, id: number) => {
  const photos = await (await page.request.get(`${API}/equipments/${id}/photos`)).json()
  return photos.map((p: { original_name: string }) => p.original_name)
}

test('Arrange is offered from 2 photos of its own, jobs\' photos not counting', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Arrange Offer Engine', icon: '⛵' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Arrange Offer Oil', months_interval: 6 })
  await upload(page, `${API}/tasks/${task.id}/files`, 'offer-task.png')
  await upload(page, `${API}/equipments/${eq.id}/photos`, 'offer-1.png')
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(photosPart(page).locator('.photo-thumb')).toHaveCount(2)
  await expect(arrangeButton(page)).toHaveCount(0)

  // Adding the second one of its own brings the button.
  await photosPart(page).getByLabel('Add a photo').setInputFiles(png('offer-2.png'))
  await expect(arrangeButton(page)).toBeVisible()
})

test('Move up, Move down and the arrow keys order the photos, and Save keeps the order', async ({ page }) => {
  const eq = await equipmentPage(page, 'Arrange Move Engine', ['move-1.png', 'move-2.png', 'move-3.png'])
  await arrangeButton(page).click()
  expect(await rows(page)).toEqual(['move-1.png', 'move-2.png', 'move-3.png'])
  const button = (name: string) => form(page).getByRole('button', { name, exact: true })
  await expect(button('Move move-1.png up')).toBeDisabled()
  await expect(button('Move move-3.png down')).toBeDisabled()

  await button('Move move-3.png up').click()
  expect(await rows(page)).toEqual(['move-1.png', 'move-3.png', 'move-2.png'])
  await expect(button('Move move-3.png up')).toBeFocused()

  await button('Move move-1.png down').click()
  expect(await rows(page)).toEqual(['move-3.png', 'move-1.png', 'move-2.png'])

  await button('Move move-2.png').focus()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  expect(await rows(page)).toEqual(['move-2.png', 'move-3.png', 'move-1.png'])
  await expect(button('Move move-2.png')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  expect(await rows(page)).toEqual(['move-3.png', 'move-2.png', 'move-1.png'])

  // Nothing is stored before Save.
  expect(await storedNames(page, eq.id)).toEqual(['move-1.png', 'move-2.png', 'move-3.png'])
  await button('Save').click()
  await expect(form(page)).toHaveCount(0)
  await expect.poll(() => gridNames(page)).toEqual(['move-3.png', 'move-2.png', 'move-1.png'])
  expect(await storedNames(page, eq.id)).toEqual(['move-3.png', 'move-2.png', 'move-1.png'])
  // The order does not choose the main photo.
  await expect(photosPart(page).locator('.photo-thumb').filter({ hasText: 'Main' }).getByRole('img'))
    .toHaveAttribute('data-original-name', 'move-1.png')
})

test('dragging the handle moves a photo', async ({ page }) => {
  await equipmentPage(page, 'Arrange Drag Engine', ['drag-1.png', 'drag-2.png', 'drag-3.png'])
  await arrangeButton(page).click()

  const handle = form(page).getByRole('button', { name: 'Move drag-3.png', exact: true })
  const target = form(page).getByRole('button', { name: 'Move drag-1.png', exact: true })
  const from = (await handle.boundingBox())!
  const to = (await target.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + 2, { steps: 5 })
  await page.mouse.up()

  await expect.poll(() => rows(page)).toEqual(['drag-3.png', 'drag-1.png', 'drag-2.png'])
  await expect(handle).toBeFocused()
})

test('Save is refused when the photos have changed, the form staying open; closing with changes asks first', async ({ page, expectErrors }) => {
  const eq = await equipmentPage(page, 'Arrange Stale Engine', ['stale-1.png', 'stale-2.png'])
  await arrangeButton(page).click()
  await form(page).getByRole('button', { name: 'Move stale-2.png up', exact: true }).click()

  await upload(page, `${API}/equipments/${eq.id}/photos`, 'stale-3.png')
  expectErrors(failedRequest(`/api/equipments/${eq.id}/photos/order`, 409))
  await form(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form(page).locator('.flash--error')).toHaveText('The photos have changed. Close and try again.')
  expect(await rows(page)).toEqual(['stale-2.png', 'stale-1.png'])
  expect(await storedNames(page, eq.id)).toEqual(['stale-1.png', 'stale-2.png', 'stale-3.png'])

  // What was not saved still counts as a change.
  await form(page).getByRole('button', { name: 'Cancel' }).click()
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(form(page)).toHaveCount(0)

  // Trying again shows the photos there are now.
  await arrangeButton(page).click()
  expect(await rows(page)).toEqual(['stale-1.png', 'stale-2.png', 'stale-3.png'])
  // Without a change, it closes without asking.
  await page.keyboard.press('Escape')
  await expect(form(page)).toHaveCount(0)
})

// The connection is lost: the save fails, and so does the reload after it.
async function loseConnection(page: Page, id: number) {
  await page.route(new RegExp(`/api/equipments/${id}(/|$)`), route => route.abort())
}

test('Save that fails with the connection lost keeps the form, its reason and the arranged order', async ({ page, expectErrors }) => {
  const eq = await equipmentPage(page, 'Arrange Offline Engine', ['offline-1.png', 'offline-2.png'])
  await arrangeButton(page).click()
  await form(page).getByRole('button', { name: 'Move offline-2.png up', exact: true }).click()

  await loseConnection(page, eq.id)
  expectErrors(failedRequest(new RegExp(`/api/equipments/${eq.id}(/|$)`), 'net::ERR_FAILED'))
  const reloaded = page.waitForEvent('requestfailed', r => r.url().endsWith(`/api/equipments/${eq.id}`))
  await form(page).getByRole('button', { name: 'Save', exact: true }).click()
  await reloaded

  await expect(form(page).locator('.flash--error')).toHaveText('Failed to save the order')
  expect(await rows(page)).toEqual(['offline-2.png', 'offline-1.png'])
  await expect(form(page).getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
})

test('dragging a photo to the edge of the screen in a form that does not scroll leaves the page behind where it was', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 })
  await equipmentPage(page, 'Arrange Scroll Engine', ['scroll-1.png', 'scroll-2.png'])
  await arrangeButton(page).click()
  const handle = form(page).getByRole('button', { name: 'Move scroll-2.png', exact: true })
  const from = (await handle.boundingBox())!
  const before = await page.evaluate(() => window.scrollY)
  expect(before).toBeGreaterThan(0)

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, 5, { steps: 5 })
  // The list scrolls on each frame the pointer is near an edge.
  await page.evaluate(() => new Promise<void>(done => {
    let frames = 0
    requestAnimationFrame(function next() { if (++frames < 10) requestAnimationFrame(next); else done() })
  }))
  await page.mouse.up()

  expect(await page.evaluate(() => window.scrollY)).toBe(before)
})

test('the handle and the move buttons are at least 44 px, with no sideways scroll on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await equipmentPage(page, 'Arrange Size Engine', ['size-1.png', 'IMG_20261226_163012_a_long_name.png'])
  await arrangeButton(page).click()
  const controls = form(page).locator('.arrange-row button')
  await expect(controls).toHaveCount(6)
  for (const control of await controls.all()) {
    const box = await control.boundingBox()
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeGreaterThanOrEqual(44)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})
