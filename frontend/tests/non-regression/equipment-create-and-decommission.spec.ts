import { API, apiPost, expect, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: adding an equipment with an hour-meter, and the rules of
 * the decommissioning date (doc/gui/equipments.md, "Flow: Add an equipment"
 * and "Flow: Decommission an equipment"). Decommissioning itself is pinned by
 * decommissioned-equipment.spec.ts; the group picker by equipment-groups.spec.ts.
 * Issue: #150
 */

/** A calendar day n days from today, in the browser's timezone. */
function dayFromToday(page: Page, n: number): Promise<string> {
  return page.evaluate(days => {
    const d = new Date()
    d.setDate(d.getDate() + days)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }, n)
}

/** The maintenance program part of the equipment page, scoped by its heading. */
function program(page: Page) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Maintenance program', level: 2 }) })
}

test('an equipment added with an hour-meter opens its page, with its initial reading fresh and the default icon', async ({ page }) => {
  await page.goto('/s/my-space/equipments')
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  const modal = page.getByRole('dialog', { name: 'Add equipment' })
  const save = modal.getByRole('button', { name: 'Save', exact: true })
  await expect(save).toBeDisabled()
  await modal.getByPlaceholder('e.g. Main Engine').fill('Create Flow Tender Engine')
  await expect(save).toBeEnabled()
  await modal.getByPlaceholder('Optional notes').fill('Create Flow 2-stroke outboard')
  await modal.getByLabel('In service since').fill('2023-05-02')
  await expect(modal.getByText('The app counts from this date for work never done.')).toBeVisible()
  await expect(modal.getByLabel('Reading now')).toHaveCount(0)
  await modal.getByRole('checkbox', { name: 'It has an hour meter' }).check()
  const hours = modal.getByLabel('Reading now')
  await expect(hours).toHaveValue('')
  await expect(modal).toContainText("Leave empty if you don't know it yet.")
  await hours.fill('12')
  await save.click()

  // Saving a new equipment opens its page (doc/gui/equipments.md, "Flow: Add
  // or edit an equipment"), whose empty maintenance program says what to do next.
  await page.waitForURL(/\/s\/my-space\/equipments\/\d+$/)
  await expect(page.getByRole('heading', { name: 'Create Flow Tender Engine', level: 1 })).toBeVisible()
  await expect(page.getByText('Copy the maintenance schedule from its manual: one task per line, with its interval. The app then tells you when each one is due.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add the first task' })).toBeVisible()
  // The reading and its freshness are kept, as the API answer shows.
  await expect(page.locator('.hour-meter')).toContainText('12 h')

  const equipments: { id: number; name: string }[] = await (await page.request.get(`${API}/spaces/my-space/equipments`)).json()
  const created = equipments.find(e => e.name === 'Create Flow Tender Engine')!
  expect(page.url()).toContain(`/s/my-space/equipments/${created.id}`)
  const saved = await (await page.request.get(`${API}/equipments/${created.id}`)).json()
  expect(saved).toMatchObject({ tracks_hours: true, hours: 12, icon: '🔧', description: 'Create Flow 2-stroke outboard' })
  expect(saved.commissioned_at).toMatch(/^2023-05-02/)
  expect(saved.hours_updated_at).toBeTruthy()
})

test('the decommissioning date can be neither after today nor before commissioning, and clearing it puts the equipment back in service', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Decom Rules Dinghy', commissioned_at: '2024-04-01' })
  // Never done since commissioning more than a year ago: overdue while in service.
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Decom Rules Hull check', months_interval: 12 })

  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  const date = page.getByLabel('Out of service since')
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await expect(date).toHaveAttribute('max', await dayFromToday(page, 0))
  await expect(date).toHaveAttribute('min', '2024-04-01')

  await date.fill(await dayFromToday(page, 1))
  await expect(save).toBeDisabled()
  await date.fill('2024-03-31')
  await expect(save).toBeDisabled()
  await date.fill('2025-06-01')
  await expect(save).toBeEnabled()
  await save.click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByText(/Out of service since Jun 1, 2025/)).toBeVisible()
  // No due status at all: the row shows its interval text and no timing text.
  const taskRow = program(page).locator('.list-row').filter({ hasText: 'Decom Rules Hull check' })
  await expect(taskRow).toContainText('Every 12 months')
  await expect(taskRow.locator('.list-row__value')).toHaveCount(0)

  // Back in service: no out-of-service line, the task is due again.
  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  await expect(date).toHaveValue('2025-06-01')
  await date.fill('')
  await save.click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByRole('heading', { name: 'Decom Rules Dinghy', level: 1 })).toBeVisible()
  await expect(page.getByText(/Out of service since/)).toHaveCount(0)
  await expect(program(page).locator('.list-row').filter({ hasText: 'Decom Rules Hull check' }).locator('.list-row__value')).toContainText('late')
})

test('on a decommissioned equipment, the task page keeps Edit, Delete and Log work, and logs work dated after the decommissioning', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Decom Rows Outboard', commissioned_at: '2023-01-10', decommissioned_at: '2025-06-01',
  })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Decom Rows Flush', months_interval: 12 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByText(/Out of service since Jun 1, 2025/)).toBeVisible()
  // The program row carries no button and no timing text since #322: it opens the task page.
  const row = program(page).locator('.list-row').filter({ hasText: 'Decom Rows Flush' })
  await expect(row.locator('.list-row__value')).toHaveCount(0)
  await expect(row.getByRole('button')).toHaveCount(0)

  // Edit, Delete and Log work live on the task page, and stay out of service.
  await row.click()
  await page.waitForURL(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByText('Decom Rows Outboard is out of service: this task is no longer due.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'More actions for Decom Rows Flush' })).toBeVisible()

  // Today is after the decommissioning date; no rule refuses it.
  // Scoped to main: the navigation has its own Log work link.
  await page.getByRole('main').getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?task=${task.id}`)
  // Step 2 opens with this task as the only job.
  const date = page.getByLabel('Date', { exact: true })
  await expect(date).toHaveValue(await dayFromToday(page, 0))
  // A fixed date, after the decommissioning too: its text is known.
  await date.fill('2025-07-15')
  await page.getByRole('button', { name: 'Save 1 job' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  // Done returns to the task page, the page Log work was opened from.
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.waitForURL(`/s/my-space/tasks/${task.id}`)

  // The job is logged: the task page lists it under Done once.
  await expect(page.getByRole('heading', { name: 'Done once' })).toBeVisible()
  await expect(page.locator('.list-row')).toContainText('Jul 15, 2025')
  const interventions: { date: string }[] = await (await page.request.get(`${API}/tasks/${task.id}/interventions`)).json()
  expect(interventions).toHaveLength(1)
  expect(interventions[0].date).toMatch(/^2025-07-15/)
})
