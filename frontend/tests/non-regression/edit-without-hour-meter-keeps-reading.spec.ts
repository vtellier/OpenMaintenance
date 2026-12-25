import { API, apiPost, expect, test } from '../fixtures'

/**
 * Bug: editing a job whose equipment no longer tracks hours erased its
 * stored reading. The Hour meter field is hidden then, and the save sent no
 * reading, which the PUT stores as none — the field being hidden must not
 * lose what it holds (doc/gui/interventions.md, "Edit past work").
 * Issue: #324
 * Fixed in: open
 */
test('editing only the place keeps the stored reading once the equipment no longer tracks hours', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Edit Untracked Keeps Engine', tracks_hours: true, hours: 500 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Edit Untracked Keeps Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24', hours_at: 400 })
  // Tracking turned off since the job was logged: the reading is kept, hidden.
  const off = await page.request.put(`${API}/equipments/${eq.id}`, { data: { name: 'Edit Untracked Keeps Engine', tracks_hours: false } })
  expect(off.ok(), await off.text()).toBeTruthy()

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const modal = page.locator('.dialog')
  // The reading field is hidden: the equipment no longer tracks hours.
  await expect(modal.getByLabel('Hour meter', { exact: true })).toHaveCount(0)
  await modal.getByLabel('Place', { exact: true }).fill('Marina Y')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toHaveCount(0)

  // The page reloads on the saved job: its new place shows first.
  await expect(page.locator('.facts__row').filter({ hasText: 'Place' })).toContainText('Marina Y')
  // The stored reading survives the edit, on the page and in the API.
  await expect(page.locator('.facts__row').filter({ hasText: 'Hour meter' })).toContainText('400 h')
  const saved = await (await page.request.get(`${API}/interventions/${inv.id}`)).json()
  expect(saved).toMatchObject({ hours_at: 400, location: 'Marina Y' })
})
