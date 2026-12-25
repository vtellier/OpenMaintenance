import { apiPost, expect, test } from '../fixtures'
import type { Locator } from '../fixtures'

/**
 * Bug: on a computer the date of a History row and of an equipment's Done
 * before row was left-aligned in its column, so a short date ended well
 * before the row's right edge. The spec puts the date on the right
 * (doc/gui/history.md, "History page"; doc/gui/equipments.md, "Equipment
 * page", "Done before"), as the approved prototype draws it: the date ends
 * at the right edge of the row. Issue: #356.
 */

/** The date's text ends at the row's right edge, not left-aligned in its column. */
async function expectDateAtRightEdge(row: Locator) {
  const date = row.locator('.history-item__date')
  await expect(date).toBeVisible()
  const rowBox = await row.boundingBox()
  const textRight = await date.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return range.getBoundingClientRect().right
  })
  expect(rowBox).not.toBeNull()
  expect(Math.abs(textRight - (rowBox!.x + rowBox!.width))).toBeLessThanOrEqual(2)
}

test('the date of a History row ends at the right edge of the row', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Date Right Edge Engine' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Date Right Edge Oil', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const row = page.locator('.history-item').filter({ hasText: 'Date Right Edge Oil' })
  await expectDateAtRightEdge(row)
})

test('the date of a Done before row ends at the right edge of the row', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Date Right Edge Winch' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Date Right Edge Grease', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const row = page.locator('.history-item').filter({ hasText: 'Date Right Edge Grease' })
  await expectDateAtRightEdge(row)
})
