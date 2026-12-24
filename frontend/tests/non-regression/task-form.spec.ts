import { apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: the task form (doc/gui/tasks.md, "Task form") — a new
 * task's title and its line from the manual, the kind choice ("When is it
 * due?"), the wording of its fields, and saving a new task, which opens its
 * page. The interval values are pinned by task-interval-input.spec.ts, the
 * expiry task by expiry-task-happy-path.spec.ts, the edit form by
 * task-edit-delete.spec.ts and task-page.spec.ts.
 * Issue: #321
 */

test('a new task form is titled New task in the program, and asks when it is due', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TF No Hours Boat' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: '+ Add task' }).click()

  const dialog = page.getByRole('dialog', { name: 'New task in the program' })
  await expect(dialog.getByRole('heading', { name: 'New task in the program' })).toBeVisible()
  await expect(dialog.getByText('Copy it from the maintenance schedule in the manual.')).toBeVisible()

  // When is it due?: after a time or a number of hours by default.
  await expect(dialog.getByRole('radio', { name: 'After a time or a number of hours' })).toBeChecked()
  await expect(dialog.getByRole('radio', { name: 'On the date printed on it' })).not.toBeChecked()

  // No hour-meter: the months interval only, without the sentence about both.
  await expect(dialog.getByLabel('Every, in months')).toBeVisible()
  await expect(dialog.getByLabel('Or every, in hours')).toHaveCount(0)
  await expect(dialog.getByText('How often the manufacturer asks for it.', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/first one reached counts/)).toHaveCount(0)
})

test('on an equipment that tracks hours, the form asks both intervals and says the first one reached counts', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TF Hours Boat', tracks_hours: true, hours: 10 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: '+ Add task' }).click()

  const dialog = page.getByRole('dialog', { name: 'New task in the program' })
  await expect(dialog.getByText('How often the manufacturer asks for it. If you give both, the first one reached counts.')).toBeVisible()
  await expect(dialog.getByLabel('Every, in months')).toBeVisible()
  await expect(dialog.getByLabel('Or every, in hours')).toBeVisible()
})

test('On the date printed on it asks the expiry date printed on it, and hides the intervals', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TF Expiry Boat', tracks_hours: true, hours: 10 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: '+ Add task' }).click()

  const dialog = page.getByRole('dialog', { name: 'New task in the program' })
  await dialog.getByRole('radio', { name: 'On the date printed on it' }).check()

  await expect(dialog.getByLabel('Every, in months')).toHaveCount(0)
  await expect(dialog.getByLabel('Or every, in hours')).toHaveCount(0)
  await expect(dialog.getByLabel('Expiry date printed on it')).toBeVisible()
  await expect(dialog.getByText("Leave empty if you don't know it yet. The app will remind you to give it.")).toBeVisible()

  // The expiry date is optional: a name alone saves, and the task's page opens.
  await dialog.getByPlaceholder('e.g. Oil change').fill('TF Flare replacement')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/tasks\/\d+$/)
  await expect(page.getByRole('heading', { name: 'TF Flare replacement', level: 1 })).toBeVisible()
})

test('saving a new task opens its page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TF Save Boat' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: '+ Add task' }).click()

  const dialog = page.getByRole('dialog', { name: 'New task in the program' })
  await dialog.getByPlaceholder('e.g. Oil change').fill('TF Gearbox oil')
  await dialog.getByLabel('What to do').fill('Drain it warm.')
  await dialog.getByLabel('Every, in months').fill('6')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(page).toHaveURL(/\/s\/my-space\/tasks\/\d+$/)
  await expect(page.getByRole('heading', { name: 'TF Gearbox oil', level: 1 })).toBeVisible()
  await expect(page.getByText('Drain it warm.')).toBeVisible()
  await expect(page.locator('.facts__row').filter({ hasText: 'Maintenance program' })).toContainText('Every 6 months')
})

test('the Name label names its field', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TF Label Boat' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: '+ Add task' }).click()

  const dialog = page.getByRole('dialog', { name: 'New task in the program' })
  await dialog.getByLabel('Name *').fill('TF Label Task')
  await expect(dialog.getByPlaceholder('e.g. Oil change')).toHaveValue('TF Label Task')
})
