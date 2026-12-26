import { readFileSync } from 'node:fs'
import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { PNG, day, saveButton, taskRow } from '../log-work-helpers'

/**
 * Flow, not a bug: a photo chosen in Log work that the browser cannot display
 * (HEIC, in most) shows as a tile with its name instead of a broken image, is
 * sent as usual, and Try again stores it once though the server kept a JPEG
 * (doc/gui/interventions.md, "Step 2" and "Saving").
 * Issue: #363
 */

// A HEIC the server can convert: Chromium cannot display it.
const HEIC = readFileSync(new URL('../../../backend/tests/testdata/x265-quad.heic', import.meta.url))

/** The names of the photos of each job of the tasks. */
async function photosOfJobs(page: Page, taskIds: number[]) {
  const jobs: { id: number, task_id: number }[] = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  return Promise.all(jobs.filter(j => taskIds.includes(j.task_id)).map(async j => {
    const files: { original_name: string }[] = await (await page.request.get(`${API}/interventions/${j.id}/files`)).json()
    return files.map(f => f.original_name)
  }))
}

test('a chosen photo the browser cannot display shows its name, and is stored once', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'HP Boat', commissioned_at: day(0) })
  const first = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'HP First', months_interval: 12 })
  const second = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'HP Second', months_interval: 12 })

  // The server takes the first upload, and its answer is lost.
  expectErrors(failedRequest(/^\/api\/interventions\/\d+\/files$/, 'net::ERR_FAILED'))
  let lost = false
  await page.route(/\/api\/interventions\/\d+\/files$/, async route => {
    if (lost || route.request().method() !== 'POST') return route.fallback()
    lost = true
    const stored = await route.fetch({ headers: { ...route.request().headers(), 'sec-fetch-site': 'same-origin' } })
    expect(stored.status()).toBe(201)
    return route.abort()
  })

  await page.goto('/s/my-space/log')
  for (const name of ['HP First', 'HP Second']) await taskRow(page, name).getByRole('checkbox').check()
  await page.getByRole('button', { name: /^Continue with/ }).click()
  await page.getByLabel('Add photos').setInputFiles([
    { name: 'IMG_0042.HEIC', mimeType: 'image/heic', buffer: HEIC },
    { name: 'seen.png', mimeType: 'image/png', buffer: PNG },
  ])

  // The tile takes the HEIC's place; the PNG shows as a picture.
  const tile = page.locator('.photo-thumb').filter({ hasText: 'IMG_0042.HEIC' })
  await expect(tile).toBeVisible()
  await expect(page.getByRole('img', { name: 'IMG_0042.HEIC' })).toHaveCount(0)
  await expect(page.getByRole('img', { name: 'seen.png' })).toBeVisible()

  await saveButton(page).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 photo could not be added')).toBeVisible()
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(dialog.getByText('1 photo could not be added')).toHaveCount(0)

  for (const names of await photosOfJobs(page, [first.id, second.id])) {
    expect(names.sort()).toEqual(['IMG_0042.jpg', 'seen.png'])
  }

  // Delete what the spec created: the test database is shared.
  await page.request.delete(`${API}/equipments/${eq.id}`)
})
