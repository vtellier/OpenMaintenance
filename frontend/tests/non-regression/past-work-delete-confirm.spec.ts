import { API, apiPost, expect, test } from '../fixtures'

/**
 * Review of #324: the delete confirmation of a job is the shared confirm of
 * the new look (doc/gui/design.md, "Common parts" — ConfirmDialog: Delete in
 * red, Keep it focused, Escape and a click outside keep the job), not the old
 * modal whose button read Cancel, that Escape left open; and the prototype's
 * messages show — "Saved." after an edit, "Job deleted." after a delete, on
 * the page Back leads to (a delete leaves the past-work page, and a full page
 * load loses the state, so the message is carried to the next load).
 * Issue: #324
 */

async function seedJob(page: import('../fixtures').Page, label: string) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: `${label} Boat` })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${label} Service`, months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })
  return { eq, task, inv }
}

test('the delete confirm is the shared confirm: Keep it focused, Escape and a click outside keep the job', async ({ page }) => {
  const { eq, inv } = await seedJob(page, 'Past Work Confirm')

  await page.goto(`/s/my-space/history/${inv.id}`)
  const openConfirm = async () => {
    await page.getByRole('button', { name: 'More actions for Past Work Confirm Service' }).click()
    await page.getByRole('menuitem', { name: 'Delete this job' }).click()
  }

  await openConfirm()
  const confirm = page.getByRole('dialog', { name: 'Delete job' })
  await expect(confirm).toBeVisible()
  await expect(confirm).toContainText("Delete this job? Its photos go with it, and the task's next date is worked out again. The equipment's hour meter reading is not lowered. This can't be undone.")
  await expect(page.getByRole('button', { name: 'Keep it' })).toBeFocused()

  // Escape keeps the job: the confirm closes, the page and the job stay.
  await page.keyboard.press('Escape')
  await expect(confirm).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Confirm Service')

  // A click outside keeps it too.
  await openConfirm()
  await page.locator('.dialog-overlay').first().click({ position: { x: 4, y: 4 } })
  await expect(confirm).toHaveCount(0)
  expect((await (await page.request.get(`${API}/interventions/${inv.id}`)).json()).id).toBe(inv.id)

  // Delete deletes.
  await openConfirm()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.waitForURL('/s/my-space/history')
  expect((await page.request.get(`${API}/interventions/${inv.id}`)).status()).toBe(404)
  expect(eq.id).toBeGreaterThan(0)
})

test('a saved edit says Saved., and a delete says Job deleted. on the page Back leads to', async ({ page }) => {
  const { eq, inv } = await seedJob(page, 'Past Work Message')

  // Opened from History, so Back leads back there, with its filters.
  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await page.locator('.history-item').filter({ hasText: 'Past Work Message Service' }).click()
  await expect(page).toHaveURL(`/s/my-space/history/${inv.id}`)

  // An edit that saves says so on the page, which stays.
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const form = page.locator('.dialog--sheet')
  await form.getByPlaceholder('Optional notes').fill('Past Work Message note')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.message')).toContainText('Saved.')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Message Service')

  // A delete leaves for Back, and the page landed on says so.
  await page.getByRole('button', { name: 'More actions for Past Work Message Service' }).click()
  await page.getByRole('menuitem', { name: 'Delete this job' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.waitForURL(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.locator('.message')).toContainText('Job deleted.')
})
