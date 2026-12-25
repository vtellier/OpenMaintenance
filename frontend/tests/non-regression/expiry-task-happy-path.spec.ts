import { API, expect, test, type Page } from '../fixtures'

/** A date n days from today, YYYY-MM-DD in UTC, the day the backend counts from. */
function daysFromToday(n: number): string {
  return new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** A part of the equipment page, scoped by its heading. */
function part(page: Page, heading: string) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: heading, level: 2 }) })
}

/**
 * Feature, not a bug: expiry tasks, due on the printed expiry date of the
 * part fitted (issue #99).
 */
test('an expiry task is created with its current expiry date, then marked done with a new one', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Expiry Task Life Jacket', tracks_hours: false },
  })
  const eq = await eqRes.json()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  const addModal = page.getByRole('dialog', { name: 'New task in the program' })
  await expect(addModal.getByRole('heading', { name: 'New task in the program' })).toBeVisible()
  await addModal.getByPlaceholder('e.g. Oil change').fill('Replace CO2 cartridge')
  await addModal.getByRole('radio', { name: 'On the date printed on it' }).check()
  await expect(addModal.getByLabel('Every, in months')).toHaveCount(0)
  await addModal.getByLabel('Expiry date printed on it').fill(daysFromToday(12))
  await addModal.getByRole('button', { name: 'Save' }).click()

  // Saving a new task opens its page (doc/gui/tasks.md, "Task form").
  await expect(page).toHaveURL(/\/s\/my-space\/tasks\/\d+$/)
  await expect(page.getByRole('heading', { name: 'Replace CO2 cartridge', level: 1 })).toBeVisible()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const row = page.locator('.list-row').filter({ hasText: 'Replace CO2 cartridge' })
  await expect(row.getByText('Replace before its expiry date')).toBeVisible()
  // Due soon: the timing text in the warning color (the row's right value).
  await expect(row.locator('.text-warning')).toBeVisible()
  await expect(row.locator('.list-row__value')).toContainText('Expires')

  // Mark it done from Done before (a program row carries no button since
  // #322): Log work opens the Log work screen on this equipment's tasks,
  // with the expiry date of the new part fitted.
  const done = part(page, 'Done before')
  await done.getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?equipment=${eq.id}`)
  await page.locator('.log-work__task').filter({ hasText: 'Replace CO2 cartridge' }).getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  const save = page.getByRole('button', { name: 'Save 1 job' })
  await expect(save).toBeDisabled()
  await page.getByLabel('Replace CO2 cartridge: new expiry date').fill(daysFromToday(400))
  await expect(save).toBeEnabled()
  await save.click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  // Done returns to the equipment page, the page Log work was opened from.
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  // The row is OK now — no longer due soon — and Done before lists the job.
  await expect(row.locator('.text-warning')).toHaveCount(0)
  await expect(row.locator('.text-muted')).toBeVisible()
  await expect(done.locator('.history-item').filter({ hasText: 'Replace CO2 cartridge' })).toBeVisible()

  // The kind is fixed, and the current expiry date is no longer asked once a
  // part has been logged: Edit lives on the task's page since #322.
  await row.click()
  await expect(page).toHaveURL(/\/s\/my-space\/tasks\/\d+$/)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const editModal = page.getByRole('dialog', { name: 'Edit task' })
  await expect(editModal.getByText('Expiry task')).toBeVisible()
  await expect(editModal.getByLabel('Expiry date printed on it')).toHaveCount(0)
})
