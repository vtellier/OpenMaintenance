import { apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: Log work's step 2, details (doc/gui/interventions.md,
 * "Step 2: details") — the jobs each with its equipment, Add or remove jobs
 * losing nothing, the date and its refusal, one hour-meter field per equipment
 * with the spec's warnings, the new expiry dates, a comment per job and one
 * for all, place and done by, and the Save button's disabled rule. Saving,
 * the photos, the result and undo belong to the next slices of the issue.
 * Issue: #323
 */

/** The local today plus offset days, as a date field reads it. */
function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

/** The row of a job on step 2, by its name. */
function job(page: Page, name: string) {
  return page.locator('.log-work__job').filter({ hasText: name })
}

/** The row of a task to tick on step 1, by its name. */
function taskRow(page: Page, name: string) {
  return page.locator('.log-work__task').filter({ hasText: name })
}

/** The Save button, whatever its count says. */
function saveButton(page: Page) {
  return page.getByRole('button', { name: /^Save \d+ jobs?$/ })
}

test('continuing from step 1 lists the jobs, and Add or remove jobs loses nothing', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW5 Engine', commissioned_at: '2020-01-01' })
  const oil = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LW5 Oil change', months_interval: 1 })
  const winch = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW5 Winch', commissioned_at: day(0) })
  const grease = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: winch.id, name: 'LW5 Grease', months_interval: 12 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LW5 Oil change').getByRole('checkbox').check()
  await taskRow(page, 'LW5 Grease').getByRole('checkbox').check()
  await page.getByLabel('One-off repair').fill('LW5 fixed the bilge pump')
  await page.getByRole('button', { name: 'Continue with 3 jobs' }).click()

  // The jobs, each with its equipment, the one-off repair last.
  await expect(job(page, 'LW5 Oil change')).toContainText('LW5 Engine')
  await expect(job(page, 'LW5 Grease')).toContainText('LW5 Winch')
  await expect(job(page, 'LW5 fixed the bilge pump')).toContainText('one-off repair')
  await expect(page.getByRole('button', { name: 'Add or remove jobs' })).toBeVisible()
  await expect(saveButton(page)).toHaveText('Save 3 jobs')

  // With more than one job: a comment per job, one for all, and the note.
  await expect(page.getByLabel('Comment for all jobs')).toBeVisible()
  await expect(page.getByText('The date, photos, place, name and this comment go on every job above.')).toBeVisible()
  await expect(job(page, 'LW5 Oil change').getByRole('button', { name: '+ Comment' })).toBeVisible()
  await expect(job(page, 'LW5 fixed the bilge pump').getByRole('button', { name: '+ Comment' })).toBeVisible()

  // Back to step 1 and again: nothing typed is lost.
  await page.getByLabel('Place', { exact: true }).fill('LW5 Marina')
  await page.getByRole('button', { name: 'Add or remove jobs' }).click()
  await expect(taskRow(page, 'LW5 Oil change').getByRole('checkbox')).toBeChecked()
  await expect(taskRow(page, 'LW5 Grease').getByRole('checkbox')).toBeChecked()
  await expect(page.getByLabel('One-off repair')).toHaveValue('LW5 fixed the bilge pump')
  await page.getByRole('button', { name: 'Continue with 3 jobs' }).click()
  await expect(page.getByLabel('Place', { exact: true })).toHaveValue('LW5 Marina')
  await expect(job(page, 'LW5 Oil change')).toBeVisible()
})

