import { API, apiPost, expect, test } from '../fixtures'
import { holdNextGet, markHandled, releaseAndWait } from '../held-reload'

/**
 * Bug: on History, in the intervention photos, on the Dashboard and on the
 * Equipments list, two reloads can overlap, and the older one's response
 * could land last and show stale data: a deleted intervention or photo came
 * back, a task just done or set aside came back due, a new equipment was
 * missing. Only the latest reload may set what the page shows (as on
 * Equipment detail, #196).
 * Issue: #214
 * Fixed in: 89d525c
 *
 * The Equipments-list test was removed in #322: saving a new equipment now
 * opens its page, so while a reload is in flight (the list hidden behind
 * "Loading equipment...") no second list mutation is reachable any more —
 * the header's Add navigates away. The race it pinned can no longer happen;
 * the latest-reload guard stays in EquipmentsPage.
 *
 * The History test was removed in #324: a row carries no Edit or Del (they
 * live on the past-work page), and "+ Log work" is now a link to the Log
 * work screen, so nothing on History saves any more — a reload there runs
 * only on mount and no second mutation can overlap it. The race it pinned
 * can no longer happen; the latest-reload guard stays in HistoryPage. The
 * photos race is pinned on the past-work page the row opens.
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('Photos: a photo deleted while an older reload is still loading does not come back when that reload lands', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Latest Reload Photo Winch' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Latest Reload Photo Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })
  for (const name of ['latest-reload-x.png', 'latest-reload-y.png']) {
    const upload = await page.request.post(`${API}/interventions/${inv.id}/files`, {
      multipart: { file: { name, mimeType: 'image/png', buffer: PNG } },
    })
    expect(upload.ok(), await upload.text()).toBeTruthy()
  }
  const filesPath = `/api/interventions/${inv.id}/files`
  await markHandled(page, filesPath)

  // The photos live on the past-work page since #324 slice 3.
  await page.goto(`/s/my-space/history/${inv.id}`)
  const photos = page.locator('.photo-section')
  const photoX = photos.locator('.photo-thumb__img[data-original-name="latest-reload-x.png"]')
  const photoY = photos.locator('.photo-thumb__img[data-original-name="latest-reload-y.png"]')
  await expect(photoX).toBeVisible()
  await expect(photoY).toBeVisible()

  // Delete x: the reload after it gets y, held back.
  const hold = await holdNextGet(page, `**${filesPath}`)
  const confirm = page.locator('.photo-confirm')
  await photos.locator('.photo-thumb__button:has([data-original-name="latest-reload-x.png"])').click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for latest-reload-x.png' }).click()
  await page.getByRole('menuitem', { name: 'Delete photo' }).click()
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toHaveCount(0)
  await hold.answered

  // Delete y: its reload lands first and shows no photo.
  await photos.locator('.photo-thumb__button:has([data-original-name="latest-reload-y.png"])').click()
  await viewer.getByRole('button', { name: 'More actions for latest-reload-y.png' }).click()
  await page.getByRole('menuitem', { name: 'Delete photo' }).click()
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(photos.getByText('No photos yet.')).toBeVisible()

  // x's reload lands last, with y in it: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(photos.getByText('No photos yet.')).toBeVisible()
  await expect(photoY).toHaveCount(0)
})

test('Dashboard: a task set aside while an older reload is still loading does not come back when that reload lands', async ({ page }) => {
  // Two overdue tasks old enough to hold Do next's first two card slots when
  // this file runs (the run shares one database and files run alphabetically).
  const names: string[] = []
  for (const [label, doneDate] of [['Alpha', '2011-01-01'], ['Beta', '2011-06-01']] as const) {
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: `Latest Reload Dash ${label}` })
    const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `Latest Reload Dash ${label} Task`, months_interval: 1 })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: doneDate })
    names.push(`Latest Reload Dash ${label} Task`)
  }
  await markHandled(page, '/api/spaces/my-space/tasks')

  await page.goto('/')
  const alpha = page.locator('.do-next__grid .card').filter({ hasText: names[0] })
  const beta = page.locator('.do-next__grid .card').filter({ hasText: names[1] })
  await expect(alpha).toBeVisible()
  await expect(beta).toBeVisible()

  // Set Alpha aside: the reload after the save lacks Alpha but has Beta, held back.
  const hold = await holdNextGet(page, '**/api/spaces/my-space/tasks*')
  const dialog = page.getByRole('dialog')
  await alpha.getByRole('button', { name: 'Set aside' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await hold.answered

  // Set Beta aside: its reload lands first and lacks both.
  await beta.getByRole('button', { name: 'Set aside' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(alpha).toHaveCount(0)
  await expect(beta).toHaveCount(0)

  // Alpha's reload lands last, with Beta still due: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(alpha).toHaveCount(0)
  await expect(beta).toHaveCount(0)
})
