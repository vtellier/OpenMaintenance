import { API, expect, test } from '../fixtures'

/**
 * Bug: Task list not refreshed after add — stayed empty without page reload.
 * Since #321 saving a new task opens its page, and the equipment page lists
 * it when the browser comes back: the list is never stale.
 * Roadmap: Milestone 10 — "Task list not refreshed after add"
 * Fixed in: issue #321
 */
test('a newly added task shows without a page reload: its page opens, and the list has it', async ({ page }) => {
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Add-Task Refresh Equipment', tracks_hours: false },
  })
  const eq = await eqRes.json()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByPlaceholder('e.g. Oil change').fill('Post-Add Refresh Task')
  await page.getByPlaceholder('e.g. 6').fill('3')
  await page.getByRole('button', { name: 'Save' }).click()

  // Saving a new task opens its page (doc/gui/tasks.md, "Task form").
  await expect(page).toHaveURL(/\/s\/my-space\/tasks\/\d+$/)
  await expect(page.getByRole('heading', { name: 'Post-Add Refresh Task', level: 1 })).toBeVisible()

  // Back on the equipment page, the list has the task.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByText('Post-Add Refresh Task')).toBeVisible()
})
