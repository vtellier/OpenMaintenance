import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: on a phone, against the approved prototype, a History row's date
 * started at the same place on the left instead of ending at the right edge
 * of the row, and the check mark sat off centre in its tile
 * (doc/gui/history.md, "History page").
 * Issue: #357, slice 5.
 *
 * Runs only in the `mobile` project (playwright.config.ts), on a Pixel 7.
 */

test("a History row's date ends at the right edge of the row and its check mark is centred on its tile", async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Mobile History Row Winch' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Mobile History Row Grease', months_interval: 12 })
  // Two jobs, one with a short date and one with a long one: a date column
  // aligned on the left would show it.
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2025-12-24' })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const rows = page.locator('.history-item')
  await expect(rows).toHaveCount(2)

  for (const row of await rows.all()) {
    const rowBox = await row.boundingBox()
    expect(rowBox).not.toBeNull()

    // The date's text ends at the row's right edge, whatever its length.
    const date = row.locator('.history-item__date')
    await expect(date).toBeVisible()
    const textRight = await date.evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().right
    })
    expect(Math.abs(textRight - (rowBox!.x + rowBox!.width)), 'the date ends at the right edge').toBeLessThanOrEqual(2)

    // The check mark is centred on its tile, both ways.
    const thumb = await row.locator('.history-item__thumb').boundingBox()
    const check = await row.locator('.history-item__check').locator('svg').boundingBox()
    expect(thumb).not.toBeNull()
    expect(check).not.toBeNull()
    expect(Math.abs(check!.x + check!.width / 2 - (thumb!.x + thumb!.width / 2)), 'the check is centred horizontally').toBeLessThanOrEqual(1)
    expect(Math.abs(check!.y + check!.height / 2 - (thumb!.y + thumb!.height / 2)), 'the check is centred vertically').toBeLessThanOrEqual(1)
  }
})
