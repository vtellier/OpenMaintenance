import { API, apiPost, expect, failedRequest, test } from '../fixtures'

/**
 * Flow, not a bug: Give the missing dates on the task page — one form for the
 * incomplete task it is opened with (doc/gui/tasks.md, "Give the missing
 * dates" and "Task page"; doc/data-model.md, "Incomplete"). The form opened
 * from Home with all of the space's tasks belongs to the Home issue (#325);
 * the rules for several tasks are pinned in lib/giveDates.test.ts.
 * Issue: #321
 */

/** The local today plus offset days, as the app's today parameter reads it. */
function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

test('a task that lacks its last done date gets a starting point from its page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'GD Date Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'GD Engine oil', months_interval: 12 })

  await page.goto(`/s/my-space/tasks/${task.id}`)

  // The task may be overdue, and Give a date comes first of its buttons.
  await expect(page.getByText("It may be overdue: the app doesn't know when it was last done.")).toBeVisible()
  const actions = page.locator('.task-actions')
  await expect(actions.getByRole('button').first()).toHaveText('Give a date')

  await actions.getByRole('button', { name: 'Give a date' }).click()

  // The form is titled with the task's name, and hints what giving means.
  const dialog = page.getByRole('dialog', { name: 'GD Engine oil' })
  await expect(dialog).toContainText("A rough date is enough. Leave empty the ones you don't know, they stay on the list.")
  await expect(dialog.getByLabel('Last done', { exact: true })).toHaveAttribute('max', day(0))
  // Never done? leads to the equipment's edit form at In service since.
  await expect(dialog.getByText('Never done?')).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'Give the date the equipment entered service instead' }))
    .toHaveAttribute('href', `/s/my-space/equipments/${eq.id}/edit#commissioned-at`)
  // Nothing given yet: Save waits.
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()

  await dialog.getByLabel('Last done', { exact: true }).fill(day(-60))
  await dialog.getByRole('button', { name: 'Save' }).click()

  // Saved without a reload: the form closes, the message says how many, and
  // the app can tell when the task is due now.
  await expect(page).toHaveURL(`/s/my-space/tasks/${task.id}`)
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('1 date saved. The app can now tell when it is due.')).toBeVisible()
  await expect(page.getByText(/doesn't know when it was last done/)).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: 'Give a date' })).toHaveCount(0)

  // The starting point is in the history, where it can be edited like any other.
  await expect(page.getByRole('heading', { name: 'Done once' })).toBeVisible()
  await expect(page.locator('.list-row').filter({ hasText: 'Starting point.' })).toBeVisible()
  const interventions = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  const starting = interventions.find((i: { task_id: number }) => i.task_id === task.id)
  expect(starting.date).toBe(day(-60))
  expect(starting.comments).toBe('Starting point.')
})

test('an expiry task that lacks its expiry date gets it from its page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'GD Expiry Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'GD Fire extinguisher', kind: 'expiry' })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByText("It may have expired: the app doesn't know its expiry date.")).toBeVisible()

  await page.getByRole('main').getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'GD Fire extinguisher' })
  await dialog.getByLabel('Expiry date printed on it', { exact: true }).fill(day(180))
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('1 date saved. The app can now tell when it is due.')).toBeVisible()
  await expect(page.getByText(/doesn't know its expiry date/)).toHaveCount(0)
  const saved = await (await page.request.get(`${API}/tasks/${task.id}?today=${day(0)}`)).json()
  expect(saved.current_expiry_date).toBe(day(180))
})

test('a task that lacks only the reading gets it from its page, with Give the reading', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'GD Reading Boat', tracks_hours: true })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'GD Gearbox oil', hours_interval: 100 })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByText("It may be overdue: the app doesn't know the hour meter's reading.")).toBeVisible()

  // Only a reading is missing: the button reads Give the reading.
  await page.getByRole('main').getByRole('button', { name: 'Give the reading' }).click()
  const dialog = page.getByRole('dialog', { name: 'GD Gearbox oil' })
  await expect(dialog.getByLabel('Last done', { exact: true })).toHaveCount(0)
  await dialog.getByLabel('Hour meter now', { exact: true }).fill('480')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('1 date saved. The app can now tell when it is due.')).toBeVisible()
  const saved = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(saved.hours).toBe(480)
  await expect(page.getByRole('main').getByRole('button', { name: 'Give the reading' })).toHaveCount(0)
})

