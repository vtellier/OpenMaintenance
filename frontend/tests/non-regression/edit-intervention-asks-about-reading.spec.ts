import { API, expect, test, type Page } from '../fixtures'

/**
 * Bug: editing the intervention that raised the reading to 500 h down to
 *      450 h must not lower the reading silently. Decided: the user is asked
 *      to keep or correct it, and Correct is prefilled with the highest
 *      reading left, the edited intervention's new reading included (450).
 *      Pinned on the past-work page a row opens, from the equipment's Done
 *      before since #356 slice 3 and from the global History since #324
 *      slice 3.
 * Fixed in: issue #70
 */

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

/** An equipment at 500 h, set by its latest intervention; an older one recorded 300 h. */
async function seed(page: Page, name: string, taskName: string) {
  const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name, tracks_hours: true, hours: 100 },
  })).json()
  const task = await (await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: taskName, hours_interval: 100 },
  })).json()
  await page.request.post(`${API}/spaces/my-space/interventions`, { data: { task_id: task.id, date: daysAgo(10), hours_at: 300, comments: 'Reading doubt older job' } })
  await page.request.post(`${API}/spaces/my-space/interventions`, { data: { task_id: task.id, date: daysAgo(1), hours_at: 500, comments: 'Reading doubt latest job' } })
  return eq.id as number
}

/** Edits the 500 h intervention down to 450 h in the open form, then Correct. */
async function editTo450AndCorrect(page: Page, id: number) {
  const modal = page.locator('.dialog')
  const hours = modal.getByLabel('Hour meter', { exact: true })
  await expect(hours).toHaveValue('500')
  await hours.fill('450')
  await modal.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByRole('heading', { name: 'Keep the hour meter reading?' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Keep the reading' })).toBeFocused()
  const before = await (await page.request.get(`${API}/equipments/${id}`)).json()
  expect(before.hours).toBe(500)

  await page.getByRole('button', { name: 'Correct the reading' }).click()
  await page.waitForURL(`/s/my-space/equipments/${id}/edit/hours/correct?hours=450`)
  await expect(page.getByLabel('Corrected reading')).toHaveValue('450')
}

test('editing the intervention that set the reading down asks, and Correct is prefilled with its new reading', async ({ page }) => {
  const id = await seed(page, 'Reading Doubt Edit', 'Reading doubt edit service')

  // From the equipment page's Done before: the row opens the past-work page,
  // where Edit lives since #356 slice 3.
  await page.goto(`/s/my-space/equipments/${id}`)
  await page.locator('.history-item').filter({ hasText: 'Reading doubt latest job' }).click()
  await page.waitForURL(/\/s\/my-space\/history\/\d+$/)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await editTo450AndCorrect(page, id)
})

test('editing it down from the past-work page a History row opens asks too', async ({ page }) => {
  const id = await seed(page, 'Reading Doubt Edit History', 'Reading doubt global service')

  // Scoped to its equipment: the run shares one database, and the page shows
  // the first 50 rows of the whole list.
  await page.goto(`/s/my-space/history?equipment=${id}`)
  // The 500 h row, not the older 300 h one of the same task.
  await page.locator('.history-item')
    .filter({ hasText: 'Reading doubt global service' })
    .filter({ hasText: '500 h' })
    .click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await editTo450AndCorrect(page, id)
})
