import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { PNG, day, saveButton, taskRow } from '../log-work-helpers'

/**
 * Flow, not a bug: Try again in Log work tells the photos apart by the
 * upload key the browser made when each was chosen (#363), not by
 * downloading the stored bytes. Two photos of the same bytes are two
 * photos. Prior art: photo-lost-answer.spec.ts (doc/gui/interventions.md,
 * "Saving").
 * Issue: #363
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

/** The names of the photos of each job of the tasks. */
async function photosOfJobs(page: Page, taskIds: number[]) {
  const jobs: { id: number, task_id: number }[] = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  return Promise.all(jobs.filter(j => taskIds.includes(j.task_id)).map(async j => {
    const files: { original_name: string }[] = await (await page.request.get(`${API}/interventions/${j.id}/files`)).json()
    return files.map(f => f.original_name)
  }))
}

test('two photos of the same bytes both reach every job, one answer lost', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'UK Boat', commissioned_at: day(0) })
  const first = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'UK First', months_interval: 12 })
  const second = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'UK Second', months_interval: 12 })
  expectErrors(failedRequest(/^\/api\/interventions\/\d+\/files$/, 'net::ERR_FAILED'))
  await loseAnswer(page, /\/api\/interventions\/\d+\/files$/)

  await page.goto('/s/my-space/log')
  for (const name of ['UK First', 'UK Second']) await taskRow(page, name).getByRole('checkbox').check()
  await page.getByRole('button', { name: /^Continue with/ }).click()
  // Two picks of the very same bytes: only their upload keys tell them apart.
  await page.getByLabel('Add photos').setInputFiles([
    { name: 'same-a.png', mimeType: 'image/png', buffer: PNG },
    { name: 'same-b.png', mimeType: 'image/png', buffer: PNG },
  ])
  await saveButton(page).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/jobs? logged/)).toBeVisible()
  // The first upload's answer was lost: one photo could not be added.
  await expect(dialog.getByText('1 photo could not be added')).toBeVisible()
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(dialog.getByText('1 photo could not be added')).toHaveCount(0)

  // Both photos are on each job: the keys told them apart, the bytes would not have.
  for (const names of await photosOfJobs(page, [first.id, second.id])) {
    expect(names.sort()).toEqual(['same-a.png', 'same-b.png'])
  }

  // Delete what the spec created: the test database is shared.
  await page.request.delete(`${API}/equipments/${eq.id}`)
})
