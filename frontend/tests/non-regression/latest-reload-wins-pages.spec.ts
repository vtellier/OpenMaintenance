import { API, apiPost, expect, test } from '../fixtures'
import { holdNextGet, markHandled, releaseAndWait } from '../held-reload'

/**
 * Bug: on History, in the intervention photos, on the Dashboard and on the
 * Equipments list, two reloads can overlap, and the older one's response
 * could land last and show stale data: a deleted intervention or photo came
 * back, a task just done was due again, a new equipment was missing. Only the
 * latest reload may set what the page shows (as on Equipment detail, #196).
 * Since #324 slice 3 a History row carries no Edit or Del: the race on
 * History is pinned with its remaining change, the "+ Log work" save, and the
 * photos race on the past-work page the row opens.
 * Issue: #214
 * Fixed in: 89d525c
 *
 * The Equipments-list test was removed in #322: saving a new equipment now
 * opens its page, so while a reload is in flight (the list hidden behind
 * "Loading equipment...") no second list mutation is reachable any more —
 * the header's Add navigates away. The race it pinned can no longer happen;
 * the latest-reload guard stays in EquipmentsPage.
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('History: a job logged while an older reload is still loading is not missing when that reload lands', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Latest Reload History Pump' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Latest Reload History Service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-10', location: 'Alpha place' })
  await markHandled(page, '/api/spaces/my-space/interventions')

  await page.goto('/s/my-space/history')
  const alpha = page.locator('.history-item').filter({ hasText: 'Alpha place' })
  await expect(alpha).toBeVisible()

  // Log a first job: the reload after the save is held back, with the list as
  // the server held it then.
  const hold = await holdNextGet(page, '**/api/spaces/my-space/interventions')
  const modal = page.locator('.dialog')
  await page.getByRole('button', { name: '+ Log work' }).click()
  await modal.getByLabel('Equipment', { exact: true }).selectOption({ label: 'Latest Reload History Pump' })
  await modal.getByLabel('Task', { exact: true }).selectOption({ label: 'Latest Reload History Service' })
  await modal.getByPlaceholder('Optional notes').fill('Latest Reload first log')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toBeHidden()
  await hold.answered

  // Log a second job: its reload lands first and shows both logged jobs.
  await page.getByRole('button', { name: '+ Log work' }).click()
  await modal.getByLabel('Equipment', { exact: true }).selectOption({ label: 'Latest Reload History Pump' })
  await modal.getByLabel('Task', { exact: true }).selectOption({ label: 'Latest Reload History Service' })
  await modal.getByPlaceholder('Optional notes').fill('Latest Reload second log')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toBeHidden()
  const first = page.locator('.history-item').filter({ hasText: 'Latest Reload first log' })
  const second = page.locator('.history-item').filter({ hasText: 'Latest Reload second log' })
  await expect(first).toBeVisible()
  await expect(second).toBeVisible()

  // The first save's reload lands last, without the second job: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(alpha).toBeVisible()
  await expect(first).toBeVisible()
  await expect(second).toBeVisible()
})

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

test('Dashboard: a task done while an older reload is still loading does not come back when that reload lands', async ({ page }) => {
  const names: string[] = []
  for (const label of ['Alpha', 'Beta']) {
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: `Latest Reload Dash ${label}` })
    const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `Latest Reload Dash ${label} Task`, months_interval: 12 })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2024-01-01' })
    names.push(`Latest Reload Dash ${label} Task`)
  }
  await markHandled(page, '/api/spaces/my-space/tasks')

  await page.goto('/')
  const alpha = page.locator('.task-row', { hasText: names[0] })
  const beta = page.locator('.task-row', { hasText: names[1] })
  await expect(alpha).toBeVisible()
  await expect(beta).toBeVisible()

  // Done on Alpha: the reload after the save lacks Alpha but has Beta, held back.
  const hold = await holdNextGet(page, '**/api/spaces/my-space/tasks*')
  const modal = page.locator('.dialog')
  await alpha.getByRole('button', { name: 'Log work' }).click()
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toBeHidden()
  await hold.answered

  // Done on Beta: its reload lands first and lacks both.
  await beta.getByRole('button', { name: 'Log work' }).click()
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toBeHidden()
  await expect(alpha).toHaveCount(0)
  await expect(beta).toHaveCount(0)

  // Alpha's reload lands last, with Beta still due: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(beta).toHaveCount(0)
})
