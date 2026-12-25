import { API, expect, test } from '../fixtures'

/**
 * Bug: on the Equipments page, a task overdue by hours whose calendar due date
 * is still in the future was not counted as overdue: the page guessed the
 * trigger from the next due date. Dashboard and Equipment detail had been
 * fixed for the same case in #52, this page had not. Since #322 the card shows
 * the count of its overdue tasks, not their timing text, so the bug would show
 * as a due-soon line ("Next on …") instead of "1 overdue".
 * Issue: https://github.com/vtellier/OpenMaintenance/issues/67
 * Fixed in: open
 */
test('equipments card counts a task overdue by hours as overdue, not due soon, when its calendar due date is in the future', async ({ page }) => {
  // Hour-meter at 1000 h. The task was never performed, so its hours baseline
  // is 0 and it was due at 500 h: overdue by 500 h. Its 24-month interval puts
  // the calendar due date about two years ahead.
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Equipments Hours Overdue Eq', tracks_hours: true, hours: 1000 },
  })
  expect(eqRes.ok()).toBeTruthy()
  const eq = await eqRes.json()

  const taskRes = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: {
      equipment_id: eq.id,
      name: 'Hours Overdue Task',
      hours_interval: 500,
      months_interval: 24,
    },
  })
  expect(taskRes.ok()).toBeTruthy()

  await page.goto('/s/my-space/equipments')

  const card = page.locator('.card').filter({ hasText: 'Equipments Hours Overdue Eq' })
  await expect(card).toContainText('1 overdue')
  await expect(card).not.toContainText('Next on')
  await expect(card).not.toContainText('h left')
})
