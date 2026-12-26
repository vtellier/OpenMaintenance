import { apiPost, expect, test } from '../fixtures'

/**
 * Bug: on a phone, pages other than Home had 32 px side margins (16 px of
 * the width calc plus 16 px of padding) where Home keeps the approved
 * prototype's 20 px, so "Maintenance program" wrapped
 * (doc/gui/design.md, "Layout").
 * Issue: #357, slice 5.
 *
 * Runs only in the `mobile` project (playwright.config.ts), on a Pixel 7
 * (412 px wide).
 */

test('every phone page keeps 20 px side margins, as Home does', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Mobile Margins Engine', description: 'Mobile Margins notes' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Mobile Margins Oil', months_interval: 12 })

  for (const [path, heading] of [
    ['/s/my-space/history', 'History'],
    ['/s/my-space/log', 'Log work'],
    ['/s/my-space/equipments', 'Equipment'],
    [`/s/my-space/equipments/${eq.id}`, 'Mobile Margins Engine'],
    [`/s/my-space/tasks/${task.id}`, 'Mobile Margins Oil'],
    ['/settings', 'Settings'],
  ] as const) {
    await page.goto(path)
    // The h1 of the real page only: TaskPage's loading state (PageLoading)
    // shows the task's name in an h1 of its own, which a bare getByRole would
    // measure just before the loaded page replaces it — boundingBox() then
    // returns null on the swapped node. Every page wraps its real content in
    // section.page, PageLoading in section.page-loading.
    const h1 = page.locator('section.page').getByRole('heading', { name: heading, level: 1 })
    await expect(h1).toBeVisible()
    // Retry the measurement: a re-render can still swap the node between the
    // visibility check and boundingBox(), which returns null on a detached
    // node.
    await expect(async () => {
      const box = await h1.boundingBox()
      expect(box).not.toBeNull()
      expect(Math.abs(box!.x - 20), `${path} starts 20 px from the left edge`).toBeLessThanOrEqual(1)
    }).toPass()
  }
})
