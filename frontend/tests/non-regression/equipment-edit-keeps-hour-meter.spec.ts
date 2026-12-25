import { API, expect, test } from '../fixtures'

/**
 * Bug: saving the equipment edit form (e.g. a new name) reset the hour-meter
 *      freshness to "never updated", and the form's hours field could lower
 *      the reading. The form must only ask for hours while turning the
 *      hour-meter on, and saving metadata must leave the reading alone.
 * Fixed in: issue #69
 */
test('editing an equipment leaves its hour-meter reading and freshness alone', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Edit Keeps Hour-meter', tracks_hours: true, hours: 100 },
  })
  const eq = await eqRes.json()
  const before = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()

  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  const name = page.getByPlaceholder('e.g. Main Engine')
  await expect(name).toHaveValue('Edit Keeps Hour-meter')

  // Already tracking: the reading is changed through "Update hours", not here.
  await expect(page.getByText('Reading now')).toHaveCount(0)

  await name.fill('Edit Keeps Hour-meter (renamed)')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  const after = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(after.name).toBe('Edit Keeps Hour-meter (renamed)')
  expect(after.hours).toBe(100)
  expect(after.hours_updated_at).toBe(before.hours_updated_at)
  // The hour-meter block still reads the reading and its freshness.
  await expect(page.locator('.hour-meter')).toContainText('100 h')
  await expect(page.locator('.hour-meter')).not.toContainText('never')
})

test('turning the hour-meter on asks for the initial reading', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Turn On Hour-meter' },
  })
  const eq = await eqRes.json()

  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  await expect(page.getByPlaceholder('e.g. Main Engine')).toHaveValue('Turn On Hour-meter')
  await expect(page.getByText('Reading now')).toHaveCount(0)
  // The dates carry their hints (doc/gui/equipments.md, "Flow: Add or edit an
  // equipment" and "Flow: Decommission an equipment").
  await expect(page.getByText('The app counts from this date for work never done.')).toBeVisible()
  await expect(page.getByText('Its tasks are no longer due; its history is kept.', { exact: true })).toBeVisible()

  await page.getByRole('checkbox', { name: 'It has an hour meter' }).check()
  const hours = page.getByLabel('Reading now')
  await expect(hours).toHaveValue('')
  await hours.fill('42')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  const after = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(after.tracks_hours).toBe(true)
  expect(after.hours).toBe(42)
  expect(after.hours_updated_at).toBeTruthy()
})
