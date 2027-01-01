import { API, expect, test } from '../fixtures'
import type { Page } from '../fixtures'
import { taskRow } from '../log-work-helpers'

/**
 * Flow, not a bug: an intervention date is a plain calendar date from the
 * picker to the database and back (doc/data-model.md, "Calendar dates and
 * timestamps"). Logging 25 June shows 25 June in History and in Done before
 * on the equipment page after a reload, an edit saved without touching the
 * date keeps it, and a 12-month task is next due on 2027-06-25, whatever the
 * browser's timezone.
 * The #71 specs (date-shifts-back-east-of-utc.spec.ts and the others) pin the
 * symptoms; this one pins the end state, east and west of UTC.
 * Issue: #72
 */

async function logEditAndCheck(page: Page, label: string) {
  const equipment = `Plain Date Equipment ${label}`
  const task = `Plain Date Task ${label}`
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: equipment, tracks_hours: false },
  })
  const eq = await eqRes.json()
  const taskRes = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: task, months_interval: 12 },
  })
  const taskId = (await taskRes.json()).id

  // Log it from the global History page: "+ Log work" goes to the Log work
  // screen (#324).
  await page.goto('/s/my-space/history')
  await page.getByRole('link', { name: '+ Log work' }).click()
  await page.waitForURL('/s/my-space/log')
  await taskRow(page, task).getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await page.getByLabel('Date', { exact: true }).fill('2026-06-25')
  await page.getByRole('button', { name: 'Save 1 job' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()

  // A fresh load: everything comes from the database.
  await page.goto('/s/my-space/history')
  const historyRow = page.locator('.history-item').filter({ hasText: task })
  await expect(historyRow.locator('.history-item__date')).toHaveText('Jun 25')
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  // The program's rows no longer show the last-done date (doc/gui/tasks.md,
  // "Task row": picture, name, interval text, timing text); Done before
  // shows the job with its date instead.
  const doneBefore = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Done before', level: 2 }) })
  await expect(doneBefore.locator('.history-item').filter({ hasText: task }).locator('.history-item__date')).toHaveText('Jun 25')

  // Edit it from Done before by opening the row's past-work page, where Edit
  // lives since #356 slice 3, and save without touching the date.
  const detailRow = doneBefore.locator('.history-item').filter({ hasText: task })
  await detailRow.click()
  await page.waitForURL(/\/s\/my-space\/history\/\d+$/)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const form = page.locator('.dialog')
  await expect(form.getByLabel('Date', { exact: true })).toHaveValue('2026-06-25')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toBeHidden()
  await expect(page.locator('.past-work__done')).toContainText('Jun 25')

  // Back on the equipment page, Done before still shows 25 Jun, after a
  // reload too.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(doneBefore.locator('.history-item').filter({ hasText: task }).locator('.history-item__date')).toHaveText('Jun 25')
  await page.reload()
  await expect(doneBefore.locator('.history-item').filter({ hasText: task }).locator('.history-item__date')).toHaveText('Jun 25')

  // One year after the 25th, in the same plain-date form.
  const stored = await page.request.get(`${API}/tasks/${taskId}`)
  expect((await stored.json()).next_due_date).toBe('2027-06-25')
}

test.describe('in Europe/Paris (UTC+2 in June)', () => {
  test.use({ timezoneId: 'Europe/Paris' })

  test('an intervention logged for 25 June stays 25 June, and the task is next due 2027-06-25', async ({ page }) => {
    await page.clock.setFixedTime('2026-06-26T12:00:00Z')
    await logEditAndCheck(page, 'Paris')
  })
})

test.describe('in America/New_York (UTC-4 in June)', () => {
  test.use({ timezoneId: 'America/New_York' })

  test('an intervention logged for 25 June stays 25 June, and the task is next due 2027-06-25', async ({ page }) => {
    await page.clock.setFixedTime('2026-06-26T12:00:00Z')
    await logEditAndCheck(page, 'New York')
  })
})
