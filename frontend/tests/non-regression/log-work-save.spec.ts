import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: Log work's save (doc/gui/interventions.md, "Saving";
 * doc/data-model.md, "Logging several jobs") — the jobs saved together or
 * none, a refusal shown under the job concerned with everything kept as
 * typed, then the photos sent once each and copied to the other jobs, a
 * failed photo that does not undo the jobs, with Try again. The result's
 * next dates and Undo are pinned by log-work-result.spec.ts.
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

/** The jobs of the run's list answer, by task id or one-off label. */
function jobsOf(list: any[], ids: number[], label: string) {
  return list.filter(j => ids.includes(j.task_id) || j.exceptional_label === label)
}

test('saving logs the jobs together, then sends each photo to every job', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWS Engine', commissioned_at: '2020-01-01', tracks_hours: true, hours: 512 })
  const oil = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LWS Oil change', months_interval: 1 })
  const winch = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWS Winch', commissioned_at: day(0) })
  const grease = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: winch.id, name: 'LWS Grease', months_interval: 12 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWS Oil change').getByRole('checkbox').check()
  await taskRow(page, 'LWS Grease').getByRole('checkbox').check()
  await page.getByLabel('One-off repair').fill('LWS fixed the bilge pump')
  await page.getByLabel('On', { exact: true }).selectOption({ label: 'LWS Winch' })
  await page.getByRole('button', { name: 'Continue with 3 jobs' }).click()

  // One comment of its own, one for all, the place and the name, two photos.
  await job(page, 'LWS Oil change').getByRole('button', { name: '+ Comment' }).click()
  await job(page, 'LWS Oil change').getByLabel('Comment for this job only').fill('LWS own note')
  await page.getByLabel('Comment for all jobs').fill('LWS common note')
  await page.getByLabel('Place', { exact: true }).fill('LWS Marina')
  await page.getByLabel('Done by', { exact: true }).fill('LWS Self')
  await page.getByLabel('Add photos').setInputFiles([
    { name: 'lws-photo-1.png', mimeType: 'image/png', buffer: PNG },
    { name: 'lws-photo-2.png', mimeType: 'image/png', buffer: PNG },
  ])
  // The photos picked stay on the page until the save.
  await expect(page.getByRole('img', { name: 'lws-photo-1.png' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'lws-photo-2.png' })).toBeVisible()
  await saveButton(page).click()

  // The result dialog.
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('3 jobs logged')).toBeVisible()

  // The three jobs, saved together, each with what step 2 gave it.
  const list = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  const saved = jobsOf(list, [oil.id, grease.id], 'LWS fixed the bilge pump')
  expect(saved).toHaveLength(3)
  const oilJob = saved.find(j => j.task_id === oil.id)
  expect(oilJob.date).toBe(day(0))
  expect(oilJob.hours_at).toBe(512)
  expect(oilJob.location).toBe('LWS Marina')
  expect(oilJob.performed_by).toBe('LWS Self')
  expect(oilJob.comments).toBe('LWS own note\nLWS common note')
  const greaseJob = saved.find(j => j.task_id === grease.id)
  expect(greaseJob.hours_at).toBeNull()
  expect(greaseJob.comments).toBe('LWS common note')
  const oneOff = saved.find(j => j.exceptional_label === 'LWS fixed the bilge pump')
  expect(oneOff.equipment_id).toBe(winch.id)
  expect(oneOff.task_id).toBeNull()
  expect(oneOff.comments).toBe('LWS common note')

  // Each photo sent once, copied to the other jobs: every job has both.
  for (const j of saved) {
    const files = await (await page.request.get(`${API}/interventions/${j.id}/files`)).json()
    expect(files.map((f: any) => f.original_name).sort()).toEqual(['lws-photo-1.png', 'lws-photo-2.png'])
  }

  // Done returns Home, the page Log work was opened from being the navigation.
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/$/)
})

test('a refused save shows the reason under the job concerned and keeps everything as typed', async ({ page, expectErrors }) => {
  const tender = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWS2 Tender', commissioned_at: day(0) })
  const wash = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: tender.id, name: 'LWS2 Wash', months_interval: 12 })
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWS2 Engine', commissioned_at: '2020-01-01', tracks_hours: true, hours: 100 })
  const oil = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LWS2 Oil change', months_interval: 1 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWS2 Wash').getByRole('checkbox').check()
  await taskRow(page, 'LWS2 Oil change').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 2 jobs' }).click()

  await page.getByLabel('Place', { exact: true }).fill('LWS2 Marina')
  await page.getByLabel('Comment for all jobs').fill('LWS2 note')
  // A negative reading: the server refuses the second job, and nothing is stored.
  await page.getByLabel('LWS2 Engine, hours').fill('-5')

  expectErrors(failedRequest('/api/spaces/my-space/interventions/batch', 400))
  await saveButton(page).click()

  // The server's reason under the job concerned — the second —, not the first.
  await expect(job(page, 'LWS2 Oil change')).toContainText('Hours cannot be negative')
  await expect(job(page, 'LWS2 Wash')).not.toContainText('Hours cannot be negative')

  // Everything kept as typed, and nothing saved.
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(day(0))
  await expect(page.getByLabel('Place', { exact: true })).toHaveValue('LWS2 Marina')
  await expect(page.getByLabel('Comment for all jobs')).toHaveValue('LWS2 note')
  await expect(page.getByLabel('LWS2 Engine, hours')).toHaveValue('-5')
  const list = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  expect(jobsOf(list, [wash.id, oil.id], '')).toEqual([])

  // The reading fixed, the save goes through.
  await page.getByLabel('LWS2 Engine, hours').fill('150')
  await saveButton(page).click()
  await expect(page.getByRole('dialog').getByText('2 jobs logged')).toBeVisible()
  const after = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  expect(jobsOf(after, [wash.id, oil.id], '')).toHaveLength(2)
})

