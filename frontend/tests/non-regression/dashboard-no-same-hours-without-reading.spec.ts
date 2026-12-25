import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Bug: the dashboard hour-meter banner offered "Same hours" for an equipment
 *      that tracks hours but has no reading yet, and one tap recorded 0 h the
 *      user never entered.
 * Fixed in: open (issue #130)
 * Since #325 slice 2 the banner is Home's Hour meters block, whose one form
 * leaves the field of an equipment with no reading empty: an emptied field
 * saves nothing, and no one-tap confirm exists (doc/gui/dashboard.md,
 * "Hour meters").
 */

/**
 * Answers the equipment and task lists with only the given equipments' own
 * data, read through to the real API: the run shares one database.
 */
async function scopeLists(page: Page, equipmentIds: number[]) {
  await page.route(/\/api\/spaces\/[^/]+\/(equipments|tasks)(\?.*)?$/, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const list = await response.json()
    const path = new URL(route.request().url()).pathname
    const scoped = path.endsWith('/equipments')
      ? list.filter((e: { id: number }) => equipmentIds.includes(e.id))
      : list.filter((t: { equipment_id: number }) => equipmentIds.includes(t.equipment_id))
    return route.fulfill({ response, json: scoped })
  })
}

test('an equipment with no reading yet gets an empty field, not a one-tap confirm', async ({ page }) => {
  // Arrange: tracks hours, no initial reading entered, no task needing it.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'No Reading Banner Equipment', tracks_hours: true })
  await scopeLists(page, [eq.id])

  await page.goto('/')

  // The equipment is in the Hour meters block, with no reading yet...
  const block = page.locator('.hour-meters')
  await expect(block).toContainText('No Reading Banner Equipment no reading yet')
  // ...and no "Same hours" confirm exists anywhere on Home.
  await expect(page.getByRole('button', { name: 'Same hours' })).toHaveCount(0)

  await block.getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  const field = dialog.getByLabel('No Reading Banner Equipment, no reading yet')
  // The field starts empty, and an empty field saves nothing.
  await expect(field).toHaveValue('')
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()

  await field.fill('40')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  await expect(page.locator('.hour-meters')).toHaveCount(0)
  // The reading saved is the one typed, never an invented 0.
  expect((await (await page.request.get(`${API}/equipments/${eq.id}`)).json()).hours).toBe(40)
})
