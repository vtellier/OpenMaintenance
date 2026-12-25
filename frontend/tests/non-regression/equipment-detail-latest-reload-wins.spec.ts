import { API, apiPost, expect, test } from '../fixtures'
import { holdNextGet, markHandled, releaseAndWait } from '../held-reload'

/**
 * Bug: on the equipment page, two reloads can overlap, and the older one's
 * response could land last and bring back what the newer one had removed: a
 * deleted photo, or a deleted document, stayed on screen until the next page
 * load. Only the latest reload may set what the page shows. Since #322 a task
 * is edited and deleted on its own page, since #323 logging moves to the Log
 * work screen and since #356 slice 3 a job is edited and deleted on its
 * past-work page, so the race is pinned here with the photos of the grid,
 * which still change on this page (delete), and with the documents.
 * Issue: #196
 * Fixed in: 6ee1e1b
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('a photo deleted while an older reload is still loading does not come back when that reload lands', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Latest Reload Gearbox' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Latest Reload Alpha', months_interval: 12 })
  for (const name of ['latest-reload-a.png', 'latest-reload-b.png']) {
    const upload = await page.request.post(`${API}/tasks/${task.id}/files`, {
      multipart: { file: { name, mimeType: 'image/png', buffer: PNG } },
    })
    expect(upload.ok(), await upload.text()).toBeTruthy()
  }
  const photosPath = `/api/equipments/${eq.id}/photos`
  await markHandled(page, photosPath)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const photoA = page.locator(`.photo-thumb__button:has([data-original-name="latest-reload-a.png"])`)
  const photoB = page.locator(`.photo-thumb__button:has([data-original-name="latest-reload-b.png"])`)
  await expect(photoA).toBeVisible()
  await expect(photoB).toBeVisible()

  // Delete A from the viewer: the reload after it gets the photos without A,
  // held back.
  const hold = await holdNextGet(page, `**${photosPath}`)
  await photoA.click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for latest-reload-a.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()
  const confirm = page.locator('.photo-confirm')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toBeHidden()
  await hold.answered
  await expect(viewer).toHaveCount(0)

  // Delete B: its reload lands first and shows no photo.
  await photoB.click()
  await viewer.getByRole('button', { name: 'More actions for latest-reload-b.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toBeHidden()
  await expect(page.getByText('No photos yet. Those you add to tasks and past work appear here too.')).toBeVisible()

  // A's reload lands last, with B still in it: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(page.getByText('No photos yet. Those you add to tasks and past work appear here too.')).toBeVisible()
  await expect(photoB).toHaveCount(0)
})

test('a document deleted while an older reload is still loading does not come back when that reload lands', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Latest Reload Liferaft' })
  for (const name of ['latest-reload-a.pdf', 'latest-reload-b.pdf']) {
    const upload = await page.request.post(`${API}/equipments/${eq.id}/files`, {
      multipart: { file: { name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 ' + name) } },
    })
    expect(upload.ok(), await upload.text()).toBeTruthy()
  }
  const filesPath = `/api/equipments/${eq.id}/files`
  await markHandled(page, filesPath)

  await page.goto(`/s/my-space/equipments/${eq.id}/documents`)
  const docA = page.locator('.doc-row').filter({ hasText: 'latest-reload-a.pdf' })
  const docB = page.locator('.doc-row').filter({ hasText: 'latest-reload-b.pdf' })
  await expect(docA).toBeVisible()
  await expect(docB).toBeVisible()

  // Delete A: the reload after it gets B, held back.
  const hold = await holdNextGet(page, `**${filesPath}`)
  const modal = page.getByRole('dialog', { name: 'Delete file' })
  await docA.getByRole('button', { name: 'More actions for latest-reload-a.pdf' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await modal.getByRole('button', { name: 'Delete' }).click()
  await expect(modal).toBeHidden()
  await hold.answered

  // Delete B: its reload lands first and shows no document.
  await docB.getByRole('button', { name: 'More actions for latest-reload-b.pdf' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await modal.getByRole('button', { name: 'Delete' }).click()
  await expect(modal).toBeHidden()
  await expect(page.getByText('No documents yet. Its manual is a good start.')).toBeVisible()

  // A's reload lands last, with B in it: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(page.getByText('No documents yet. Its manual is a good start.')).toBeVisible()
  await expect(docB).toHaveCount(0)
})