test('what is given for a task still incomplete is saved, and the task stays on the list', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'GD Partial Boat', tracks_hours: true })
  const task = await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: eq.id, name: 'GD Raw-water impeller', months_interval: 12, hours_interval: 100,
  })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Give a date' }).click()

  // The form asks the last done date, the hours at it, and the reading now.
  const dialog = page.getByRole('dialog', { name: 'GD Raw-water impeller' })
  await expect(dialog.getByLabel('Last done', { exact: true })).toBeVisible()
  await expect(dialog.getByLabel('At how many hours', { exact: true })).toBeVisible()
  await expect(dialog.getByLabel('Hour meter now', { exact: true })).toBeVisible()

  // Only the reading is given, below the hours interval so no rule is overdue:
  // it is saved all the same, and no date is invented.
  await dialog.getByLabel('Hour meter now', { exact: true }).fill('50')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  // No task became complete: the message says only that what was given is saved.
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible()
  const saved = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(saved.hours).toBe(50)

  // The task stays incomplete: the last done date is still missing.
  await expect(page.getByText("It may be overdue: the app doesn't know when it was last done.")).toBeVisible()
  await expect(page.getByRole('main').getByRole('button', { name: 'Give a date' })).toBeVisible()
  const interventions = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  expect(interventions.some((i: { task_id: number }) => i.task_id === task.id)).toBe(false)
})

test('a refused value keeps the form open with the reason beside the task', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'GD Refused Boat', tracks_hours: true })
  const task = await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: eq.id, name: 'GD Fuel filter', months_interval: 12, hours_interval: 100,
  })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'GD Fuel filter' })

  // A negative reading at the last done date is refused by the server.
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 400))
  await dialog.getByLabel('Last done', { exact: true }).fill(day(-30))
  await dialog.getByLabel('At how many hours', { exact: true }).fill('-5')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Hours cannot be negative')).toBeVisible()

  // Corrected, the save goes through.
  await dialog.getByLabel('At how many hours', { exact: true }).fill('420')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('1 date saved. The app can now tell when it is due.')).toBeVisible()
  const interventions = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  const starting = interventions.find((i: { task_id: number }) => i.task_id === task.id)
  expect(starting.hours_at).toBe(420)
})

test('a retry after a partly refused save counts each task once', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'GD Retry Boat', tracks_hours: true })
  const task = await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: eq.id, name: 'GD Sea cock', months_interval: 12, hours_interval: 100,
  })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'GD Sea cock' })

  // The last done date saves, the negative reading is refused.
  expectErrors(failedRequest(`/api/equipments/${eq.id}/hours`, 400))
  await dialog.getByLabel('Last done', { exact: true }).fill(day(-30))
  await dialog.getByLabel('Hour meter now', { exact: true }).fill('-5')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Hours cannot be negative')).toBeVisible()

  // Corrected, the retry saves the reading: the task became complete over the
  // two saves, and the message counts it once.
  await dialog.getByLabel('Hour meter now', { exact: true }).fill('50')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('1 date saved. The app can now tell when it is due.')).toBeVisible()
  await expect(page.getByText(/may be overdue/)).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: 'Give a date' })).toHaveCount(0)
})

test('Cancel after a partly refused save says what was saved and reloads', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'GD Cancel Boat', tracks_hours: true })
  const task = await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: eq.id, name: 'GD Raw-water pump', months_interval: 12, hours_interval: 100,
  })

  // The intervention the form would save is refused; the reading goes through.
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 400))
  await page.route('**/api/spaces/my-space/interventions', route =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Hours cannot be negative' }) })
      : route.continue())

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByText("It may be overdue: the app doesn't know the hour meter's reading.")).toBeVisible()
  await page.getByRole('main').getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'GD Raw-water pump' })

  await dialog.getByLabel('Last done', { exact: true }).fill(day(-30))
  await dialog.getByLabel('Hour meter now', { exact: true }).fill('50')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Hours cannot be negative')).toBeVisible()

  // The refused date is not saved: closing asks first (#347). Leave closes the
  // form, says what was saved, and reloads the page.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('alertdialog', { name: 'Leave without saving?' }).getByRole('button', { name: 'Leave' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible()

  // The reloaded page shows the reading the part-refused save stored: the
  // task still lacks its last done date, and no longer the reading.
  await expect(page.getByText("It may be overdue: the app doesn't know when it was last done.", { exact: true })).toBeVisible()
  await expect(page.getByText("It may be overdue: the app doesn't know the hour meter's reading.")).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: 'Give a date' })).toBeVisible()
  const saved = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(saved.hours).toBe(50)
})

test('Escape after typing asks Leave without saving?, and Leave closes without saving', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'GD Escape Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'GD Escape Task', months_interval: 12 })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Give a date' }).click()

  const dialog = page.getByRole('dialog', { name: 'GD Escape Task' })
  await dialog.getByLabel('Last done', { exact: true }).fill(day(-30))
  await page.keyboard.press('Escape')

  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Leave' }).click()
  await expect(dialog).toHaveCount(0)

  // Nothing was saved: the task still lacks its last done date.
  await expect(page.getByText("It may be overdue: the app doesn't know when it was last done.")).toBeVisible()
  const interventions = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  expect(interventions.some((i: { task_id: number }) => i.task_id === task.id)).toBe(false)
})
