import { API, apiPost, expect, failedRequest, test, type Page } from '../fixtures'
import { saveButton } from '../log-work-helpers'
import { scopeLists } from '../home-helpers'

/**
 * Bug: a form left open put back an hour-meter reading corrected elsewhere. It
 * sent the reading it had prefilled when it opened, and the server raises the
 * equipment's reading to any higher one. An untouched reading is now read again
 * just before the save (doc/gui/interventions.md, "A reading that changed
 * elsewhere"): Log work, Update hours, Read the hour meters, an hour-meter
 * replacement, and past work moved to another equipment.
 * Issue: #352
 * Fixed in: open
 */

/** The note under a field that took the reading read again. */
function changedNote(reading: string, opened: 'page' | 'form' = 'page') {
  return `The reading changed to ${reading} since you opened this ${opened}. Check it, then save again.`
}

/** "Correct the reading", as another tab or device does it. */
async function correctElsewhere(page: Page, equipmentId: number, hours: number) {
  const res = await page.request.put(`${API}/equipments/${equipmentId}/hours/correction`, { data: { hours } })
  expect(res.ok()).toBeTruthy()
}

// The run shares one database, and History shows its first 50 rows: each test
// takes away its equipments, and with them the jobs it logged. It leaves the
// page first: one still loading would ask for what is gone.
const made: number[] = []
test.afterEach(async ({ page }) => {
  await page.goto('about:blank')
  for (const id of made.splice(0)) await page.request.delete(`${API}/equipments/${id}`)
})

async function newEquipment(page: Page, data: Record<string, unknown>) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', data)
  made.push(eq.id)
  return eq
}

