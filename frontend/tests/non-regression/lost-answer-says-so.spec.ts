import { apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { saveButton, taskRow } from '../log-work-helpers'

/**
 * Bug: a save could go through on the server while its answer was lost on the
 * way back, or was replaced by a proxy's error page; the form only said it
 * failed, so saving again did it twice. It now says that no answer came and
 * where to check before saving again (doc/gui/interventions.md, "Saving";
 * doc/gui/tasks.md, "Task form" and "Give the missing dates").
 * Issue: #342
 */

/**
 * Lets the server take the first write to `url`, then loses its answer. The
 * forwarded request says it comes from the app, as the browser's own does:
 * the server refuses it otherwise, and would store nothing.
 */
async function loseAnswer(page: Page, url: RegExp, how: 'dropped' | 'gateway') {
  let lost = false
  await page.route(url, async route => {
    if (lost || route.request().method() === 'GET') return route.fallback()
    lost = true
    const stored = await route.fetch({ headers: { ...route.request().headers(), 'sec-fetch-site': 'same-origin' } })
    expect(stored.status()).toBe(201)
    if (how === 'dropped') return route.abort()
    return route.fulfill({ status: 504, contentType: 'text/html', body: '<h1>504 Gateway Time-out</h1>' })
  })
}

const noAnswer = (where: string) => `No answer from the server. Check ${where} before saving again.`

test('Log work behind a proxy that answers 504', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'LAS Log Boat' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'LAS Log Task', months_interval: 12 })
  expectErrors(failedRequest('/api/spaces/my-space/interventions/batch', 504))
  await loseAnswer(page, /\/api\/spaces\/my-space\/interventions\/batch$/, 'gateway')

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LAS Log Task').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await saveButton(page).click()

  await expect(page.getByText(noAnswer('the history'))).toBeVisible()
})

test('a new task whose answer is lost', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'LAS Task Boat' })
  expectErrors(failedRequest('/api/spaces/my-space/tasks', 'net::ERR_FAILED'))
  await loseAnswer(page, /\/api\/spaces\/my-space\/tasks(\?|$)/, 'dropped')

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'New task in the program' })
  await form.getByLabel('Name *').fill('LAS New Task')
  await form.getByLabel('Every, in months').fill('6')
  await form.getByRole('button', { name: 'Save' }).click()

  await expect(form.getByText(noAnswer('the maintenance program'))).toBeVisible()
  await expect(form.getByLabel('Name *')).toHaveValue('LAS New Task')
})

test('Give the missing dates, the answer lost', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'LAS Dates Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'LAS Dates Task', months_interval: 12 })
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 'net::ERR_FAILED'))
  await loseAnswer(page, /\/api\/spaces\/my-space\/interventions(\?|$)/, 'dropped')

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Give a date' }).click()
  const form = page.getByRole('dialog', { name: 'LAS Dates Task' })
  await form.getByLabel('Last done', { exact: true }).fill('2026-04-24')
  await form.getByRole('button', { name: 'Save' }).click()

  await expect(form.getByText(noAnswer('the history'))).toBeVisible()
  await expect(form.getByLabel('Last done', { exact: true })).toHaveValue('2026-04-24')
})

test('Add equipment, the answer lost', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/spaces/my-space/equipments', 'net::ERR_FAILED'))
  await loseAnswer(page, /\/api\/spaces\/my-space\/equipments(\?|$)/, 'dropped')

  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Add equipment' })
  await form.getByPlaceholder('e.g. Main Engine').fill('LAS Added Boat')
  await form.getByRole('button', { name: 'Save' }).click()

  await expect(form.getByText(noAnswer('the equipment list'))).toBeVisible()
})

test('an hour-meter replacement, the answer lost', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'LAS Meter Boat', tracks_hours: true, hours: 1434 })
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 'net::ERR_FAILED'))
  await loseAnswer(page, /\/api\/spaces\/my-space\/interventions(\?|$)/, 'dropped')

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Hour meter replaced' }).click()
  const form = page.getByRole('dialog', { name: 'Hour meter replaced' })
  await form.getByRole('button', { name: 'Save' }).click()

  await expect(form.getByText(noAnswer('the history'))).toBeVisible()
})
