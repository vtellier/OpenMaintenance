import { API, apiPost, expect, test } from '../fixtures'
import { holdNextGet, markHandled, releaseAndWait } from '../held-reload'

/**
 * Bug: on History, in the intervention photos, on the Dashboard and on the
 * Equipments list, two reloads can overlap, and the older one's response
 * could land last and show stale data: a deleted intervention or photo came
 * back, a task just done was due again, a new equipment was missing. Only the
 * latest reload may set what the page shows (as on Equipment detail, #196).
 * Issue: #214
 * Fixed in: 89d525c
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('History: an intervention deleted while an older reload is still loading does not come back when that reload lands', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Latest Reload History Pump' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Latest Reload History Service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-10', location: 'Alpha place' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-05', location: 'Beta place' })
  await markHandled(page, '/api/spaces/my-space/interventions')

  await page.goto('/s/my-space/history')
  const alpha = page.locator('.history-item').filter({ hasText: 'Alpha place' })
  const beta = page.locator('.history-item').filter({ hasText: 'Beta place' })
  await expect(alpha).toBeVisible()
  await expect(beta).toBeVisible()

  // Edit Alpha: the reload after the save gets Alpha2 and Beta, held back.
  const hold = await holdNextGet(page, '**/api/spaces/my-space/interventions')
  await alpha.getByRole('button', { name: 'Edit' }).click()
  const modal = page.locator('.modal')
  await modal.getByLabel('Place', { exact: true }).fill('Alpha2 place')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toBeHidden()
  await hold.answered

  // Delete Beta: its reload lands first and shows Alpha2 only.
  await beta.getByRole('button', { name: 'Del' }).click()
  await modal.getByRole('button', { name: 'Delete' }).click()
  await expect(modal).toBeHidden()
  const alpha2 = page.locator('.history-item').filter({ hasText: 'Alpha2 place' })
  await expect(alpha2).toBeVisible()
  await expect(beta).toHaveCount(0)

  // The edit's reload lands last, with Beta in it: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(alpha2).toBeVisible()
  await expect(beta).toHaveCount(0)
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

  await page.goto(`/s/my-space/equipments/${eq.id}/history`)
  await page.locator('.history-item').filter({ hasText: 'Latest Reload Photo Service' }).getByRole('button', { name: 'Edit' }).click()
  const modal = page.locator('.modal').first()
  const photoX = modal.locator('.photo-thumb__img[data-original-name="latest-reload-x.png"]')
  const photoY = modal.locator('.photo-thumb__img[data-original-name="latest-reload-y.png"]')
  await expect(photoX).toBeVisible()
  await expect(photoY).toBeVisible()

  // Delete x: the reload after it gets y, held back.
  const hold = await holdNextGet(page, `**${filesPath}`)
  const confirm = page.locator('.photo-confirm')
  await modal.locator('.photo-thumb').filter({ has: modal.locator('.photo-thumb__img[data-original-name="latest-reload-x.png"]') }).locator('.photo-thumb__button').click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for latest-reload-x.png' }).click()
  await page.getByRole('menuitem', { name: 'Delete photo' }).click()
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toHaveCount(0)
  await hold.answered

  // Delete y: its reload lands first and shows no photo.
  await modal.locator('.photo-thumb').filter({ has: modal.locator('.photo-thumb__img[data-original-name="latest-reload-y.png"]') }).locator('.photo-thumb__button').click()
  await viewer.getByRole('button', { name: 'More actions for latest-reload-y.png' }).click()
  await page.getByRole('menuitem', { name: 'Delete photo' }).click()
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(modal.getByText('No photos yet.')).toBeVisible()

  // x's reload lands last, with y in it: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(modal.getByText('No photos yet.')).toBeVisible()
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
  const modal = page.locator('.modal')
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

test('Equipments: an equipment added while an older reload is still loading is not missing when that reload lands', async ({ page }) => {
  // Adding an equipment waits for its own reload, so the older reload is a
  // group rename's.
  const group = await apiPost(page, '/spaces/my-space/groups', { name: 'Latest Reload Group' })
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Latest Reload Equip Alpha', group_id: group.id })
  await markHandled(page, '/api/spaces/my-space/equipments')
  await page.goto('/s/my-space/equipments')
  const section = page.locator('.equipment-group').filter({ hasText: 'Latest Reload Group' })
  await expect(section).toContainText('Latest Reload Equip Alpha')

  // Rename the group: the reload after the save has Alpha only, held back.
  const hold = await holdNextGet(page, '**/api/spaces/my-space/equipments')
  const modal = page.locator('.modal')
  await section.getByRole('button', { name: 'Group actions' }).click()
  await section.getByRole('button', { name: 'Rename', exact: true }).click()
  await modal.getByLabel('Group name').fill('Latest Reload Group2')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toBeHidden()
  await hold.answered

  // Add Beta: its reload lands first and has both.
  await page.getByRole('button', { name: '+ Add equipment' }).click()
  await modal.getByPlaceholder('e.g. Main Engine').fill('Latest Reload Equip Beta')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toBeHidden()
  const beta = page.getByText('Latest Reload Equip Beta')
  await expect(beta).toBeVisible()

  // The rename's reload lands last, without Beta: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(beta).toBeVisible()
})
