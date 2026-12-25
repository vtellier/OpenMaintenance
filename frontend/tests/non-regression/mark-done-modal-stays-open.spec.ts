import { API, expect, test } from '../fixtures'

/**
 * Bug: clicking a field inside the "Mark done" modal closed the modal
 * because click events on inputs bubbled up to the modal-overlay @click handler.
 * Done opens the full intervention form since #107; since #323 the Log work
 * entry points open the Log work screen instead, and the form stays for
 * editing a job and replacing an hour meter. Since #325 slice 1 the
 * Dashboard's Do next card opens the Set aside form, which the dashboard
 * test below pins.
 * Fixed in: (open)
 */

async function createEquipmentWithOverdueTask(
  page: import('../fixtures').Page,
  label: string,
  doneDate = '2025-01-01',
) {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: `Test Boat ${label}`, tracks_hours: false },
  })
  const eq = await eqRes.json()

  const taskName = `Oil change ${label}`
  const taskRes = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: taskName, months_interval: 1 },
  })
  const task = await taskRes.json()

  // Log an old intervention so next_due_date is in the past (overdue)
  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { task_id: task.id, date: doneDate },
  })

  return { eq, task, taskName }
}

test('the intervention form stays open when clicking an input (equipment page)', async ({ page }) => {
  const { eq, taskName } = await createEquipmentWithOverdueTask(page, 'Equipment Page')

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  // Since #323 the Log work link of Done before opens the Log work screen;
  // since #356 slice 3 the form opens from Edit on the past-work page a Done
  // before row opens.
  await page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Done before', level: 2 }) })
    .locator('.history-item').filter({ hasText: taskName })
    .click()
  await page.waitForURL(/\/s\/my-space\/history\/\d+$/)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.locator('.dialog').getByRole('heading', { name: 'Edit this job' })).toBeVisible()

  // Click the Comments field — should NOT close the modal
  await page.getByPlaceholder('Optional notes').click()
  await expect(page.locator('.dialog').getByRole('heading', { name: 'Edit this job' })).toBeVisible()
})

test('the Set aside form stays open when clicking an input (dashboard)', async ({ page }) => {
  // Old enough to hold one of Do next's three card slots when this file runs
  // (the run shares one database and files run alphabetically).
  const { taskName } = await createEquipmentWithOverdueTask(page, 'Dashboard', '2012-09-01')

  await page.goto('/')

  // Scope to this test's own card: Do next also lists overdue tasks created
  // by the other specs in the run.
  const card = page.locator('.do-next__grid .card').filter({ hasText: taskName })
  const asideBtn = card.getByRole('button', { name: 'Set aside' })
  await expect(asideBtn).toBeVisible()

  await asideBtn.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Set aside' })).toBeVisible()

  // Click the Who or what field — should NOT close the modal
  await dialog.getByLabel('Who or what').click()
  await expect(dialog.getByRole('heading', { name: 'Set aside' })).toBeVisible()
})
