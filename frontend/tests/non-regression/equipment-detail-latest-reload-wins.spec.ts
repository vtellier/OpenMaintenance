import { API, apiPost, expect, test } from '../fixtures'
import { holdNextGet, markHandled, releaseAndWait } from '../held-reload'

/**
 * Bug: on the equipment page, two reloads can overlap, and the older one's
 * response could land last and bring back what the newer one had removed: a
 * deleted job in Done before, or a deleted document, stayed on screen until
 * the next page load. Only the latest reload may set what the page shows.
 * Since #322 a task is edited and deleted on its own page, and since #323
 * logging moves to the Log work screen, so the race is pinned here with the
 * jobs of Done before, which still change on this page (edit, delete).
 * Issue: #196
 * Fixed in: 6ee1e1b
 */

test('a job deleted while an older reload is still loading does not come back when that reload lands', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Latest Reload Gearbox' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Latest Reload Alpha', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-10', comments: 'Latest Reload first job' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03', comments: 'Latest Reload second job' })
  const interventionsPath = `/api/spaces/my-space/interventions`
  await markHandled(page, interventionsPath)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const done = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Done before', level: 2 }) })
  const firstJob = done.locator('.history-item').filter({ hasText: 'Latest Reload first job' })
  const secondJob = done.locator('.history-item').filter({ hasText: 'Latest Reload second job' })
  await expect(firstJob).toBeVisible()
  await expect(secondJob).toBeVisible()

  // Edit a job: the reload after the save gets the two jobs, held back.
  const hold = await holdNextGet(page, `**${interventionsPath}*`)
  await firstJob.getByRole('button', { name: 'Edit' }).click()
  const modal = page.locator('.dialog')
  await expect(modal.getByRole('heading', { name: 'Edit this job' })).toBeVisible()
  await modal.getByLabel('Date', { exact: true }).fill('2026-01-12')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toBeHidden()
  await hold.answered

  // Delete the second job: its reload lands first and shows it gone.
  await secondJob.getByRole('button', { name: 'Del' }).click()
  const confirm = page.locator('.dialog')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(confirm).toBeHidden()
  await expect(firstJob).toBeVisible()
  await expect(secondJob).toHaveCount(0)

  // The editing reload lands last, with the second job in it: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(firstJob).toBeVisible()
  await expect(secondJob).toHaveCount(0)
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
