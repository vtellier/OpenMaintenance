import { API, expect, test, type Page } from '../fixtures'

/**
 * Bug: deleting the intervention that raised the reading to 500 h left the
 *      equipment at 500 h, while the confirmation promised "Equipment hours
 *      ... will be recomputed from the remaining history", and nothing could
 *      correct a wrong reading. Decided: the reading is never lowered
 *      silently; when it may have come from the deleted intervention, the user
 *      chooses to keep it (the default) or to correct it, prefilled with the
 *      highest reading left.
 * Since #356 slice 3 the delete lives on the past-work page a Done before row
 * opens, not on the row itself.
 * Fixed in: issue #70
 */

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

/** An equipment at 500 h, set by its latest intervention; an older one recorded 300 h. */
async function seed(page: Page, name: string) {
  const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name, tracks_hours: true, hours: 100 },
  })).json()
  const task = await (await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: 'Reading doubt service', hours_interval: 100 },
  })).json()
  await page.request.post(`${API}/spaces/my-space/interventions`, { data: { task_id: task.id, date: daysAgo(10), hours_at: 300, comments: 'Reading doubt older job' } })
  await page.request.post(`${API}/spaces/my-space/interventions`, { data: { task_id: task.id, date: daysAgo(1), hours_at: 500, comments: 'Reading doubt latest job' } })
  return eq.id as number
}

/** The Done before part of the equipment page, which lists its latest jobs. */
function doneBefore(page: Page) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Done before', level: 2 }) })
}

/**
 * Opens the 500 h job's past-work page from its Done before row and deletes
 * it there, where Delete lives since #356 slice 3. Ends with the question on
 * the reading visible.
 */
async function deleteThe500hIntervention(page: Page, id: number) {
  await page.goto(`/s/my-space/equipments/${id}`)
  await doneBefore(page).locator('.history-item').filter({ hasText: 'Reading doubt latest job' }).click()
  await page.waitForURL(/\/s\/my-space\/history\/\d+$/)
  await page.getByRole('button', { name: 'More actions for Reading doubt service' }).click()
  await page.getByRole('menuitem', { name: 'Delete this job' }).click()
  await expect(page.getByText('The equipment\'s hour meter reading is not lowered.')).toBeVisible()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Keep the hour meter reading?' })).toBeVisible()
}

test('deleting the intervention that set the reading asks, and Keep leaves the reading', async ({ page }) => {
  const id = await seed(page, 'Reading Doubt Keep')
  const before = await (await page.request.get(`${API}/equipments/${id}`)).json()
  expect(before.hours).toBe(500)

  await deleteThe500hIntervention(page, id)
  const keep = page.getByRole('button', { name: 'Keep the reading' })
  await expect(keep).toBeFocused()
  await keep.click()

  // The question answered, the page leaves for Back: the equipment page the
  // row was opened from, with the job gone from Done before.
  await page.waitForURL(`/s/my-space/equipments/${id}`)
  await expect(page.getByRole('heading', { name: 'Keep the hour meter reading?' })).toHaveCount(0)
  await expect(doneBefore(page).locator('.history-item').filter({ hasText: 'Reading doubt latest job' })).toHaveCount(0)
  await expect(page.locator('.hour-meter')).toContainText('500 h')
  const after = await (await page.request.get(`${API}/equipments/${id}`)).json()
  expect(after.hours).toBe(500)
  expect(after.hours_updated_at).toBe(before.hours_updated_at)
})

test('deleting the intervention that set the reading asks, and Correct sets the prefilled reading', async ({ page }) => {
  const id = await seed(page, 'Reading Doubt Correct')

  await deleteThe500hIntervention(page, id)
  await page.getByRole('button', { name: 'Correct the reading' }).click()

  await page.waitForURL(`/s/my-space/equipments/${id}/edit/hours/correct?hours=300`)
  await expect(page.getByLabel('Corrected reading')).toHaveValue('300')
  await page.getByRole('button', { name: 'Correct reading' }).click()

  await page.waitForURL(`/s/my-space/equipments/${id}`)
  await expect(page.locator('.hour-meter')).toContainText('300 h')
  const after = await (await page.request.get(`${API}/equipments/${id}`)).json()
  expect(after.hours).toBe(300)
  expect(Date.now() - new Date(after.hours_updated_at).getTime()).toBeLessThan(60_000)
})

test('deleting an intervention below the current reading does not ask', async ({ page }) => {
  const id = await seed(page, 'Reading Doubt None')

  await page.goto(`/s/my-space/equipments/${id}`)
  await doneBefore(page).locator('.history-item').filter({ hasText: 'Reading doubt older job' }).click()
  await page.waitForURL(/\/s\/my-space\/history\/\d+$/)
  await page.getByRole('button', { name: 'More actions for Reading doubt service' }).click()
  await page.getByRole('menuitem', { name: 'Delete this job' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()

  // No question: the page leaves for Back at once.
  await page.waitForURL(`/s/my-space/equipments/${id}`)
  await expect(doneBefore(page).locator('.history-item').filter({ hasText: 'Reading doubt older job' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Keep the hour meter reading?' })).toHaveCount(0)
  await expect(page.locator('.hour-meter')).toContainText('500 h')
})
