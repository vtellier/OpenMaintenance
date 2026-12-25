import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { PNG, day, saveButton, taskRow } from '../log-work-helpers'

/**
 * Bug: a photo or a document stored while its answer was lost was reported as
 * a failure: Log work's Try again stored it a second time, and the photo grid
 * and the documents did not show it. A refused photo of Log work gave no
 * reason (doc/gui/interventions.md, "Saving"; doc/gui/photos.md, "Photo grid"
 * and "Documents").
 * Issue: #343
 */

/**
 * Lets the server take the first POST to `url`, then loses its answer. The
 * forwarded request says it comes from the app, as the browser's own does:
 * the server refuses it otherwise, and would store nothing.
 */
async function loseAnswer(page: Page, url: RegExp) {
  let lost = false
  await page.route(url, async route => {
    if (lost || route.request().method() !== 'POST') return route.fallback()
    lost = true
    const stored = await route.fetch({ headers: { ...route.request().headers(), 'sec-fetch-site': 'same-origin' } })
    expect(stored.status()).toBe(201)
    return route.abort()
  })
}

/** Logs a job for each named task, with the photo, and waits for the result. */
async function logWithPhoto(page: Page, taskNames: string[], photo: { name: string, mimeType: string, buffer: Buffer }) {
  await page.goto('/s/my-space/log')
  for (const name of taskNames) await taskRow(page, name).getByRole('checkbox').check()
  await page.getByRole('button', { name: /^Continue with/ }).click()
  await page.getByLabel('Add photos').setInputFiles(photo)
  await saveButton(page).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/jobs? logged/)).toBeVisible()
  return dialog
}

/** The names of the photos of each job of the tasks. */
async function photosOfJobs(page: Page, taskIds: number[]) {
  const jobs: { id: number, task_id: number }[] = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  return Promise.all(jobs.filter(j => taskIds.includes(j.task_id)).map(async j => {
    const files: { original_name: string }[] = await (await page.request.get(`${API}/interventions/${j.id}/files`)).json()
    return files.map(f => f.original_name)
  }))
}

async function twoTasks(page: Page, prefix: string) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: `${prefix} Boat`, commissioned_at: day(0) })
  const first = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${prefix} First`, months_interval: 12 })
  const second = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${prefix} Second`, months_interval: 12 })
  return { eq, first, second }
}

const png = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG })

test('Try again after a lost upload answer leaves the photo once on each job', async ({ page, expectErrors }) => {
  const { first, second } = await twoTasks(page, 'PLA1')
  expectErrors(failedRequest(/^\/api\/interventions\/\d+\/files$/, 'net::ERR_FAILED'))
  await loseAnswer(page, /\/api\/interventions\/\d+\/files$/)

  const dialog = await logWithPhoto(page, ['PLA1 First', 'PLA1 Second'], png('pla1.png'))
  await expect(dialog.getByText('1 photo could not be added')).toBeVisible()
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(dialog.getByText('1 photo could not be added')).toHaveCount(0)

  expect(await photosOfJobs(page, [first.id, second.id])).toEqual([['pla1.png'], ['pla1.png']])
})

test('Try again after a lost copy answer leaves the photo once on each job', async ({ page, expectErrors }) => {
  const { first, second } = await twoTasks(page, 'PLA2')
  expectErrors(failedRequest(/^\/api\/interventions\/\d+\/files\/[^/]+\/copy$/, 'net::ERR_FAILED'))
  await loseAnswer(page, /\/api\/interventions\/\d+\/files\/[^/]+\/copy$/)

  const dialog = await logWithPhoto(page, ['PLA2 First', 'PLA2 Second'], png('pla2.png'))
  await expect(dialog.getByText('1 photo could not be added')).toBeVisible()
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(dialog.getByText('1 photo could not be added')).toHaveCount(0)

  expect(await photosOfJobs(page, [first.id, second.id])).toEqual([['pla2.png'], ['pla2.png']])
})

test('a photo of Log work refused for its size says why', async ({ page, expectErrors }) => {
  await twoTasks(page, 'PLA3')
  expectErrors(failedRequest(/^\/api\/interventions\/\d+\/files$/, 413))
  // Answered as the backend does for a photo over the cap, without pushing
  // more than 10 MB through the browser.
  await page.route(/\/api\/interventions\/\d+\/files$/, route =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 413, json: { error: 'file exceeds the 10 MB limit' } })
      : route.fallback())

  const dialog = await logWithPhoto(page, ['PLA3 First'], png('pla3.png'))

  await expect(dialog.getByText('1 photo could not be added')).toBeVisible()
  await expect(dialog.getByText('file exceeds the 10 MB limit')).toBeVisible()
})

test('the photo grid shows a photo stored while its answer was lost', async ({ page, expectErrors }) => {
  const { first } = await twoTasks(page, 'PLA4')
  const job = await apiPost(page, '/spaces/my-space/interventions', { task_id: first.id, date: day(0) })
  expectErrors(failedRequest(`/api/interventions/${job.id}/files`, 'net::ERR_FAILED'))
  await loseAnswer(page, /\/api\/interventions\/\d+\/files$/)

  await page.goto(`/s/my-space/history/${job.id}`)
  await expect(page.getByText('No photos yet.')).toBeVisible()
  await page.getByLabel('Add a photo').setInputFiles(png('pla4.png'))

  await expect(page.locator('.photo-section .flash--error')).toHaveText('Could not add the photo')
  await expect(page.locator('.photo-grid img')).toHaveCount(1)
})

test('the documents show one stored while its answer was lost', async ({ page, expectErrors }) => {
  const { eq } = await twoTasks(page, 'PLA5')
  expectErrors(failedRequest(`/api/equipments/${eq.id}/files`, 'net::ERR_FAILED'))
  await loseAnswer(page, /\/api\/equipments\/\d+\/files$/)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByText('No documents yet.')).toBeVisible()
  await page.getByLabel('Add a document').setInputFiles({ name: 'pla5-manual.txt', mimeType: 'text/plain', buffer: Buffer.from('manual') })

  await expect(page.getByText('Could not add the document')).toBeVisible()
  await expect(page.getByText('pla5-manual.txt')).toBeVisible()
})
