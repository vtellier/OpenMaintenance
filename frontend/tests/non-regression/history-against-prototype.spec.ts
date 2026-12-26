import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: against the approved prototype, on a computer the History page's
 * equipment filter sat higher than From and To (which carry their labels
 * above), and the page's own "+ Log work" was a second coral button beside
 * the navigation's (doc/gui/history.md, "History page" and "Filters";
 * doc/gui/design.md, "Colors": one coral button at most in view).
 * Issue: #357, slice 5.
 */

test('on a computer the equipment filter, From and To sit aligned on one line', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Filters Aligned Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Filters Aligned Service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const select = page.getByLabel('Equipment', { exact: true })
  const from = page.getByLabel('From', { exact: true })
  const to = page.getByLabel('To', { exact: true })
  await expect(select).toBeVisible()
  await expect(from).toBeVisible()
  await expect(to).toBeVisible()

  // The three fields end on the same line: the equipment filter no longer
  // sits higher than the date fields, whose labels stand above them.
  const selectBox = await select.boundingBox()
  const fromBox = await from.boundingBox()
  const toBox = await to.boundingBox()
  expect(selectBox).not.toBeNull()
  expect(fromBox).not.toBeNull()
  expect(toBox).not.toBeNull()
  expect(Math.abs(selectBox!.y + selectBox!.height - (fromBox!.y + fromBox!.height)), 'From aligns with the equipment filter').toBeLessThanOrEqual(2)
  expect(Math.abs(selectBox!.y + selectBox!.height - (toBox!.y + toBox!.height)), 'To aligns with the equipment filter').toBeLessThanOrEqual(2)
})

test("the page's own + Log work is a secondary button, not a second coral one", async ({ page }) => {
  await page.goto('/s/my-space/history')
  const link = page.getByRole('link', { name: '+ Log work' })
  await expect(link).toBeVisible()
  // The class is the contract with style.css: secondary (mint), not main
  // (coral) — the navigation's Log work is the screen's one coral button.
  await expect(link).toHaveClass(/button--secondary/)
  await expect(link).not.toHaveClass(/button--main/)
})

test('on a computer the equipment filter is as tall as From and To', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Filter Height Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Filter Height Service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const select = page.getByLabel('Equipment', { exact: true })
  const from = page.getByLabel('From', { exact: true })
  const to = page.getByLabel('To', { exact: true })
  await expect(select).toBeVisible()
  await expect(from).toBeVisible()
  await expect(to).toBeVisible()

  // The prototype's fields are at least 48 px high (its .f input/select
  // min-height); a date input grows a little past it with 16 px text, as
  // the prototype's own would. The three sit within 2 px of each other —
  // the select was 37 px against the date fields' 43 px (issue #357,
  // review).
  const heights: number[] = []
  for (const [what, field] of [['the equipment filter', select], ['From', from], ['To', to]] as const) {
    const box = await field.boundingBox()
    expect(box, what).not.toBeNull()
    expect(box!.height, what).toBeGreaterThanOrEqual(47)
    heights.push(box!.height)
  }
  expect(Math.max(...heights) - Math.min(...heights), 'the three fields within 2 px of each other').toBeLessThanOrEqual(2)
})
