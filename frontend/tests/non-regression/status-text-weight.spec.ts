import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: against the approved prototype, the status texts ("32 h over",
 * "1 overdue", "15 days late") were regular weight where the prototype
 * sets them semibold (its .late rule; doc/gui/dashboard.md, "Timing text",
 * gives their texts and colors but not their weight).
 * Issue: #357, review.
 */
test('status texts take the semibold weight of the prototype', async ({ page }) => {
  const group = await apiPost(page, '/spaces/my-space/groups', { name: 'Bold Status Winches' })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Bold Status Boat', group_id: group.id })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Bold Status Grease', kind: 'expiry', current_expiry_date: '2020-01-01' })

  // Home's Do next card: the timing text (days late).
  await page.goto('/s/my-space/')
  const homeLate = page.locator('.do-next').locator('.text-late').first()
  await expect(homeLate).toBeVisible()
  await expect(homeLate).toHaveCSS('font-weight', '600')

  // The Equipment list's group header line ("1 overdue").
  await page.goto('/s/my-space/equipments')
  const line = page.locator('.equipment-group__line.text-late').first()
  await expect(line).toBeVisible()
  await expect(line).toHaveCSS('font-weight', '600')
})
