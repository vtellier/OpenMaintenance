import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: Log work's step 1, choose the jobs (doc/gui/interventions.md,
 * "Step 1: choose the jobs" and "Where it opens from") — the tasks by section in
 * urgency order, the out-of-service ones folded, the filter that never unticks,
 * the one-off repair and its equipment, the count on the Continue button, and
 * the three ways in. Saving, the result and undo belong to the next slices of
 * the issue; a `?task=` address opens step 2 here, with that task as the only
 * job (doc/gui/interventions.md, "Where it opens from").
 * Issue: #323
 */

/** The local today plus offset days, as the app's today parameter reads it. */
function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

/**
 * The jobs of the spec, under a name prefix unique to the test (the run shares
 * one database): an overdue task and a set-aside one on an old engine, an OK
 * task on a winch commissioned today, and a task on a decommissioned dinghy.
 */
async function makeJobs(page: Page, tag: string) {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: `${tag} Engine`, commissioned_at: '2020-01-01' })
  const oil = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: `${tag} Oil change`, months_interval: 1 })
  const impeller = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: `${tag} Impeller`, months_interval: 1 })
  const winch = await apiPost(page, '/spaces/my-space/equipments', { name: `${tag} Winch`, commissioned_at: day(0) })
  const grease = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: winch.id, name: `${tag} Grease`, months_interval: 12 })
  const dinghy = await apiPost(page, '/spaces/my-space/equipments', { name: `${tag} Old Dinghy`, commissioned_at: '2020-01-01', decommissioned_at: '2021-06-01' })
  const hull = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: dinghy.id, name: `${tag} Hull check`, months_interval: 12 })
  const res = await page.request.put(`${API}/tasks/${impeller.id}/set-aside?today=${day(0)}`, { data: { reason: 'part' } })
  expect(res.ok(), `PUT set-aside: ${await res.text()}`).toBeTruthy()
  return { engine, winch, dinghy, oil, grease, impeller, hull }
}

/** The row of a task, by its name. */
function row(page: Page, name: string) {
  return page.locator('.log-work__task').filter({ hasText: name })
}

/** The section a heading names. */
function section(page: Page, heading: string) {
  return page.locator('.log-work__section').filter({ has: page.getByRole('heading', { name: heading, exact: true }) })
}

/** The Continue button, whatever its count says. */
function continueButton(page: Page) {
  return page.getByRole('button', { name: /^(Tick at least one task|Continue with \d+ jobs?)$/ })
}

test('step 1 lists the tasks by section, each with its equipment and timing text', async ({ page }) => {
  await makeJobs(page, 'LW1')
  await page.goto('/s/my-space/log')

  await expect(page.getByRole('heading', { name: 'Log work', level: 1 })).toBeVisible()
  await expect(page.getByText('Tick everything you did. You give the date and place once.')).toBeVisible()

  const overdue = section(page, 'Overdue')
  await expect(overdue.locator('.log-work__task').filter({ hasText: 'LW1 Oil change' })).toBeVisible()
  await expect(row(page, 'LW1 Oil change')).toContainText('LW1 Engine')
  await expect(row(page, 'LW1 Oil change')).toContainText(/late/)
  await expect(row(page, 'LW1 Oil change').getByRole('checkbox')).not.toBeChecked()

  await expect(section(page, "Can't do yet").locator('.log-work__task').filter({ hasText: 'LW1 Impeller' })).toBeVisible()
  await expect(section(page, 'Everything else').locator('.log-work__task').filter({ hasText: 'LW1 Grease' })).toBeVisible()

  // The tasks of the decommissioned equipment are folded away until opened.
  const outOfService = section(page, 'Out of service')
  const toggle = outOfService.getByRole('button', { name: 'Out of service' })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(outOfService.locator('.log-work__task').filter({ hasText: 'LW1 Hull check' })).toHaveCount(0)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(outOfService.locator('.log-work__task').filter({ hasText: 'LW1 Hull check' })).toBeVisible()
})

test('the filter hides tasks without unticking them, and the count covers what it hides', async ({ page }) => {
  await makeJobs(page, 'LW2')
  await page.goto('/s/my-space/log')

  await row(page, 'LW2 Oil change').getByRole('checkbox').check()
  await row(page, 'LW2 Grease').getByRole('checkbox').check()
  await expect(continueButton(page)).toHaveText('Continue with 2 jobs')

  const filter = page.getByLabel('Filter tasks')
  await filter.fill('lw2 winch')
  await expect(row(page, 'LW2 Oil change')).toHaveCount(0)
  await expect(row(page, 'LW2 Grease')).toBeVisible()
  await expect(continueButton(page)).toHaveText('Continue with 2 jobs')

  await filter.fill('nothing matches this')
  await expect(page.getByText('No task matches.')).toBeVisible()
  await expect(continueButton(page)).toHaveText('Continue with 2 jobs')

  // Clearing the filter brings the rows back, still ticked.
  await filter.fill('')
  await expect(row(page, 'LW2 Oil change').getByRole('checkbox')).toBeChecked()
  await expect(row(page, 'LW2 Grease').getByRole('checkbox')).toBeChecked()
})

