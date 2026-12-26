import { API, apiPost, expect, test } from '../fixtures'
import { scopeLists } from '../home-helpers'
import type { Page } from '../fixtures'

/**
 * Bug: photos are blurry — every screen asked the server for the 200 px
 * copy of a photo, where doc/file-storage.md, "Small copies of photos"
 * wants the 1000 px one on cards, photo grids and the top of the equipment
 * page, and the 200 px one to stay on rows and the edit form's thumbnail
 * (doc/gui/photos.md, "Photo grid"). The viewer and Download keep the
 * original. Issue: #356, slices 1 and 3.
 *
 * The run shares one database, wiped once per run, so the lists Home loads
 * are scoped to this spec's equipment, and the test deletes its equipment
 * when done: the overdue task it creates would otherwise hold one of Do
 * next's three card slots for the files that run after this one.
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/** Uploads one photo, and answers the File the server stored, with the address it is served under. */
async function uploadPhoto(page: Page, method: 'POST' | 'PUT', url: string, name: string): Promise<{ url: string }> {
  const res = await page.request.fetch(url, { method, multipart: { file: { name, mimeType: 'image/png', buffer: PNG } } })
  expect(res.ok(), `${method} ${url}: ${await res.text()}`).toBeTruthy()
  return res.json()
}

/** Deletes the test's equipments, tasks and interventions with them. */
async function deleteEquipments(page: Page, ids: number[]) {
  for (const id of ids) {
    const res = await page.request.delete(`${API}/equipments/${id}`)
    expect(res.ok(), `DELETE /equipments/${id}: ${await res.text()}`).toBeTruthy()
  }
}

test('cards, photo grids and the top of the equipment page load the medium copy, rows and the edit form the small one', async ({ page }) => {
  // An equipment with its photo, a task with its photo, and a past work with
  // its photo. The past work is old enough that the task is overdue, so Home
  // lists it in Do next.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Copy Size Engine', icon: '⛵' })
  const eqPhoto = await uploadPhoto(page, 'PUT', `${API}/equipments/${eq.id}/photo`, 'copy-eq.png')
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Copy Size Oil', months_interval: 1 })
  const taskPhoto = await uploadPhoto(page, 'POST', `${API}/tasks/${task.id}/files`, 'copy-task.png')
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '1970-01-01', comments: 'Copy size marker' })
  const invPhoto = await uploadPhoto(page, 'POST', `${API}/interventions/${inv.id}/files`, 'copy-inv.png')

  // Home: the Do next card loads the medium copy of the equipment's photo.
  // The run shares one database, so the lists Home loads are scoped to this
  // spec's equipment (tests/home-helpers.ts): no other spec's overdue task
  // can take the three card slots this task must hold.
  await scopeLists(page, [eq.id])
  await page.goto('/s/my-space/')
  const doNextCard = page.locator('.do-next__grid').locator('.card').filter({ hasText: 'Copy Size Oil' })
  await expect(doNextCard.getByRole('img')).toHaveAttribute('src', `${eqPhoto.url}?size=medium`)
  // The pages below read the shared lists whole again.
  await page.unroute(/\/api\/spaces\/[^/]+\/(equipments|tasks)(\?.*)?$/)

  // The Equipments list: the card loads the medium copy — the same card
  // Home's Equipment section renders.
  await page.goto('/s/my-space/equipments')
  const listCard = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Copy Size Engine', exact: true }) })
  await expect(listCard.getByRole('img')).toHaveAttribute('src', `${eqPhoto.url}?size=medium`)

  // The equipment page: the top picture and each photo of the grid load the
  // medium copy.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(page.locator('.equipment-picture').getByRole('img')).toHaveAttribute('src', `${eqPhoto.url}?size=medium`)
  for (const [name, url] of [['copy-eq.png', eqPhoto.url], ['copy-task.png', taskPhoto.url], ['copy-inv.png', invPhoto.url]] as const) {
    await expect(page.locator(`.photo-thumb__img[data-original-name="${name}"]`)).toHaveAttribute('src', `${url}?size=medium`)
  }

  // The equipment page's Done before row keeps the small copy, as a row does
  // (#356, slice 3).
  const doneRow = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Done before', level: 2 }) })
    .locator('.history-item').filter({ hasText: 'Copy Size Oil' })
  await expect(doneRow.locator('.history-item__photo')).toHaveAttribute('src', `${invPhoto.url}?size=small`)

  // The task page: the grid loads the medium copy.
  await page.goto(`/s/my-space/tasks/${task.id}`)
  await expect(page.locator('.photo-thumb__img[data-original-name="copy-task.png"]')).toHaveAttribute('src', `${taskPhoto.url}?size=medium`)

  // The past-work page: the grid loads the medium copy, and the viewer keeps
  // the original.
  await page.goto(`/s/my-space/history/${inv.id}`)
  await expect(page.locator('.photo-thumb__img[data-original-name="copy-inv.png"]')).toHaveAttribute('src', `${invPhoto.url}?size=medium`)
  await page.locator('.photo-thumb__button:has([data-original-name="copy-inv.png"])').click()
  await expect(page.locator('.photo-viewer__img')).toHaveAttribute('src', invPhoto.url)
  await page.keyboard.press('Escape')

  // The History page: the row keeps the small copy. The run shares one
  // database, so earlier specs may have filled the first 50 rows the page
  // shows: wait for the list to load, then ask for the rest when there are
  // more — count() does not wait and would miss the button on a page still
  // loading.
  await page.goto('/s/my-space/history')
  await expect(page.locator('.history-item').first()).toBeVisible()
  const more = page.getByRole('button', { name: 'Show more' })
  if (await more.isVisible()) await more.click()
  const row = page.locator('.history-item').filter({ hasText: 'Copy Size Oil' })
  await expect(row.locator('.history-item__photo')).toHaveAttribute('src', `${invPhoto.url}?size=small`)

  // The edit form: the thumbnail keeps the small copy.
  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  await expect(page.locator('.equipment-photo-field__thumb')).toHaveAttribute('src', `${eqPhoto.url}?size=small`)

  await deleteEquipments(page, [eq.id])
})
