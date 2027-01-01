import { API, apiPost, expect, test, type Page } from '../fixtures'
import { scopeLists } from '../home-helpers'

/**
 * Flow, not a bug: "Update hours", from the equipment page's hour-meter block
 * and from Home's Hour meters block (doc/gui/equipments.md, "Flow: Update
 * hour-meter"; doc/gui/dashboard.md, "Hour meters"). The refused save is
 * pinned by equipment-hours-error-shows-reason.spec.ts.
 * Issue: #150
 */

async function reading(page: Page, id: number): Promise<{ hours: number; hours_updated_at: string }> {
  return (await page.request.get(`${API}/equipments/${id}`)).json()
}

test('Update hours from the hour-meter block saves a higher reading and returns to the equipment', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Update Hours Header Engine', tracks_hours: true, hours: 100 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.locator('.hour-meter').getByRole('link', { name: 'Update', exact: true }).click()

  await page.waitForURL(`/s/my-space/equipments/${eq.id}/edit/hours`)
  await expect(page.getByRole('heading', { name: 'Update hours' })).toBeVisible()
  await expect(page.getByText('Updating hours for Update Hours Header Engine')).toBeVisible()
  // The form asks for the Reading now, with the current reading and when it
  // was taken (doc/gui/equipments.md, "Flow: Update hour-meter").
  await expect(page.getByText(/100\u00a0h, read today\. If it has not run since, save the same number\./)).toBeVisible()
  const newHours = page.getByLabel('Reading now')
  await expect(newHours).toHaveValue('100')

  await newHours.fill('140')
  await page.getByRole('button', { name: 'Update hours' }).click()

  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  const hourMeter = page.locator('.hour-meter')
  await expect(hourMeter).toContainText('140 h')
  await expect(hourMeter).toContainText('read today')
  expect((await reading(page, eq.id)).hours).toBe(140)
})

test('a reading lower than the current one cannot be saved, and Cancel changes nothing', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Update Hours Lower Engine', tracks_hours: true, hours: 100 })
  const before = await reading(page, eq.id)

  await page.goto(`/s/my-space/equipments/${eq.id}/edit/hours`)
  const newHours = page.getByLabel('Reading now')
  const save = page.getByRole('button', { name: 'Update hours' })
  await newHours.fill('90')
  await expect(save).toBeDisabled()
  await newHours.fill('100')
  await expect(save).toBeEnabled()

  await page.getByRole('link', { name: 'Cancel' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(page.locator('.hour-meter')).toContainText('100 h')
  expect(await reading(page, eq.id)).toMatchObject({ hours: 100, hours_updated_at: before.hours_updated_at })
})

test('saving the same reading confirms it: the reading stays and is fresh again', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Update Hours Same Engine', tracks_hours: true, hours: 100 })
  const before = await reading(page, eq.id)

  await page.goto(`/s/my-space/equipments/${eq.id}/edit/hours`)
  await expect(page.getByLabel('Reading now')).toHaveValue('100')
  await page.getByRole('button', { name: 'Update hours' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  const after = await reading(page, eq.id)
  expect(after.hours).toBe(100)
  expect(new Date(after.hours_updated_at).getTime()).toBeGreaterThan(new Date(before.hours_updated_at).getTime())
})

test('a stale meter on Home is read through the Hour meters block form, and the saved reading leaves the reminder', async ({ page }) => {
  const name = 'Update Hours Banner Engine'
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name, tracks_hours: true, hours: 200 })
  // The lists answer with this equipment alone, its reading shown 10 days old
  // as long as it is the stored one: the reading saved below passes through
  // unchanged (the run shares one database).
  const staleAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()
  await scopeLists(page, [eq.id], [{ id: eq.id, updatedAt: eq.hours_updated_at, shownAs: staleAt }])

  await page.goto('/')
  const block = page.locator('.hour-meters')
  await expect(block).toContainText('Update Hours Banner Engine')
  await expect(block).toContainText('200 h, read 10 days ago')
  await block.locator('.hour-meters__reminder').getByRole('button', { name: 'Read it' }).click()

  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  const field = dialog.getByLabel('Update Hours Banner Engine, read 10 days ago')
  await expect(field).toHaveValue('200')
  await field.fill('230')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()

  // The saved reading leaves the reminder, without a page reload; the row
  // stays in the block with the fresh reading.
  await expect(block.locator('.hour-meters__reminder')).toHaveCount(0)
  await expect(block).toContainText('230 h, read today')
  expect((await reading(page, eq.id)).hours).toBe(230)
})