test('the date is today by default, after today is refused, and Save waits for the required fields', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW6 Engine', commissioned_at: '2020-01-01' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LW6 Oil change', months_interval: 1 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LW6 Oil change').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()

  const date = page.getByLabel('Date', { exact: true })
  await expect(date).toHaveValue(day(0))
  // Place and Done by are optional: the Save button is already enabled.
  await expect(page.getByLabel('Place', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Done by', { exact: true })).toBeVisible()
  await expect(saveButton(page)).toHaveText('Save 1 job')
  await expect(saveButton(page)).toBeEnabled()

  await date.fill(day(1))
  await expect(page.getByText('Cannot be after today.')).toBeVisible()
  await expect(saveButton(page)).toBeDisabled()

  await date.fill('')
  await expect(saveButton(page)).toBeDisabled()

  await date.fill(day(0))
  await expect(page.getByText('Cannot be after today.')).toHaveCount(0)
  await expect(saveButton(page)).toBeEnabled()
})

test('one hour-meter field per equipment that tracks hours, prefilled, with the warnings', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW7 Engine', commissioned_at: '2020-01-01', tracks_hours: true, hours: 512 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LW7 Oil change', months_interval: 1 })
  const winch = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW7 Winch', commissioned_at: day(0) })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: winch.id, name: 'LW7 Grease', months_interval: 12 })
  const tender = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW7 Tender', commissioned_at: day(0), tracks_hours: true })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: tender.id, name: 'LW7 Spark plugs', months_interval: 12 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LW7 Oil change').getByRole('checkbox').check()
  await taskRow(page, 'LW7 Grease').getByRole('checkbox').check()
  await taskRow(page, 'LW7 Spark plugs').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 3 jobs' }).click()

  // One field per equipment that tracks hours: prefilled, or empty when it has no reading.
  const hours = page.getByLabel('LW7 Engine, hours')
  await expect(hours).toHaveValue('512')
  await expect(page.getByLabel('LW7 Tender, hours')).toHaveValue('')
  await expect(page.getByLabel('LW7 Winch, hours')).toHaveCount(0)

  // The date moved to the past, the prefilled reading untouched: a hint asks to check it.
  await page.getByLabel('Date', { exact: true }).fill(day(-1))
  await expect(page.getByText('This is today\'s reading. What did it show that day?')).toBeVisible()

  // A lower reading warns and is accepted; the hint leaves once the field is touched.
  await hours.fill('500')
  await expect(page.getByText('This is today\'s reading. What did it show that day?')).toHaveCount(0)
  await expect(page.getByText('Lower than the current 512 h. The equipment keeps its reading.')).toBeVisible()
  await expect(saveButton(page)).toBeEnabled()

  // Back on today's date, the warning stays: the date is in the current counter period.
  await page.getByLabel('Date', { exact: true }).fill(day(0))
  await expect(page.getByText('Lower than the current 512 h. The equipment keeps its reading.')).toBeVisible()
})

test('a reading of a counter replaced since shows the hint, and no lower warning', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW8 Engine', commissioned_at: '2013-01-01', tracks_hours: true, hours: 1491 })
  await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: engine.id, exceptional_label: 'Hour-meter replaced', date: '2014-05-27', hours_at: 1434, meter_start: 0,
  })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LW8 Oil change', months_interval: 1 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LW8 Oil change').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()

  const hours = page.getByLabel('LW8 Engine, hours')
  await expect(hours).toHaveValue('1491')

  // A date before the replacement: the reading is the one of the counter in use on that date.
  await page.getByLabel('Date', { exact: true }).fill('2014-01-15')
  await expect(page.getByText('Reading of the hour meter in use on that date, replaced on 27 May 2014 at 1,434 h.')).toBeVisible()

  // A value below today's reading is not compared with it on a replaced counter.
  await hours.fill('100')
  await expect(page.getByText(/Lower than the current/)).toHaveCount(0)
  await expect(saveButton(page)).toBeEnabled()
})

test('the new expiry date of an expiry task is required, any date past included', async ({ page }) => {
  const safety = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW9 Safety', commissioned_at: day(0) })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: safety.id, name: 'LW9 Flares', kind: 'expiry' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: safety.id, name: 'LW9 Bilge pumps', months_interval: 6 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LW9 Flares').getByRole('checkbox').check()
  await taskRow(page, 'LW9 Bilge pumps').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 2 jobs' }).click()

  const expiry = page.getByLabel('LW9 Flares: new expiry date')
  await expect(expiry).toBeVisible()
  await expect(saveButton(page)).toBeDisabled()

  await expiry.fill('2020-01-01')
  await expect(saveButton(page)).toBeEnabled()
})

