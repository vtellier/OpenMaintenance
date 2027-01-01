import { API, expect, failedRequest, test, type Page } from '../fixtures'

/**
 * Feature: an hour-meter can be replaced while the equipment keeps its running
 *          time. The replacement is recorded from Equipment detail, the page
 *          asks which counter the reading is on, and the history shows total
 *          hours (doc/gui/interventions.md, "Hour-meter replacement mode").
 * Added in: issue #118
 */

async function seedEngine(page: Page, name: string, hours: number | undefined) {
  const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, { data: { name, tracks_hours: true, hours } })).json()
  return eq.id as number
}

async function logWork(page: Page, id: number, data: Record<string, unknown>) {
  const res = await page.request.post(`${API}/spaces/my-space/interventions`, { data: { equipment_id: id, exceptional_label: 'Repair', ...data } })
  expect(res.status()).toBe(201)
}

const replacement = { exceptional_label: 'Hour-meter replaced', date: '2014-05-27', hours_at: 1434, meter_start: 0 }

async function reading(page: Page, id: number) {
  return (await (await page.request.get(`${API}/equipments/${id}`)).json()).hours
}

test('a replacement made years ago is recorded, the reading is kept and the totals show', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 400))
  const id = await seedEngine(page, 'Replaced Meter Keep', 1491)
  await logWork(page, id, { date: '2013-06-10', hours_at: 1380 })
  await page.goto(`/s/my-space/equipments/${id}/history`)
  await expect(page.locator('.hour-meter')).not.toContainText('total')

  await page.getByRole('button', { name: 'More actions for Replaced Meter Keep' }).click()
  await page.getByRole('menuitem', { name: 'Hour meter replaced' }).click()
  await expect(page.getByRole('heading', { name: 'Hour meter replaced' })).toBeVisible()
  // What was done shows the equipment, fixed: a replacement cannot move, so
  // the form shows no pickers and no Change (doc/gui/interventions.md,
  // "Hour-meter replacement mode").
  const modal = page.locator('.dialog')
  await expect(modal.getByText('Replaced Meter Keep', { exact: true })).toBeVisible()
  await expect(modal.getByRole('button', { name: 'Change' })).toHaveCount(0)
  await expect(modal.getByLabel('One-off repair')).toHaveCount(0)
  await expect(modal.getByLabel('What was fixed')).toHaveValue('Hour meter replaced')
  await expect(page.getByLabel('Old counter\'s last reading')).toHaveValue('1491')
  await expect(page.getByLabel('New counter\'s first reading')).toHaveValue('0')

  // Refused: the 1380 h reading would be outside. The form stays open.
  await page.getByLabel('Date', { exact: true }).fill('2014-05-27')
  await page.getByLabel('Old counter\'s last reading').fill('1300')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.dialog').locator('.flash--error')).toContainText('outside the counter period')
  await page.getByLabel('Old counter\'s last reading').fill('1434')
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByRole('heading', { name: 'Which counter is the reading on?' })).toBeVisible()
  await expect(page.locator('.modal')).toContainText('Was that read on the new hour meter, fitted on May 27, 2014?')
  const keep = page.getByRole('button', { name: 'Yes, keep 1,491 h' })
  await expect(keep).toBeFocused()
  await keep.click()

  const hourMeter = page.locator('.hour-meter')
  await expect(hourMeter).toContainText('1,491 h, 2,925 h in total')
  await expect(hourMeter).toContainText(/read /)
  expect(await reading(page, id)).toBe(1491)

  // The totals show in the History rows; Done before's rows no longer carry
  // the reading since #356 slice 3.
  await page.goto(`/s/my-space/history?equipment=${id}`)
  await expect(page.locator('.history-item').filter({ hasText: '1,434 h → 0 h (total 1,434 h)' })).toBeVisible()
  await expect(page.locator('.history-item').filter({ hasText: '1,380 h (total 1,380 h)' })).toBeVisible()

  // Logging before the replacement says which counter the reading is on.
  // The equipment has no task: the one-off repair carries the job, on the
  // Log work screen Log work opens from Done before.
  await page.goto(`/s/my-space/equipments/${id}`)
  await page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Done before', level: 2 }) })
    .getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?equipment=${id}`)
  await page.getByLabel('One-off repair').fill('Replaced Meter Check')
  await page.getByLabel('On', { exact: true }).selectOption({ label: 'Replaced Meter Keep' })
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await expect(page.getByText('Reading of the hour meter in use on that date')).toHaveCount(0)
  await page.getByLabel('Date', { exact: true }).fill('2013-01-01')
  await expect(page.getByText('Reading of the hour meter in use on that date, replaced on May 27, 2014 at 1,434 h.')).toBeVisible()
})

test('a counter replaced today: the reading is set to the new counter\'s first one', async ({ page }) => {
  const id = await seedEngine(page, 'Replaced Meter Set', 1434)
  await page.goto(`/s/my-space/equipments/${id}`)
  await page.getByRole('button', { name: 'More actions for Replaced Meter Set' }).click()
  await page.getByRole('menuitem', { name: 'Hour meter replaced' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Set it to 0 h' }).click()

  await expect(page.getByRole('heading', { name: 'Which counter is the reading on?' })).toHaveCount(0)
  await expect(page.locator('.hour-meter')).toContainText('0 h, 1,434 h in total')
  expect(await reading(page, id)).toBe(0)
})

test('with no reading yet, the question can be left for later', async ({ page }) => {
  const id = await seedEngine(page, 'Replaced Meter Unread', undefined)
  await page.goto(`/s/my-space/equipments/${id}`)
  await page.getByRole('button', { name: 'More actions for Replaced Meter Unread' }).click()
  await page.getByRole('menuitem', { name: 'Hour meter replaced' }).click()
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
  await page.getByLabel('Old counter\'s last reading').fill('10')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Replaced Meter Unread has no reading yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('heading', { name: 'Which counter is the reading on?' })).toHaveCount(0)
  expect(await reading(page, id)).toBeNull()
})

test('the past-work page edits a replacement as one, and its delete asks about the reading', async ({ page }) => {
  const id = await seedEngine(page, 'Replaced Meter History', 1491)
  await logWork(page, id, replacement)
  // Scoped to its equipment: the run shares one database, and the page shows
  // the first 50 rows of the whole list.
  await page.goto(`/s/my-space/history?equipment=${id}`)
  const row = page.locator('.history-item').filter({ hasText: 'Replaced Meter History' })
  await expect(row).toContainText('1,434 h → 0 h (total 1,434 h)')

  // The row opens the past-work page, which carries Edit and the ⋯ menu.
  await row.click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Edit the hour meter replacement' })).toBeVisible()
  const modal = page.locator('.dialog')
  // What was done shows the equipment, fixed: no Change, no Equipment picker.
  await expect(modal.getByText('Replaced Meter History', { exact: true })).toBeVisible()
  await expect(modal.getByRole('button', { name: 'Change' })).toHaveCount(0)
  await expect(modal.getByLabel('Equipment', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('button', { name: 'More actions for Hour-meter replaced' }).click()
  await page.getByRole('menuitem', { name: 'Delete this job' }).click()
  await expect(page.getByText('Delete this hour meter replacement?')).toBeVisible()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.locator('.modal')).toContainText('This replacement started the counter')
  await page.getByRole('button', { name: 'Correct the reading' }).click()
  await page.waitForURL(`/s/my-space/equipments/${id}/edit/hours/correct?hours=1434`)
})

test('the report prints total hours and the replacement', async ({ page }) => {
  const id = await seedEngine(page, 'Replaced Meter Report', 1491)
  await page.request.post(`${API}/spaces/my-space/tasks`, { data: { equipment_id: id, name: 'Oil', months_interval: 6 } })
  await logWork(page, id, replacement)
  await page.goto(`/s/my-space/equipments/${id}/report`)
  const doc = page.getByRole('article', { name: 'Report document' })
  await expect(doc).toContainText(/total 2,925\sh/)
  await expect(doc).toContainText(/Hour-meter replaced on .*\(1,434\sh → 0\sh\)/)
})

test('on a phone, the top bar\'s Edit and ⋯ menu fit the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const id = await seedEngine(page, 'Replaced Meter Phone', 1491)
  await page.goto(`/s/my-space/equipments/${id}`)
  // Edit and the ⋯ menu live in the top bar since #322; Update lives in the
  // hour-meter block. Nothing may scroll sideways from 360 px wide
  // (doc/gui/design.md, "Layout").
  const actions = page.locator('.topbar__actions').locator('.icon-button')
  await expect(actions).toHaveCount(2)
  for (const box of await actions.evaluateAll(all => all.map(el => el.getBoundingClientRect().right))) {
    expect(box).toBeLessThanOrEqual(390)
  }

  // The menu opens over the page, and its items stay inside the screen too.
  await page.getByRole('button', { name: 'More actions for Replaced Meter Phone' }).click()
  const items = page.getByRole('menuitem')
  await expect(items).toHaveText(['Edit', 'Correct the reading', 'Hour meter replaced', 'Delete equipment'])
  for (const box of await items.evaluateAll(all => all.map(el => el.getBoundingClientRect().right))) {
    expect(box).toBeLessThanOrEqual(390)
  }
})
