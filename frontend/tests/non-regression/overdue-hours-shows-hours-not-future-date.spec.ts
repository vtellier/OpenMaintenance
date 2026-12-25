import { API, expect, test } from '../fixtures'

/**
 * Bug: Overdue task with a future nextDueDate (overdue by hours, not by date)
 * shows "Overdue — in Xd" instead of hours-based info.
 * Issue: https://github.com/vtellier/OpenMaintenance/issues/52
 * Fixed in: open
 */
test('overdue-by-hours task shows hours info, not future date', async ({ page }) => {
  // Equipment tracks hours and already has 1000 h accumulated.
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Overdue Hours Test Equipment', tracks_hours: true, hours: 1000 },
  })
  const eq = await eqRes.json()

  // Task is overdue by hours (hours_interval=500, current=1000).
  // months_interval=24 gives a nextDueDate ~24 months in the future, which must
  // NOT be shown as "in Xd" on an already-overdue task.
  await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: {
      equipment_id: eq.id,
      name: 'Overdue Hours Test Task',
      hours_interval: 500,
      months_interval: 24,
    },
  })

  await page.goto(`/s/my-space/equipments/${eq.id}`)

  // The task must be flagged overdue: its timing text in the late color.
  const row = page.locator('.list-row').filter({ hasText: 'Overdue Hours Test Task' })
  await expect(row.locator('.text-late')).toBeVisible()

  // Fixed behaviour: shows hours-based info, not a future date ("in Xd").
  // Since #67 that is the hours past due ("500 h over"), the timing text
  // every page shares; before, it was the due reading ("at 500 h").
  await expect(row.locator('.list-row__value')).toContainText('500 h over')
})
