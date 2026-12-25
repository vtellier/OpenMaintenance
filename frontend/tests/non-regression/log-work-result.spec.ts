import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: Log work's result and Undo (doc/gui/interventions.md, "The
 * result" and "Undo"; doc/data-model.md, "Logging several jobs") — the result
 * dialog: each task with its next date or how late it still is, a one-off
 * repair in the history, Done back to the page Log work was opened from; and
 * Undo, which takes the jobs and their photos back, puts back what they
 * changed and returns to step 2 with everything as typed, refused with its
 * words when something changed since. The save itself is pinned by
 * log-work-save.spec.ts.
 * Issue: #323
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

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

/** The line of a saved job in the result dialog, by its name. */
function resultLine(page: Page, name: string) {
  return page.locator('.log-work__result-line').filter({ hasText: name })
}

/** The jobs of the run's list answer, by task id or one-off label. */
function jobsOf(list: any[], ids: number[], label: string) {
  return list.filter(j => ids.includes(j.task_id) || j.exceptional_label === label)
}

test('a day of three jobs is logged, undone and logged again, everything as typed', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWR Engine', commissioned_at: '2020-01-01', tracks_hours: true, hours: 512 })
  const oil = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LWR Oil change', months_interval: 1 })
  const winch = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWR Winch', commissioned_at: day(0) })
  const grease = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: winch.id, name: 'LWR Grease', months_interval: 12 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWR Oil change').getByRole('checkbox').check()
  await taskRow(page, 'LWR Grease').getByRole('checkbox').check()
  await page.getByLabel('One-off repair').fill('LWR fixed the bilge pump')
  await page.getByLabel('On', { exact: true }).selectOption({ label: 'LWR Winch' })
  await page.getByRole('button', { name: 'Continue with 3 jobs' }).click()

  // One comment of its own, one for all, a raised reading, the place and the name, two photos.
  await job(page, 'LWR Oil change').getByRole('button', { name: '+ Comment' }).click()
  await job(page, 'LWR Oil change').getByLabel('Comment for this job only').fill('LWR own note')
  await page.getByLabel('Comment for all jobs').fill('LWR common note')
  await page.getByLabel('LWR Engine, hours').fill('600')
  await page.getByLabel('Place', { exact: true }).fill('LWR Marina')
  await page.getByLabel('Done by', { exact: true }).fill('LWR Self')
  await page.getByLabel('Add photos').setInputFiles([
    { name: 'lwr-photo-1.png', mimeType: 'image/png', buffer: PNG },
    { name: 'lwr-photo-2.png', mimeType: 'image/png', buffer: PNG },
  ])
  await saveButton(page).click()

  // The result: each task with its next date, the one-off repair in the history.
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('3 jobs logged')).toBeVisible()
  await expect(resultLine(page, 'LWR Oil change')).toContainText('LWR Engine')
  await expect(resultLine(page, 'LWR Oil change')).toContainText(/Next: /)
  await expect(resultLine(page, 'LWR Grease')).toContainText(/Next: /)
  await expect(resultLine(page, 'LWR fixed the bilge pump')).toContainText('In the history')

  // The three jobs saved, each with both photos, the reading raised.
  const list = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  const saved = jobsOf(list, [oil.id, grease.id], 'LWR fixed the bilge pump')
  expect(saved).toHaveLength(3)
  for (const j of saved) {
    const files = await (await page.request.get(`${API}/interventions/${j.id}/files`)).json()
    expect(files.map((f: any) => f.original_name).sort()).toEqual(['lwr-photo-1.png', 'lwr-photo-2.png'])
  }
  expect((await (await page.request.get(`${API}/equipments/${engine.id}`)).json()).hours).toBe(600)

  // Undo: the jobs and their photos go, what they changed is put back, and
  // step 2 comes back with everything as typed.
  await dialog.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(day(0))
  await expect(job(page, 'LWR Oil change').getByLabel('Comment for this job only')).toHaveValue('LWR own note')
  await expect(page.getByLabel('Comment for all jobs')).toHaveValue('LWR common note')
  await expect(page.getByLabel('LWR Engine, hours')).toHaveValue('600')
  await expect(page.getByLabel('Place', { exact: true })).toHaveValue('LWR Marina')
  await expect(page.getByLabel('Done by', { exact: true })).toHaveValue('LWR Self')
  await expect(page.getByRole('img', { name: 'lwr-photo-1.png' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'lwr-photo-2.png' })).toBeVisible()
  const afterUndo = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  expect(jobsOf(afterUndo, [oil.id, grease.id], 'LWR fixed the bilge pump')).toEqual([])
  expect((await (await page.request.get(`${API}/equipments/${engine.id}`)).json()).hours).toBe(512)

  // Logged again from the same step 2: the jobs and the photos come back.
  await saveButton(page).click()
  await expect(page.getByRole('dialog').getByText('3 jobs logged')).toBeVisible()
  const again = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  const savedAgain = jobsOf(again, [oil.id, grease.id], 'LWR fixed the bilge pump')
  expect(savedAgain).toHaveLength(3)
  for (const j of savedAgain) {
    const files = await (await page.request.get(`${API}/interventions/${j.id}/files`)).json()
    expect(files.map((f: any) => f.original_name).sort()).toEqual(['lwr-photo-1.png', 'lwr-photo-2.png'])
  }
  expect((await (await page.request.get(`${API}/equipments/${engine.id}`)).json()).hours).toBe(600)

  // Done returns Home, the page Log work was opened from being the navigation.
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/$/)
})

