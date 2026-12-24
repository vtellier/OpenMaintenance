import { API, expect, test, type Page } from '../fixtures'

/**
 * Bug: Equipment task view does not refresh dynamically after marking a task as done
 * Roadmap: Milestone 1 — "Fix dynamic refresh issues"
 * Fixed in: open
 */

/** A part of the equipment page, scoped by its heading. */
function part(page: Page, heading: string) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: heading, level: 2 }) })
}

test('Equipment task view refreshes dynamically after marking a task as done', async ({ page }) => {
  // Arrange — create an equipment with an hour-meter and a task via API
  // Set hours high enough so the task becomes overdue (next due at 100, current 100)
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Test Equipment', tracks_hours: true, hours: 100 },
  })
  const eq = await eqRes.json()

  const taskRes = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: 'Test Task', hours_interval: 100 },
  })
  const task = await taskRes.json()

  // Give the task an old intervention so baseline is 0h, next due = 0+100 = 100h
  // Current hours = 100 >= 100 → overdue
  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { task_id: task.id, date: '2025-01-01', hours_at: 0 },
  })

  // Navigate to the equipment detail page
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  // The task should initially appear as overdue: its timing text in the late color.
  const row = page.locator('.list-row').filter({ hasText: 'Test Task' })
  await expect(row.locator('.text-late')).toBeVisible()

  // Act — log the work from Done before (a program row carries no button since #322).
  const done = part(page, 'Done before')
  await done.getByRole('button', { name: 'Log work' }).click()
  const form = page.locator('.modal')
  await form.getByLabel('Task', { exact: true }).selectOption({ label: 'Test Task' })
  await form.getByRole('button', { name: 'Save' }).click()

  // Assert — the task status changed from overdue to OK, without a page reload:
  // the late color is gone, the OK color and its timing text are there.
  await expect(form).toBeHidden()
  await expect(row.locator('.text-late')).toHaveCount(0)
  await expect(row.locator('.text-muted')).toBeVisible()
  await expect(row.locator('.list-row__value')).toContainText('100 h left')
  await expect(done.locator('.history-item').filter({ hasText: 'Test Task' })).toHaveCount(2)
})
