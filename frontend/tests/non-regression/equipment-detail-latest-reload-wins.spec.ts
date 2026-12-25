import { API, apiPost, expect, test } from '../fixtures'
import { holdNextGet, markHandled, releaseAndWait } from '../held-reload'

/**
 * Bug: on Equipment detail, two reloads can overlap, and the older one's
 * response could land last and bring back what the newer one had removed: a
 * deleted task, or a deleted document, stayed on screen until the next page
 * load. Only the latest reload may set what the page shows.
 * Issue: #196
 * Fixed in: 6ee1e1b
 */

test('a task deleted while an older reload is still loading does not come back when that reload lands', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Latest Reload Gearbox' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Latest Reload Alpha', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Latest Reload Beta', months_interval: 12 })
  const tasksPath = `/api/equipments/${eq.id}/tasks`
  await markHandled(page, tasksPath)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const alpha = page.locator('.task-row').filter({ hasText: 'Latest Reload Alpha' })
  const beta = page.locator('.task-row').filter({ hasText: 'Latest Reload Beta' })
  await expect(alpha).toBeVisible()
  await expect(beta).toBeVisible()

  // Edit Alpha: the reload after the save gets Alpha2 and Beta, held back.
  const hold = await holdNextGet(page, `**${tasksPath}*`)
  await alpha.getByRole('button', { name: 'Edit' }).click()
  const editDialog = page.getByRole('dialog', { name: 'Edit task' })
  await editDialog.getByPlaceholder('e.g. Oil change').fill('Latest Reload Alpha2')
  await editDialog.getByRole('button', { name: 'Save' }).click()
  await expect(editDialog).toBeHidden()
  await hold.answered

  // Delete Beta: its reload lands first and shows Alpha2 only.
  await beta.getByRole('button', { name: 'Del' }).click()
  const deleteModal = page.locator('.modal')
  await deleteModal.getByRole('button', { name: 'Delete' }).click()
  await expect(deleteModal).toBeHidden()
  await expect(page.locator('.task-row').filter({ hasText: 'Latest Reload Alpha2' })).toBeVisible()
  await expect(beta).toHaveCount(0)

  // The edit's reload lands last, with Beta in it: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(page.locator('.task-row').filter({ hasText: 'Latest Reload Alpha2' })).toBeVisible()
  await expect(beta).toHaveCount(0)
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
  await expect(page.getByText('No documents attached.')).toBeVisible()

  // A's reload lands last, with B in it: the page must ignore it.
  await releaseAndWait(page, hold.release)
  await expect(page.getByText('No documents attached.')).toBeVisible()
  await expect(docB).toHaveCount(0)
})