test('with more than one job each has its own comment; with one job the comment is plain', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW10 Engine', commissioned_at: '2020-01-01' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LW10 Oil change', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LW10 Impeller', months_interval: 1 })

  // One job: no '+ Comment', no note, the comment is plain.
  await page.goto('/s/my-space/log')
  await taskRow(page, 'LW10 Oil change').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await expect(page.getByLabel('Comment', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '+ Comment' })).toHaveCount(0)
  await expect(page.getByText('The date, photos, place, name and this comment go on every job above.')).toHaveCount(0)

  // Two jobs: '+ Comment' opens a 'Comment for this job only' on that job.
  await page.getByRole('button', { name: 'Add or remove jobs' }).click()
  await taskRow(page, 'LW10 Impeller').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 2 jobs' }).click()
  await job(page, 'LW10 Oil change').getByRole('button', { name: '+ Comment' }).click()
  const own = page.getByLabel('Comment for this job only')
  await expect(own).toHaveCount(1)
  await own.fill('LW10 own note')
  await expect(job(page, 'LW10 Impeller').getByRole('button', { name: '+ Comment' })).toBeVisible()
  await expect(page.getByLabel('Comment for all jobs')).toBeVisible()
})

test('the form is locked while a save runs', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW11 Engine', commissioned_at: '2020-01-01', tracks_hours: true, hours: 512 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LW11 Oil change', months_interval: 1 })

  // A save held back, to see the form while it runs.
  let releaseSave: () => void = () => {}
  const saveGate = new Promise<void>(resolve => { releaseSave = resolve })
  let holdSave = true
  await page.route(/\/api\/spaces\/my-space\/interventions\/batch$/, async route => {
    if (holdSave) {
      holdSave = false
      await saveGate
    }
    return route.fallback()
  })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LW11 Oil change').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await saveButton(page).click()

  // While the save runs, the whole form is locked, Add or remove jobs included.
  await expect(page.getByRole('button', { name: 'Saving...' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add or remove jobs' })).toBeDisabled()
  await expect(page.getByLabel('Date', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('LW11 Engine, hours')).toBeDisabled()
  await expect(page.getByLabel('Comment', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('Place', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('Done by', { exact: true })).toBeDisabled()

  // The save ends: the result shows and the form unlocks.
  releaseSave()
  await expect(page.getByRole('dialog').getByText('1 job logged')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add or remove jobs' })).toBeEnabled()
  await expect(page.getByLabel('Date', { exact: true })).toBeEnabled()
})

test('a step change goes to the top of the page and focuses the step\'s title', async ({ page }) => {
  // Enough tasks for both steps to be taller than the screen.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW14 Boat', commissioned_at: '2020-01-01' })
  for (let i = 1; i <= 12; i++) {
    await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `LW14 Task ${String(i).padStart(2, '0')}`, months_interval: 12 })
  }

  await page.goto('/s/my-space/log')
  for (let i = 1; i <= 12; i++) {
    await taskRow(page, `LW14 Task ${String(i).padStart(2, '0')}`).getByRole('checkbox').check()
  }

  // Scrolled down step 1, Continue opens step 2 at its top, the title focused.
  await page.evaluate(() => window.scrollTo(0, 300))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Continue with 12 jobs' }).click()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page.getByRole('heading', { name: 'Log work', level: 1 })).toBeFocused()

  // Scrolled down step 2, Add or remove jobs opens step 1 at its top too.
  await page.evaluate(() => window.scrollTo(0, 300))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Add or remove jobs' }).click()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page.getByRole('heading', { name: 'Log work', level: 1 })).toBeFocused()
})
