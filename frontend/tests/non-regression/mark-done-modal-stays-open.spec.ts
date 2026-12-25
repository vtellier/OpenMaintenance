import { API, expect, test } from '../fixtures'

/**
 * Bug: clicking a field inside the "Mark done" modal closed the modal
 * because click events on inputs bubbled up to the modal-overlay @click handler.
 * Done opens the full intervention form since #107.
 * Fixed in: (open)
 */

async function createEquipmentWithOverdueTask(
  page: import('../fixtures').Page,
  label: string,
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
    data: { task_id: task.id, date: '2025-01-01' },
  })

  return { eq, task, taskName }
}

test('mark-done modal stays open when clicking an input (equipment page)', async ({ page }) => {
  const { eq } = await createEquipmentWithOverdueTask(page, 'Equipment Page')

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  // The page's Log work button sits in Done before since #322: a task row
  // carries no button any more.
  await page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Done before', level: 2 }) })
    .getByRole('button', { name: 'Log work' }).click()
  await expect(page.locator('.modal').getByRole('heading', { name: 'Log work' })).toBeVisible()

  // Click the Comments field — should NOT close the modal
  await page.getByPlaceholder('Optional notes').click()
  await expect(page.locator('.modal').getByRole('heading', { name: 'Log work' })).toBeVisible()
})

test('mark-done modal stays open when clicking an input (dashboard)', async ({ page }) => {
  const { taskName } = await createEquipmentWithOverdueTask(page, 'Dashboard')

  await page.goto('/')

  // Scope to this test's own task row: the dashboard also lists overdue tasks
  // created by the other specs in the run.
  const doneBtn = page
    .locator('.task-row', { hasText: taskName })
    .getByRole('button', { name: 'Log work' })
  await expect(doneBtn).toBeVisible()

  await doneBtn.click()
  await expect(page.locator('.modal').getByRole('heading', { name: 'Log work' })).toBeVisible()

  // Click the Comments field — should NOT close the modal
  await page.getByPlaceholder('Optional notes').click()
  await expect(page.locator('.modal').getByRole('heading', { name: 'Log work' })).toBeVisible()
})
