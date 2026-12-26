import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: the number of photos on a job's picture in the rows of
 * past work (doc/gui/photos.md, "Where they show") — Done N times on the task
 * page, Done before on the equipment page and History, which stay identical:
 * a pill over the bottom right corner of the 52 px picture from 2 photos up,
 * nothing at 1 photo or none, and the row's name says "2 photos" for screen
 * readers, not a bare "2". Issue: #361, answer 4.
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

test('a History row shows the photo count from 2 photos up, and nothing below', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'PC History Boat' })
  const two = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'PC Two Photos', months_interval: 12 })
  const one = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'PC One Photo', months_interval: 12 })
  const none = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'PC No Photo', months_interval: 12 })
  const invTwo = await apiPost(page, '/spaces/my-space/interventions', { task_id: two.id, date: '2026-02-03' })
  const invOne = await apiPost(page, '/spaces/my-space/interventions', { task_id: one.id, date: '2026-02-04' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: none.id, date: '2026-02-05' })
  await uploadPhoto(page, invTwo.id, 'pc-two-a.png')
  await uploadPhoto(page, invTwo.id, 'pc-two-b.png')
  await uploadPhoto(page, invOne.id, 'pc-one.png')

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)

  // 2 photos: the pill over the picture's bottom right corner, the number
  // alone, and the row's name says "2 photos" for screen readers.
  const twoRow = page.locator('.history-item').filter({ hasText: 'PC Two Photos' })
  const pill = twoRow.getByRole('img', { name: '2 photos' })
  await expect(pill).toBeVisible()
  await expect(pill).toHaveText('2')
  await expect(twoRow).toHaveAccessibleName(/2 photos/)

  // 1 photo or none: no pill.
  await expect(page.locator('.history-item').filter({ hasText: 'PC One Photo' }).locator('.photo-count')).toHaveCount(0)
  await expect(page.locator('.history-item').filter({ hasText: 'PC No Photo' }).locator('.photo-count')).toHaveCount(0)

  await deleteEquipments(page, [eq.id])
})

test('a Done before row shows the photo count from 2 photos up', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'PC Done Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'PC Done Oil', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })
  await uploadPhoto(page, inv.id, 'pc-done-a.png')
  await uploadPhoto(page, inv.id, 'pc-done-b.png')

  await page.goto(`/s/my-space/equipments/${eq.id}`)

  const row = page.locator('.history-item').filter({ hasText: 'PC Done Oil' })
  const pill = row.getByRole('img', { name: '2 photos' })
  await expect(pill).toBeVisible()
  await expect(pill).toHaveText('2')
  await expect(row).toHaveAccessibleName(/2 photos/)

  await deleteEquipments(page, [eq.id])
})

test('a Done N times row on the task page shows the photo count from 2 photos up, and nothing at 1', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'PC Task Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'PC Task Oil', months_interval: 12 })
  const invTwo = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })
  const invOne = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-15' })
  await uploadPhoto(page, invTwo.id, 'pc-task-a.png')
  await uploadPhoto(page, invTwo.id, 'pc-task-b.png')
  await uploadPhoto(page, invOne.id, 'pc-task-one.png')

  await page.goto(`/s/my-space/tasks/${task.id}`)

  const twoRow = page.locator('.done-row').filter({ hasText: '3 Feb' })
  const pill = twoRow.getByRole('img', { name: '2 photos' })
  await expect(pill).toBeVisible()
  await expect(pill).toHaveText('2')
  await expect(twoRow).toHaveAccessibleName(/2 photos/)

  await expect(page.locator('.done-row').filter({ hasText: '15 Jan' }).locator('.photo-count')).toHaveCount(0)

  await deleteEquipments(page, [eq.id])
})