test('a photo that fails does not undo the jobs, and Try again sends it', async ({ page, expectErrors }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWS3 Boat', commissioned_at: day(0) })
  const wash = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWS3 Wash', months_interval: 12 })
  const polish = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWS3 Polish', months_interval: 12 })

  // The first photo upload is refused, as a full disk would refuse it.
  let refuseUploads = true
  await page.route(/\/api\/interventions\/\d+\/files$/, route => {
    if (refuseUploads && route.request().method() === 'POST') {
      refuseUploads = false
      return route.fulfill({ status: 500, json: { error: 'disk full' } })
    }
    return route.fallback()
  })
  expectErrors(failedRequest(/\/api\/interventions\/\d+\/files/, 500))

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWS3 Wash').getByRole('checkbox').check()
  await taskRow(page, 'LWS3 Polish').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 2 jobs' }).click()
  await page.getByLabel('Add photos').setInputFiles({ name: 'lws3-photo.png', mimeType: 'image/png', buffer: PNG })
  await saveButton(page).click()

  // The result says the photo could not be added; the jobs are saved all the same.
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('2 jobs logged')).toBeVisible()
  await expect(dialog.getByText('1 photo could not be added')).toBeVisible()
  const list = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  const saved = jobsOf(list, [wash.id, polish.id], '')
  expect(saved).toHaveLength(2)
  for (const j of saved) {
    const files = await (await page.request.get(`${API}/interventions/${j.id}/files`)).json()
    expect(files).toHaveLength(0)
  }

  // Try again sends the photo, and the server copies it to the other job.
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(dialog.getByText('1 photo could not be added')).toHaveCount(0)
  for (const j of saved) {
    const files = await (await page.request.get(`${API}/interventions/${j.id}/files`)).json()
    expect(files.map((f: any) => f.original_name)).toEqual(['lws3-photo.png'])
  }
})

test('a save whose answer never arrives says to check the history before saving again', async ({ page, expectErrors }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWS4 Boat', commissioned_at: day(0) })
  const wash = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWS4 Wash', months_interval: 12 })

  // The batch's answer never arrives, as a dropped connection would leave it.
  await page.route(/\/api\/spaces\/my-space\/interventions\/batch$/, route => route.abort())
  expectErrors(failedRequest('/api/spaces/my-space/interventions/batch', 'net::ERR_FAILED'))

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWS4 Wash').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await saveButton(page).click()

  // Not "Failed to save the jobs": the save may have gone through, and a
  // second Save would log the jobs twice.
  await expect(page.getByText('No answer from the server. Check the history before saving again.')).toBeVisible()
  await expect(page.getByText('Failed to save the jobs')).toHaveCount(0)
})

test('a refusal under a job off-screen at Save scrolls to it', async ({ page, expectErrors }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWS5 Engine', commissioned_at: '2020-01-01', tracks_hours: true, hours: 100 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'LWS5 Oil change', months_interval: 1 })
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWS5 Boat', commissioned_at: day(0) })
  for (let i = 1; i <= 9; i++) {
    await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: `LWS5 Task ${String(i).padStart(2, '0')}`, months_interval: 12 })
  }

  await page.goto('/s/my-space/log')
  // The refused job is ticked first: it is the first job, at the top of a long step 2.
  await taskRow(page, 'LWS5 Oil change').getByRole('checkbox').check()
  for (let i = 1; i <= 9; i++) {
    await taskRow(page, `LWS5 Task ${String(i).padStart(2, '0')}`).getByRole('checkbox').check()
  }
  await page.getByRole('button', { name: 'Continue with 10 jobs' }).click()
  await page.getByLabel('LWS5 Engine, hours').fill('-5')

  // At the Save bar, at the bottom of the form, the first job is off-screen.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  expectErrors(failedRequest('/api/spaces/my-space/interventions/batch', 400))
  await saveButton(page).click()

  // The server's reason shows under the job concerned, and the page scrolls to it.
  const refusal = job(page, 'LWS5 Oil change').getByRole('alert')
  await expect(refusal).toContainText('Hours cannot be negative')
  await expect(refusal).toBeInViewport()
})
