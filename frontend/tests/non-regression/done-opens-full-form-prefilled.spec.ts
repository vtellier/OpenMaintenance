import { API, expect, Page, test } from '../fixtures'

/**
 * Feature: Log work opens the full intervention form, prefilled (its
 * equipment and task selected, today, the current reading), instead of the
 * quick log. Saving logs the intervention and refreshes the list. Since #322
 * a task row of the equipment page carries no button: it opens the task
 * page. Since #323 the task page's Log work opens the Log work screen with
 * the task ticked, and the equipment page's own Log work sits in Done before;
 * the Dashboard card still opens the present form until Home is redone.
 * Issue: #107, #323
 * Fixed in: open
 */

async function equipmentWithOverdueTask(page: Page, name: string, equipment: Record<string, unknown>, monthsInterval = 1) {
  const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, { data: { name, ...equipment } })).json()
  const taskName = `${name} Task`
  const task = await (await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: taskName, months_interval: monthsInterval },
  })).json()
  // An old intervention makes the task overdue, so the Dashboard lists it.
  await page.request.post(`${API}/spaces/my-space/interventions`, { data: { task_id: task.id, date: '2025-01-01' } })
  return { eq, task, taskName }
}

/** Today in the browser's timezone, as the date input shows it. */
function localToday(page: Page): Promise<string> {
  return page.evaluate(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
}

test('Done on the Dashboard opens the full form prefilled and saves it', async ({ page }) => {
  // A yearly task: done today, it is OK in any month (#116).
  const { eq, task, taskName } = await equipmentWithOverdueTask(page, 'Done Full Form Boat', { tracks_hours: true, hours: 100 }, 12)

  await page.goto('/')
  const row = page.locator('.task-row', { hasText: taskName })
  await row.getByRole('button', { name: 'Log work' }).click()

  const modal = page.locator('.dialog')
  await expect(modal.getByRole('heading', { name: 'Log work' })).toBeVisible()
  await expect(modal.getByLabel('Equipment', { exact: true })).toHaveValue(String(eq.id))
  await expect(modal.getByLabel('One-off repair')).not.toBeChecked()
  await expect(modal.getByLabel('Task', { exact: true })).toHaveValue(String(task.id))
  await expect(modal.getByLabel('Date', { exact: true })).toHaveValue(await localToday(page))
  await expect(modal.getByLabel('Hours', { exact: true })).toHaveValue('100')
  await expect(modal.getByText('Save the job to attach photos.')).toBeVisible()

  // The location the quick log used to ask for (#97) is saved, trimmed.
  await modal.getByLabel('Place', { exact: true }).fill('  Marina Done  ')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toBeHidden()
  // The task is OK now: it leaves the Dashboard.
  await expect(row).toHaveCount(0)

  const interventions: { location?: string | null }[] = await (await page.request.get(`${API}/tasks/${task.id}/interventions`)).json()
  expect(interventions.map(i => i.location ?? null)).toContain('Marina Done')
})

test('Log work from the task page opens the Log work screen with the task ticked, and saves it', async ({ page }) => {
  // Tracks hours but has no reading yet: the screen leaves the hours empty.
  const { eq, task, taskName } = await equipmentWithOverdueTask(page, 'Done Full Form Generator', { tracks_hours: true })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const program = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Maintenance program', level: 2 }) })
  const row = program.locator('.list-row').filter({ hasText: taskName })
  await expect(row.locator('.list-row__value')).toContainText('late')

  // The row carries no button: it opens the task page, whose Log work opens
  // the Log work screen with this task ticked.
  await row.click()
  await page.waitForURL(`/s/my-space/tasks/${task.id}`)
  // Scoped to main: the navigation has its own Log work link.
  await page.getByRole('main').getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?task=${task.id}`)

  // Step 2 opens with the task as the only job, today's date, and no reading
  // invented.
  const job = page.locator('.log-work__job').filter({ hasText: taskName })
  await expect(job).toBeVisible()
  await expect(job).toContainText('Done Full Form Generator')
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(await localToday(page))
  await expect(page.getByLabel('Done Full Form Generator, hours')).toHaveValue('')

  await page.getByRole('button', { name: 'Save 1 job' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  // Done returns to the task page, the page Log work was opened from.
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.waitForURL(`/s/my-space/tasks/${task.id}`)

  // The task page shows the job: it joins its done list.
  await expect(page.getByRole('heading', { name: 'Done 2 times' })).toBeVisible()
  await expect(page.locator('.list-row')).toHaveCount(2)

  // Back on the equipment page, the program shows the task is no longer overdue.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(row.locator('.list-row__value')).not.toContainText('late')

  const interventions: { hours_at?: number | null }[] = await (await page.request.get(`${API}/tasks/${task.id}/interventions`)).json()
  expect(interventions).toHaveLength(2)
  expect(interventions.every(i => i.hours_at == null)).toBe(true)
})
