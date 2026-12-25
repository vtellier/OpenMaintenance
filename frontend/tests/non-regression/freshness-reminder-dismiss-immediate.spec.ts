import { apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Bug: clicking "Same hours" on the dashboard freshness reminder keeps the stale
 *      row visible — the user had to refresh the page for the notification to disappear.
 * Fixed in: open (issue #34)
 * Since #325 slice 2 the reminder is Home's Hour meters block and "Same hours"
 * is its form's prefilled field: saving the same reading must take the
 * equipment out of the block at once, without a page reload
 * (doc/gui/dashboard.md, "Hour meters").
 */

/**
 * Answers the equipment and task lists with only the given equipment's own
 * data, read through to the real API, showing its reading 10 days old as long
 * as it is the stored one: the reading saved below passes through unchanged.
 */
async function scopeLists(page: Page, eq: { id: number; hours_updated_at: string }) {
  const staleAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()
  await page.route(/\/api\/spaces\/[^/]+\/(equipments|tasks)(\?.*)?$/, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const list = await response.json()
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/equipments')) {
      const scoped = list.filter((e: { id: number }) => e.id === eq.id)
      for (const e of scoped) {
        if (e.hours_updated_at === eq.hours_updated_at) e.hours_updated_at = staleAt
      }
      return route.fulfill({ response, json: scoped })
    }
    return route.fulfill({ response, json: list.filter((t: { equipment_id: number }) => t.equipment_id === eq.id) })
  })
}

test('saving the same reading takes the equipment out of the block immediately, without a page reload', async ({ page }) => {
  // Arrange: equipment with a reading, shown 10 days old. Entering it marked
  // it fresh, so the browser is shown that first reading as stale. The
  // reading the form saves passes through unchanged.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Freshness Dismiss Equipment', tracks_hours: true, hours: 120 })
  await scopeLists(page, eq)

  await page.goto('/')

  // The equipment is in the Hour meters block before the action.
  const block = page.locator('.hour-meters')
  await expect(block).toContainText('Freshness Dismiss Equipment 10 days ago')

  // Act: confirm the same reading through the block's one form.
  await block.getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await expect(dialog.getByLabel('Freshness Dismiss Equipment, read 10 days ago')).toHaveValue('120')
  await dialog.getByRole('button', { name: 'Save' }).click()

  // Assert: the equipment leaves the block immediately — no page reload needed.
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  await expect(page.locator('.hour-meters')).toHaveCount(0)
})
