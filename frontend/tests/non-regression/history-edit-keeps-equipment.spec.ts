import { API, expect, test } from '../fixtures'

/**
 * Bug: editing an intervention from the global History screen loses its
 * equipment. The Task list is empty, the Hours field is hidden, and an
 * exceptional intervention cannot be saved (issue #73).
 * Since #324 slice 3 the global History's rows open the past-work page,
 * which carries Edit; the form still shows the job's task and reading, and
 * an exceptional intervention still saves.
 * Fixed in: open
 */
async function seed(page: import('../fixtures').Page, tag: string) {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: `History Edit Engine ${tag}`, icon: '🔧', tracks_hours: true, hours: 120 },
  })
  const eq = await eqRes.json()
  const taskRes = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: `History Edit Belt check ${tag}`, hours_interval: 100 },
  })
  const task = await taskRes.json()
  const date = new Date().toISOString().slice(0, 10)
  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { task_id: task.id, date, hours_at: 110 },
  })
  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { equipment_id: eq.id, exceptional_label: `History Edit Broken impeller ${tag}`, date, hours_at: 115 },
  })
  return { eq, task }
}

test('editing a standard intervention from the past-work page shows its task and hours', async ({ page }) => {
  const { eq, task } = await seed(page, 'A')

  // Scoped to its equipment: the run shares one database, and the page shows
  // the first 50 rows of the whole list, which earlier specs may have filled.
  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await page.locator('.history-item')
    .filter({ hasText: 'History Edit Belt check A' })
    .click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()

  const modal = page.locator('.dialog')
  // What was done names the equipment and the task; Change reveals the pickers.
  await expect(modal.getByText('History Edit Engine A · History Edit Belt check A')).toBeVisible()
  await modal.getByRole('button', { name: 'Change' }).click()
  const taskSelect = modal.getByLabel('Task', { exact: true })
  await expect(taskSelect.getByRole('option', { name: 'History Edit Belt check A' })).toHaveCount(1)
  await expect(taskSelect).toHaveValue(String(task.id))
  const hours = modal.getByLabel('Hour meter', { exact: true })
  await expect(hours).toHaveValue('110')
})

test('an exceptional intervention edited from the past-work page can be saved', async ({ page }) => {
  const { eq } = await seed(page, 'B')

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await page.locator('.history-item')
    .filter({ hasText: 'History Edit Broken impeller B' })
    .click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()

  const modal = page.locator('.dialog')
  await modal.getByPlaceholder('Optional notes').fill('History edit saved')
  const save = modal.getByRole('button', { name: 'Save' })
  await expect(save).toBeEnabled()
  await save.click()

  await expect(modal).toHaveCount(0)
  // The page reloads on the saved job, with its new comment.
  await expect(page.locator('.past-work__comment')).toHaveText('History edit saved')
})