test('the one-off repair adds a job to the count, on the equipment picked', async ({ page }) => {
  await makeJobs(page, 'LW3')
  await page.goto('/s/my-space/log')

  await expect(continueButton(page)).toBeDisabled()
  await expect(continueButton(page)).toHaveText('Tick at least one task')

  const oneOff = page.getByLabel('One-off repair')
  await oneOff.fill('Fixed the bilge pump')
  await expect(continueButton(page)).toHaveText('Continue with 1 job')
  await expect(continueButton(page)).toBeEnabled()

  // The equipment it was on: those in service first, the decommissioned last, marked.
  const on = page.getByLabel('On', { exact: true })
  const optionTexts = await on.getByRole('option').allTextContents()
  const dinghy = optionTexts.indexOf('LW3 Old Dinghy (out of service)')
  expect(dinghy).toBeGreaterThan(optionTexts.indexOf('LW3 Engine'))
  expect(dinghy).toBeGreaterThan(optionTexts.indexOf('LW3 Winch'))
  await on.selectOption({ label: 'LW3 Winch' })

  await oneOff.fill('')
  await expect(continueButton(page)).toHaveText('Tick at least one task')
  await expect(continueButton(page)).toBeDisabled()

  await row(page, 'LW3 Oil change').getByRole('checkbox').check()
  await oneOff.fill('Fixed the bilge pump')
  await expect(continueButton(page)).toHaveText('Continue with 2 jobs')
})

test('the three ways in: nothing ticked, a task opened at step 2, an equipment\'s tasks shown', async ({ page }) => {
  const { oil, winch } = await makeJobs(page, 'LW4')

  // Log work in the navigation: nothing ticked yet.
  await page.goto('/s/my-space/log')
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(continueButton(page)).toHaveText('Tick at least one task')

  // Log work on a task page or a card of Home: that task is ticked, and the
  // screen opens at step 2 with it as the only job.
  await page.goto(`/s/my-space/log?task=${oil.id}`)
  await expect(page.locator('.log-work__job').filter({ hasText: 'LW4 Oil change' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save 1 job' })).toBeVisible()

  // Log work on the equipment page: step 1 shows that equipment's tasks only.
  await page.goto(`/s/my-space/log?equipment=${winch.id}`)
  await expect(page.getByLabel('Filter tasks')).toHaveValue('')
  await expect(row(page, 'LW4 Grease')).toBeVisible()
  await expect(row(page, 'LW4 Oil change')).toHaveCount(0)
})

test('an equipment way in selects by id: its tasks only, its section unfolded, the one-off On preset to it', async ({ page }) => {
  // 'LW15 Main engine' and 'LW15 Main engine trailer': a name filter would match both.
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW15 Main engine', commissioned_at: '2020-01-01' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LW15 Oil change', months_interval: 1 })
  const trailer = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW15 Main engine trailer', commissioned_at: '2020-01-01' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: trailer.id, name: 'LW15 Trailer lights', months_interval: 12 })
  const dinghy = await apiPost(page, '/spaces/my-space/equipments', { name: 'LW15 Old dinghy', commissioned_at: '2020-01-01', decommissioned_at: '2021-06-01' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: dinghy.id, name: 'LW15 Hull check', months_interval: 12 })

  // The engine's tasks only: the trailer's stay out, though its name contains the engine's.
  await page.goto(`/s/my-space/log?equipment=${engine.id}`)
  await expect(row(page, 'LW15 Oil change')).toBeVisible()
  await expect(row(page, 'LW15 Trailer lights')).toHaveCount(0)
  await expect(row(page, 'LW15 Hull check')).toHaveCount(0)
  // The one-off's On is preset to the equipment.
  await expect(page.getByLabel('On', { exact: true })).toHaveValue(String(engine.id))

  // A decommissioned equipment: its Out of service section is unfolded and its tasks show.
  await page.goto(`/s/my-space/log?equipment=${dinghy.id}`)
  await expect(row(page, 'LW15 Hull check')).toBeVisible()
  await expect(row(page, 'LW15 Oil change')).toHaveCount(0)
  await expect(page.getByLabel('On', { exact: true })).toHaveValue(String(dinghy.id))
})

test('a failed load says so with Try again, and a later success clears it', async ({ page, expectErrors }) => {
  await makeJobs(page, 'LW13')
  expectErrors(failedRequest('/api/spaces/my-space/tasks', 500))
  let fail = true
  await page.route(/\/api\/spaces\/my-space\/tasks/, route => {
    if (fail && route.request().method() === 'GET') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) })
    }
    return route.continue()
  })

  await page.goto('/s/my-space/log')
  // A load that fails says so in place, with Try again (doc/gui/design.md, "Layout").
  const failed = page.getByRole('alert')
  await expect(failed).toContainText('Could not load the tasks. Try again.')
  await expect(failed.getByRole('button', { name: 'Try again' })).toBeVisible()

  // Try again loads the page: a later success clears the error, and step 1 shows.
  fail = false
  await failed.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByLabel('Filter tasks')).toBeVisible()
  await expect(row(page, 'LW13 Oil change')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
