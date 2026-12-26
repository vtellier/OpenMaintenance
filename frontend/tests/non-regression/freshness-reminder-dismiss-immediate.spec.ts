import { apiPost, expect, test } from '../fixtures'
import { scopeLists } from '../home-helpers'

/**
 * Bug: clicking "Same hours" on the dashboard freshness reminder kept the stale
 *      row visible — the user had to refresh the page for the notification to disappear.
 * Fixed in: open (issue #34)
 * Since #355 the reminder is the line at the top of Home's Hour meters block
 * and "Same hours" is its form's prefilled field: saving the same reading must
 * take the equipment out of the reminder at once, without a page reload, its
 * row staying in the block with the fresh reading (doc/gui/dashboard.md,
 * "Hour meters").
 */

test('saving the same reading takes the equipment out of the reminder immediately, without a page reload', async ({ page }) => {
  // Arrange: equipment with a reading, shown 10 days old. Entering it marked
  // it fresh, so the browser is shown that first reading as stale. The
  // reading the form saves passes through unchanged.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Freshness Dismiss Equipment', tracks_hours: true, hours: 120 })
  const staleAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()
  await scopeLists(page, [eq.id], [{ id: eq.id, updatedAt: eq.hours_updated_at, shownAs: staleAt }])

  await page.goto('/')

  // The equipment is in the Hour meters block before the action, its reading
  // shown 10 days old, and the reminder line names it.
  const block = page.locator('.hour-meters')
  await expect(block).toContainText('Freshness Dismiss Equipment')
  await expect(block).toContainText('120 h, read 10 days ago')
  const reminder = block.locator('.hour-meters__reminder')
  await expect(reminder).toContainText('Freshness Dismiss Equipment is due for a reading.')

  // Act: confirm the same reading through the block's one form.
  await reminder.getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await expect(dialog.getByLabel('Freshness Dismiss Equipment, read 10 days ago')).toHaveValue('120')
  await dialog.getByRole('button', { name: 'Save' }).click()

  // Assert: the equipment leaves the reminder immediately — no page reload
  // needed — and its row stays in the block with the fresh reading.
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  await expect(block.locator('.hour-meters__reminder')).toHaveCount(0)
  await expect(block).toContainText('120 h, read today')
})
