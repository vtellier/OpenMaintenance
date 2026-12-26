import { API, apiPost, expect, test } from '../fixtures'
import type { Locator, Page } from '../fixtures'

/**
 * Bug: the picture and the check tile of a History row and of an equipment's
 * Done before row were 40 px square, where the approved prototype and the
 * app's other list rows (ListRow, doc/gui/design.md, "Common parts") are
 * 52 px. Issue: #356.
 *
 * The run shares one database, wiped once per run, and every test deletes
 * its equipment when done: what it creates stays in the shared database
 * otherwise, and its task holds one of Do next's three card slots for the
 * files that run after this one once due.
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/** Uploads one photo to a past work, and checks the server stored it. */
async function uploadPhoto(page: Page, interventionId: number, name: string) {
  const res = await page.request.post(`${API}/interventions/${interventionId}/files`, {
    multipart: { file: { name, mimeType: 'image/png', buffer: PNG } },
  })
  expect(res.ok(), `POST photo: ${await res.text()}`).toBeTruthy()
}

/** Deletes the test's equipments, tasks and interventions with them. */
async function deleteEquipments(page: Page, ids: number[]) {
  for (const id of ids) {
    const res = await page.request.delete(`${API}/equipments/${id}`)
    expect(res.ok(), `DELETE /equipments/${id}: ${await res.text()}`).toBeTruthy()
  }
}

/** The row's picture tile is 52 px square, like the app's other list rows. */
async function expectTile52(row: Locator) {
  const thumb = row.locator('.history-item__thumb')
  await expect(thumb).toBeVisible()
  const box = await thumb.boundingBox()
  expect(box).not.toBeNull()
  expect(Math.round(box!.width)).toBe(52)
  expect(Math.round(box!.height)).toBe(52)
}

test('the check tile of a History row is 52 px square', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Tile 52 Engine' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Tile 52 Oil', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const row = page.locator('.history-item').filter({ hasText: 'Tile 52 Oil' })
  await expect(row.locator('.history-item__check')).toBeVisible()
  await expectTile52(row)

  await deleteEquipments(page, [eq.id])
})

test('the photo tile of a History row is 52 px square, the photo covering it', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Tile 52 Photo Engine' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Tile 52 Photo Oil', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })
  await uploadPhoto(page, inv.id, 'tile-52.png')

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const row = page.locator('.history-item').filter({ hasText: 'Tile 52 Photo Oil' })
  await expectTile52(row)
  const photo = row.locator('.history-item__photo')
  await expect(photo).toBeVisible()
  const box = await photo.boundingBox()
  expect(box).not.toBeNull()
  expect(Math.round(box!.width)).toBe(52)
  expect(Math.round(box!.height)).toBe(52)

  await deleteEquipments(page, [eq.id])
})

test('the tile of a Done before row is 52 px square', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Tile 52 Winch' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Tile 52 Grease', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const row = page.locator('.history-item').filter({ hasText: 'Tile 52 Grease' })
  await expectTile52(row)

  await deleteEquipments(page, [eq.id])
})
