import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import { day, scopeLists } from '../home-helpers'
import type { Page } from '../fixtures'

/**
 * Bug: Give the missing dates and Read the hour meters dropped typed values
 * without a word. After a refused save the form took the refused values as
 * its starting point, so closing it asked nothing; and At how many hours
 * filled without its Last done was dropped by a save that closed the form
 * (doc/gui/tasks.md, "Give the missing dates"; doc/gui/design.md, "Common
 * parts": Form).
 * Issue: #347
 */

const HOURS_NEED_THEIR_DATE = 'Give the Last done date too, or leave this empty.'

/** Answers every write on the path with a refusal, and lets the reads through. */
async function refuse(page: Page, path: string, reason: string) {
  await page.route(`**${path}`, route =>
    route.request().method() === 'GET'
      ? route.continue()
      : route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: reason }) }))
}

test('Escape after a refused date on a task page asks before closing', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'RV Task Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'RV Task Oil', months_interval: 12 })
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 400))
  await refuse(page, '/api/spaces/my-space/interventions', 'Refused for the test')

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'RV Task Oil' })
  const lastDone = dialog.getByLabel('Last done', { exact: true })
  await lastDone.fill(day(-30))
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText('Refused for the test')).toBeVisible()

  await page.keyboard.press('Escape')
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Keep editing' }).click()
  await expect(lastDone).toHaveValue(day(-30))
})

test('Cancel after a refused date from Home asks before closing', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'RV Home Boat' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'RV Home Oil', months_interval: 12 })
  await scopeLists(page, [eq.id])
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 400))
  await refuse(page, '/api/spaces/my-space/interventions', 'Refused for the test')

  await page.goto('/')
  await page.locator('.may-be-overdue').getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'RV Home Oil' })
  const lastDone = dialog.getByLabel('Last done', { exact: true })
  await lastDone.fill(day(-30))
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText('Refused for the test')).toBeVisible()

  await dialog.getByRole('button', { name: 'Cancel' }).click()
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Leave' }).click()
  await expect(dialog).toHaveCount(0)
})

test('Escape after a refused reading in Read the hour meters asks before closing', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'RV Meter Engine', tracks_hours: true, hours: 100 })
  const stale = new Date(Date.now() - 12 * 24 * 60 * 60 * 1000).toISOString()
  await scopeLists(page, [eq.id], [{ id: eq.id, updatedAt: eq.hours_updated_at, shownAs: stale }])
  expectErrors(failedRequest(`/api/equipments/${eq.id}/hours`, 400))
  await refuse(page, `/api/equipments/${eq.id}/hours`, 'Refused for the test')

  await page.goto('/')
  await page.locator('.hour-meters').getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  const reading = dialog.getByLabel('RV Meter Engine, read 12 days ago')
  await reading.fill('150')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText('Refused for the test')).toBeVisible()

  await page.keyboard.press('Escape')
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Keep editing' }).click()
  await expect(reading).toHaveValue('150')
})

test('Save waits on a task page while hours have no date, and says so', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'RV Hours Boat', tracks_hours: true })
  const task = await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: eq.id, name: 'RV Hours Impeller', months_interval: 12, hours_interval: 100,
  })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'RV Hours Impeller' })
  const save = dialog.getByRole('button', { name: 'Save' })

  await dialog.getByLabel('Hour meter now', { exact: true }).fill('500')
  await expect(save).toBeEnabled()
  await dialog.getByLabel('At how many hours', { exact: true }).fill('420')
  await expect(save).toBeDisabled()
  await expect(dialog.getByText(HOURS_NEED_THEIR_DATE)).toBeVisible()

  await dialog.getByLabel('Last done', { exact: true }).fill(day(-30))
  await expect(dialog.getByText(HOURS_NEED_THEIR_DATE)).toHaveCount(0)
  await save.click()
  await expect(dialog).toHaveCount(0)
  const interventions = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  expect(interventions.find((i: { task_id: number }) => i.task_id === task.id).hours_at).toBe(420)
})

test('Save waits on Home while hours have no date, and says so', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'RV Home Hours Boat', tracks_hours: true })
  await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: eq.id, name: 'RV Home Hours Impeller', months_interval: 12, hours_interval: 100,
  })
  await scopeLists(page, [eq.id])

  await page.goto('/')
  await page.locator('.may-be-overdue').getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'RV Home Hours Impeller' })

  await dialog.getByLabel('Hour meter now', { exact: true }).fill('500')
  await dialog.getByLabel('At how many hours', { exact: true }).fill('420')
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await expect(dialog.getByText(HOURS_NEED_THEIR_DATE)).toBeVisible()
})
