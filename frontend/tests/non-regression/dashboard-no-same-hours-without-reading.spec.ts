import { API, apiPost, expect, test } from '../fixtures'
import { scopeLists } from '../home-helpers'

/**
 * Bug: the dashboard hour-meter banner offered "Same hours" for an equipment
 *      that tracks hours but has no reading yet, and one tap recorded 0 h the
 *      user never entered.
 * Fixed in: open (issue #130)
 * Since #355 the banner is Home's Hour meters block, whose one form leaves the
 * field of an equipment with no reading empty: an emptied field saves nothing,
 * and no one-tap confirm exists (doc/gui/dashboard.md, "Hour meters").
 */

test('an equipment with no reading yet gets an empty field, not a one-tap confirm', async ({ page }) => {
  // Arrange: tracks hours, no initial reading entered, no task needing it.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'No Reading Banner Equipment', tracks_hours: true })
  await scopeLists(page, [eq.id])

  await page.goto('/')

  // The equipment is in the Hour meters block, with no reading yet...
  const block = page.locator('.hour-meters')
  await expect(block).toContainText('No Reading Banner Equipment')
  await expect(block).toContainText('No reading yet')
  // ...and no "Same hours" confirm exists anywhere on Home.
  await expect(page.getByRole('button', { name: 'Same hours' })).toHaveCount(0)

  await block.locator('.hour-meters__reminder').getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  const field = dialog.getByLabel('No Reading Banner Equipment, no reading yet')
  // The field starts empty, and an empty field saves nothing.
  await expect(field).toHaveValue('')
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()

  await field.fill('40')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  // The equipment leaves the reminder, and its row stays in the block with
  // the reading saved.
  await expect(block.locator('.hour-meters__reminder')).toHaveCount(0)
  await expect(block).toContainText('40 h, read today')
  // The reading saved is the one typed, never an invented 0.
  expect((await (await page.request.get(`${API}/equipments/${eq.id}`)).json()).hours).toBe(40)
})
