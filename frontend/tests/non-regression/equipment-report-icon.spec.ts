import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: against the approved prototype, the equipment page's Report button
 * lacked the printer icon the prototype draws before its label (its
 * ic('print') + "Report"; doc/gui/equipments.md, "Equipment page", shows
 * the button without naming an icon).
 * Issue: #357, review.
 */
test('the equipment page Report link carries the printer icon', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Report Icon Boat' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Report Icon Service', months_interval: 12 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const report = page.getByRole('link', { name: 'Report', exact: true })
  await expect(report).toBeVisible()
  // The prototype draws ic('print') + "Report"; the icon is aria-hidden, so
  // the link's accessible name stays "Report".
  await expect(report.locator('.icon')).toHaveCount(1)
})
