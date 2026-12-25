import { API, apiPost, expect, test } from '../fixtures'
import { taskRow } from '../log-work-helpers'

/**
 * Bug: on an edit, Change to another equipment and back left the equipment's
 * current reading in the Hour meter field instead of the job's stored one,
 * and the step-2 hint was missing when the field holds today's reading on a
 * past date (doc/gui/interventions.md, "Step 2: details", 3, and "Edit past
 * work").
 * Issue: #324
 * Fixed in: open
 */
test('Change to another equipment and back restores the stored reading, with the today\'s-reading hint in between', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Edit Change Back Engine', tracks_hours: true, hours: 600 })
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Edit Change Back Winch', tracks_hours: true, hours: 300 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Edit Change Back Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24', hours_at: 512 })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const modal = page.locator('.dialog')
  const hours = modal.getByLabel('Hour meter', { exact: true })
  await expect(hours).toHaveValue('512')

  await modal.getByRole('button', { name: 'Change' }).click()
  await modal.getByLabel('Equipment', { exact: true }).selectOption({ label: 'Edit Change Back Winch' })
  // The other equipment's current reading, on a past date: the hint asks.
  await expect(hours).toHaveValue('300')
  await expect(modal.getByText('This is today\'s reading. What did it show that day?')).toBeVisible()

  // Back on the job's own equipment: the stored reading returns, the hint goes.
  await modal.getByLabel('Equipment', { exact: true }).selectOption({ label: 'Edit Change Back Engine' })
  await expect(hours).toHaveValue('512')
  await expect(modal.getByText('This is today\'s reading. What did it show that day?')).toHaveCount(0)

  // Change cleared the task: pick it again and save — the reading is kept.
  await modal.getByLabel('Task', { exact: true }).selectOption({ label: 'Edit Change Back Service' })
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toHaveCount(0)
  const saved = await (await page.request.get(`${API}/interventions/${inv.id}`)).json()
  expect(saved).toMatchObject({ hours_at: 512, task_id: task.id, equipment_id: eq.id })
})

test('a new log moved to a past date over an untouched reading asks what the counter showed that day', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Edit New Log Hint Engine', tracks_hours: true, hours: 512 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Edit New Log Hint Service', months_interval: 12 })

  // "+ Log work" on History goes to the Log work screen (#324).
  await page.goto('/s/my-space/history')
  await page.getByRole('link', { name: '+ Log work' }).click()
  await page.waitForURL('/s/my-space/log')
  await taskRow(page, 'Edit New Log Hint Service').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  const hours = page.getByLabel('Edit New Log Hint Engine, hours', { exact: true })
  await expect(hours).toHaveValue('512')

  // The date moves to the past, the reading untouched: the hint asks.
  await page.getByLabel('Date', { exact: true }).fill('2026-04-24')
  await expect(page.getByText('This is today\'s reading. What did it show that day?')).toBeVisible()

  // The field edited, the hint goes.
  await hours.fill('510')
  await expect(page.getByText('This is today\'s reading. What did it show that day?')).toHaveCount(0)
})
