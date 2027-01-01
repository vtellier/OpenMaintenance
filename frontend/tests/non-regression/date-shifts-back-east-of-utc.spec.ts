import { API, expect, test } from '../fixtures'
import { taskRow } from '../log-work-helpers'

/**
 * Bug: east of UTC, a saved calendar date displays one day early, and each
 * edit-and-save moves it back another day (issue #71).
 * Cause: the intervention date is sent as local midnight (2026-05-13 in Paris
 * becomes 2026-05-12T22:00:00Z) but read back with UTC getters. The
 * commissioning date is sent as local noon, which is already the previous UTC
 * day at UTC+13 and UTC+14.
 * Fixed in: open
 */

test.describe('in Europe/Paris (UTC+2 in May)', () => {
  test.use({ timezoneId: 'Europe/Paris' })

  test('an intervention date shows as picked on every page, before and after an edit', async ({ page }) => {
    await page.clock.setFixedTime('2026-06-21T12:00:00Z')
    const equipment = 'East of UTC Intervention Equipment'
    const task = 'East of UTC Intervention Task'
    const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
      data: { name: equipment, tracks_hours: false },
    })
    const eq = await eqRes.json()
    await page.request.post(`${API}/spaces/my-space/tasks`, {
      data: { equipment_id: eq.id, name: task, months_interval: 6 },
    })

    // Log the intervention from the global History page: "+ Log work" goes
    // to the Log work screen (#324).
    await page.goto('/s/my-space/history')
    await page.getByRole('link', { name: '+ Log work' }).click()
    await page.waitForURL('/s/my-space/log')
    await taskRow(page, task).getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Continue with 1 job' }).click()
    await page.getByLabel('Date', { exact: true }).fill('2026-05-13')
    await page.getByRole('button', { name: 'Save 1 job' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()

    await page.goto('/s/my-space/history')
    const historyRow = page.locator('.history-item').filter({ hasText: task })
    await expect(historyRow.locator('.history-item__date')).toHaveText('May 13')

    // Edit it from Done before — the old History address opens the page there
    // — by opening the row's past-work page, where Edit lives since #356
    // slice 3, and save without changes.
    await page.goto(`/s/my-space/equipments/${eq.id}/history`)
    const detailRow = page.locator('.history-item').filter({ hasText: task })
    await expect(detailRow.locator('.history-item__date')).toHaveText('May 13')
    await detailRow.click()
    await page.waitForURL(/\/s\/my-space\/history\/\d+$/)
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    const form = page.locator('.dialog')
    await expect(form.getByLabel('Date', { exact: true })).toHaveValue('2026-05-13')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toBeHidden()
    // The past-work page reloads on the saved job, its Done on line unchanged.
    await expect(page.locator('.past-work__done')).toContainText('May 13')

    // The other pages that show it agree. The Equipments list no longer does:
    // its card carries one line on how the equipment stands (#322).
    await page.goto(`/s/my-space/equipments/${eq.id}`)
    // The date shows in Done before (the row's "Last:" line of before #322 is gone).
    const doneRow = page.locator('.history-item').filter({ hasText: task })
    await expect(doneRow.locator('.history-item__date')).toHaveText('May 13')
    await page.goto('/s/my-space/history')
    await expect(historyRow.locator('.history-item__date')).toHaveText('May 13')
  })
})

test.describe('in Pacific/Kiritimati (UTC+14)', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' })

  test('a commissioning date shows as picked, before and after an edit', async ({ page }) => {
    const equipment = 'East of UTC Commissioning Equipment'

    await page.goto('/s/my-space/equipments')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    const form = page.getByRole('dialog', { name: 'Add equipment' })
    await form.getByPlaceholder('e.g. Main Engine').fill(equipment)
    await form.getByLabel('In service since').fill('2024-05-01')
    await form.getByRole('button', { name: 'Save' }).click()
    // Saving a new equipment opens its page (#322).
    await page.waitForURL(/\/s\/my-space\/equipments\/\d+$/)
    // The date shows in the About part (the detail header of before #322 is gone).
    const about = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'About', level: 2 }) })
    await expect(about).toContainText('In service since')
    await expect(about).toContainText('May 1, 2024')

    // Edit the equipment and save without changes.
    await page.getByRole('link', { name: 'Edit', exact: true }).click()
    await expect(page.getByLabel('In service since')).toHaveValue('2024-05-01')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(about).toContainText('In service since')
    await expect(about).toContainText('May 1, 2024')
  })
})