test('Undo refuses with its words when something changed since, and changes nothing', async ({ page, expectErrors }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWR2 Engine', commissioned_at: '2020-01-01', tracks_hours: true, hours: 100 })
  const oil = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LWR2 Oil change', months_interval: 1 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWR2 Oil change').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await page.getByLabel('LWR2 Engine, hours').fill('150')
  await saveButton(page).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()

  // A later reading, as another tab would leave it: the undo would put back 100.
  const raised = await page.request.put(`${API}/equipments/${engine.id}/hours`, { data: { hours: 200 } })
  expect(raised.ok()).toBeTruthy()

  expectErrors(failedRequest('/api/spaces/my-space/interventions/undo', 409))
  await dialog.getByRole('button', { name: 'Undo', exact: true }).click()

  // It changes nothing and says so; the job and the later reading stay.
  await expect(dialog.getByText('Something changed since. Delete these jobs from the history instead.')).toBeVisible()
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  const list = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  expect(jobsOf(list, [oil.id], '')).toHaveLength(1)
  expect((await (await page.request.get(`${API}/equipments/${engine.id}`)).json()).hours).toBe(200)
})

test('a job logged with an old date shows how late the task still is', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWR3 Boat', commissioned_at: '2020-01-01' })
  const wash = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWR3 Wash', months_interval: 1 })
  const polish = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWR3 Polish', months_interval: 12 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWR3 Wash').getByRole('checkbox').check()
  await taskRow(page, 'LWR3 Polish').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 2 jobs' }).click()
  // Both jobs dated three months ago: the wash's next date is two months ago.
  await page.getByLabel('Date', { exact: true }).fill(day(-90))
  await saveButton(page).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('2 jobs logged')).toBeVisible()
  await expect(resultLine(page, 'LWR3 Wash')).toContainText(/Still \d+ days late/)
  await expect(resultLine(page, 'LWR3 Polish')).toContainText(/Next: /)
})

test('Undo, Done and Try again wait while a retry or an undo runs', async ({ page, expectErrors }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWR4 Boat', commissioned_at: day(0) })
  const wash = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWR4 Wash', months_interval: 12 })

  // The photo uploads fail, as a full disk would refuse them. One retry is
  // held back and fails again, so a photo stays owed.
  let mode: 'fail' | 'gateFail' | 'pass' = 'fail'
  let releaseGate: () => void = () => {}
  let gate: Promise<void> = Promise.resolve()
  await page.route(/\/api\/interventions\/\d+\/files$/, async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    if (mode === 'fail') return route.fulfill({ status: 500, json: { error: 'disk full' } })
    if (mode === 'gateFail') {
      mode = 'pass'
      await gate
      return route.fulfill({ status: 500, json: { error: 'disk full' } })
    }
    return route.fallback()
  })
  expectErrors(failedRequest(/\/api\/interventions\/\d+\/files/, 500))

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWR4 Wash').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await page.getByLabel('Add photos').setInputFiles([
    { name: 'lwr4-a.png', mimeType: 'image/png', buffer: PNG },
    { name: 'lwr4-b.png', mimeType: 'image/png', buffer: PNG },
  ])
  await saveButton(page).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  await expect(dialog.getByText('2 photos could not be added')).toBeVisible()

  // A retry held back: Try again, Undo and Done wait while it runs.
  mode = 'gateFail'
  gate = new Promise<void>(resolve => { releaseGate = resolve })
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(dialog.getByRole('button', { name: 'Trying again...' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeDisabled()

  // The retry ends with one photo still owed: the buttons come back.
  releaseGate()
  await expect(dialog.getByText('1 photo could not be added')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Try again' })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeEnabled()

  // An undo held back: Undo, Done and Try again wait while it runs.
  let releaseUndo: () => void = () => {}
  const undoGate = new Promise<void>(resolve => { releaseUndo = resolve })
  let holdUndo = true
  await page.route(/\/api\/spaces\/my-space\/interventions\/undo$/, async route => {
    if (holdUndo) {
      holdUndo = false
      await undoGate
    }
    return route.fallback()
  })
  await dialog.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Undoing...' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Try again' })).toBeDisabled()

  // The undo ends: the dialog closes and step 2 comes back with everything as typed.
  releaseUndo()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(day(0))
})

test('the result dialog takes the focus, and Escape answers Done', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWR5 Boat', commissioned_at: day(0) })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWR5 Wash', months_interval: 12 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWR5 Wash').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await saveButton(page).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  // The dialog takes the focus when it opens, as the app's other dialogs do.
  await expect(dialog).toBeFocused()

  // Escape answers Done: back to the page Log work was opened from, Home here.
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/s\/my-space\/$/)
})