/** An equipment with a wrong reading, 5000 h, and a task on it. */
async function wrongReading(page: Page, name: string) {
  const eq = await newEquipment(page, { name: `${name} Engine`, tracks_hours: true, hours: 5000 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${name} Oil change`, months_interval: 12 })
  return { eq, task }
}

async function readingOf(page: Page, equipmentId: number) {
  return (await (await page.request.get(`${API}/equipments/${equipmentId}`)).json()).hours
}

async function jobsOn(page: Page, equipmentId: number) {
  const list = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  return list.filter((j: { equipment_id: number }) => j.equipment_id === equipmentId)
}

test('Log work left open does not put back a reading corrected or raised elsewhere', async ({ page }) => {
  const { eq, task } = await wrongReading(page, 'RCE Log')
  await page.goto(`/s/my-space/log?task=${task.id}`)
  const field = page.getByLabel('RCE Log Engine, hours')
  await expect(field).toHaveValue('5000')

  await correctElsewhere(page, eq.id, 500)
  await saveButton(page).click()
  await expect(page.getByText(changedNote('500 h'))).toBeVisible()
  await expect(field).toHaveValue('500')
  expect(await jobsOn(page, eq.id)).toHaveLength(0)
  expect(await readingOf(page, eq.id)).toBe(500)

  // Raised meanwhile: the old value would have been logged on the job.
  await correctElsewhere(page, eq.id, 520)
  await saveButton(page).click()
  await expect(page.getByText(changedNote('520 h'))).toBeVisible()
  await expect(field).toHaveValue('520')

  await saveButton(page).click()
  await expect(page.getByRole('dialog').getByText('1 job logged')).toBeVisible()
  expect(await jobsOn(page, eq.id)).toMatchObject([{ hours_at: 520 }])
  expect(await readingOf(page, eq.id)).toBe(520)
})

test('a reading typed on Log work is saved as typed, though it was corrected elsewhere', async ({ page }) => {
  const { eq, task } = await wrongReading(page, 'RCE Typed')
  await page.goto(`/s/my-space/log?task=${task.id}`)
  await page.getByLabel('RCE Typed Engine, hours').fill('600')

  await correctElsewhere(page, eq.id, 500)
  await saveButton(page).click()
  await expect(page.getByRole('dialog').getByText('1 job logged')).toBeVisible()
  expect(await jobsOn(page, eq.id)).toMatchObject([{ hours_at: 600 }])
  expect(await readingOf(page, eq.id)).toBe(600)
})

test('Log work saves nothing when the reading cannot be read again, and keeps what was typed', async ({ page, expectErrors }) => {
  const { eq, task } = await wrongReading(page, 'RCE Offline')
  expectErrors(failedRequest(`/api/equipments/${eq.id}`, 'net::ERR_FAILED'))
  await page.goto(`/s/my-space/log?task=${task.id}`)
  await expect(page.getByLabel('RCE Offline Engine, hours')).toHaveValue('5000')
  await page.getByLabel('Comment', { exact: true }).fill('RCE kept comment')

  await page.route(`**/api/equipments/${eq.id}`, route => route.abort())
  await saveButton(page).click()
  await expect(page.getByText('Could not check the hour meter, so nothing was saved. Try again.')).toBeVisible()
  await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('RCE kept comment')
  expect(await jobsOn(page, eq.id)).toHaveLength(0)
})

test('Update hours left open does not put back a reading corrected elsewhere', async ({ page }) => {
  const { eq } = await wrongReading(page, 'RCE Update')
  await page.goto(`/s/my-space/equipments/${eq.id}/edit/hours`)
  const field = page.getByLabel('Reading now')
  await expect(field).toHaveValue('5000')

  await correctElsewhere(page, eq.id, 500)
  await page.getByRole('button', { name: 'Update hours' }).click()
  await expect(page.getByText(changedNote('500 h'))).toBeVisible()
  await expect(field).toHaveValue('500')
  await expect(page.getByText('500 h, read today.')).toBeVisible()
  expect(await readingOf(page, eq.id)).toBe(500)

  await page.getByRole('button', { name: 'Update hours' }).click()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))
  expect(await readingOf(page, eq.id)).toBe(500)
})

test('Read the hour meters left open does not put back a reading corrected elsewhere', async ({ page }) => {
  const { eq } = await wrongReading(page, 'RCE Meters')
  const days10 = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()
  await scopeLists(page, [eq.id], [{ id: eq.id, updatedAt: eq.hours_updated_at, shownAs: days10 }])
  await page.goto('/')
  await page.locator('.hour-meters__reminder').getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await expect(dialog.getByLabel('RCE Meters Engine, read 10 days ago')).toHaveValue('5000')

  await correctElsewhere(page, eq.id, 500)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText(changedNote('500 h', 'form'))).toBeVisible()
  await expect(dialog.getByLabel('RCE Meters Engine, read today')).toHaveValue('500')
  expect(await readingOf(page, eq.id)).toBe(500)

  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  // The meter is read now: the reminder line goes away once Home has
  // reloaded, and the row stays in the block with the fresh reading.
  await expect(page.locator('.hour-meters__reminder')).toHaveCount(0)
  await expect(page.locator('.hour-meters')).toContainText('500 h, read today')
  expect(await readingOf(page, eq.id)).toBe(500)
})

test('an hour-meter replacement left open does not record the corrected reading', async ({ page }) => {
  const { eq } = await wrongReading(page, 'RCE Replaced')
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'More actions for RCE Replaced Engine' }).click()
  await page.getByRole('menuitem', { name: 'Hour meter replaced' }).click()
  const dialog = page.getByRole('dialog', { name: 'Hour meter replaced' })
  const field = dialog.getByLabel('Old counter\'s last reading')
  await expect(field).toHaveValue('5000')

  await correctElsewhere(page, eq.id, 500)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText(changedNote('500 h', 'form'))).toBeVisible()
  await expect(field).toHaveValue('500')
  expect(await jobsOn(page, eq.id)).toHaveLength(0)

  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Which counter is the reading on?' })).toBeVisible()
  expect(await jobsOn(page, eq.id)).toMatchObject([{ hours_at: 500 }])
})

test('past work moved to another equipment does not put back that equipment\'s corrected reading', async ({ page }) => {
  const { eq, task } = await wrongReading(page, 'RCE Moved')
  const winch = await newEquipment(page, { name: 'RCE Moved Winch' })
  const job = await apiPost(page, '/spaces/my-space/interventions', { equipment_id: winch.id, exceptional_label: 'RCE greased', date: '2026-04-24' })
  await page.goto(`/s/my-space/history/${job.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit this job' })
  await dialog.getByRole('button', { name: 'Change' }).click()
  await dialog.getByLabel('Equipment', { exact: true }).selectOption({ label: 'RCE Moved Engine' })
  await dialog.getByLabel('One-off repair').uncheck()
  await dialog.getByLabel('Task', { exact: true }).selectOption({ label: task.name })
  const field = dialog.getByLabel('Hour meter', { exact: true })
  await expect(field).toHaveValue('5000')

  await correctElsewhere(page, eq.id, 500)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText(changedNote('500 h', 'form'))).toBeVisible()
  await expect(field).toHaveValue('500')
  expect(await jobsOn(page, eq.id)).toHaveLength(0)
  expect(await readingOf(page, eq.id)).toBe(500)

  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await jobsOn(page, eq.id)).toMatchObject([{ id: job.id, hours_at: 500 }])
})
