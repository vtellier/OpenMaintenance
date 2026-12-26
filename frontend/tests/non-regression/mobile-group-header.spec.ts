import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: on a phone a group header of the Equipment list broke even when the
 * group's name was short — the status line (the worst state of its
 * equipments, e.g. "1 overdue") was forced onto a row of its own and the ⋯
 * menu floated between the two rows — where the approved prototype keeps a
 * group's title on one line (doc/gui/design.md, "Layout"). A long name still
 * wraps its status line under it, as the review of #322 asks. Issue: #357,
 * review.
 */

test('a short group name keeps its status line and the ⋯ on the same row', async ({ page }) => {
  const group = await apiPost(page, '/spaces/my-space/groups', { name: 'Rev Winches' })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Header Port Motor', group_id: group.id })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Header Grease', kind: 'expiry', current_expiry_date: '2020-01-01' })

  await page.goto('/s/my-space/equipments')
  const header = page.locator('.equipment-group').filter({ hasText: 'Rev Winches' }).locator('.equipment-group__header')
  const toggle = header.locator('.equipment-group__toggle')
  const name = toggle.locator('.equipment-group__name')
  const status = toggle.locator('.equipment-group__line')
  const menu = header.getByRole('button', { name: 'Group actions' })
  await expect(status).toContainText('1 overdue')

  // The name, its count and the status line sit on one row: their centers
  // align (the name's box is taller, its font being 21 px against the
  // status line's 16 px).
  const nameBox = await name.boundingBox()
  const statusBox = await status.boundingBox()
  expect(nameBox).not.toBeNull()
  expect(statusBox).not.toBeNull()
  const nameCenter = nameBox!.y + nameBox!.height / 2
  const statusCenter = statusBox!.y + statusBox!.height / 2
  expect(Math.abs(nameCenter - statusCenter), 'the status line beside the name').toBeLessThanOrEqual(2)

  // The ⋯ stays on that row, not floating between two rows.
  const menuBox = await menu.boundingBox()
  const toggleBox = await toggle.boundingBox()
  expect(menuBox).not.toBeNull()
  expect(toggleBox).not.toBeNull()
  expect(Math.abs(menuBox!.y - toggleBox!.y), 'the ⋯ on the first row').toBeLessThanOrEqual(2)
})

test.describe('at 360 px', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test('a long group name still wraps its status line under the name, and the ⋯ stays on the first row', async ({ page }) => {
    const group = await apiPost(page, '/spaces/my-space/groups', { name: 'Header Long Winches' })
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Header Long Motor', group_id: group.id })
    await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Header Long Grease', kind: 'expiry', current_expiry_date: '2020-01-01' })

    await page.goto('/s/my-space/equipments')
    const header = page.locator('.equipment-group').filter({ hasText: 'Header Long Winches' }).locator('.equipment-group__header')
    const toggle = header.locator('.equipment-group__toggle')
    const name = toggle.locator('.equipment-group__name')
    const status = toggle.locator('.equipment-group__line')
    const menu = header.getByRole('button', { name: 'Group actions' })
    await expect(status).toContainText('1 overdue')

    // The status line wraps under the name (review of #322), and the name is not cut.
    const nameBox = await name.boundingBox()
    const statusBox = await status.boundingBox()
    expect(nameBox).not.toBeNull()
    expect(statusBox).not.toBeNull()
    expect(statusBox!.y, 'the status line under the name').toBeGreaterThanOrEqual(nameBox!.y + nameBox!.height - 1)
    expect(await name.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'the name is not cut').toBe(true)

    // The ⋯ aligns with the first row, not between the two.
    const menuBox = await menu.boundingBox()
    const toggleBox = await toggle.boundingBox()
    expect(menuBox).not.toBeNull()
    expect(toggleBox).not.toBeNull()
    expect(Math.abs(menuBox!.y - toggleBox!.y), 'the ⋯ on the first row').toBeLessThanOrEqual(2)
  })
})
