import { API, apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: editing and deleting past work from its page
 * (doc/gui/history.md, "Past-work page"; doc/gui/interventions.md, "Edit past
 * work", "Delete past work", "Reading in doubt", "Hour-meter replacement
 * mode", "Which counter is the reading on?") — Edit and the ⋯ menu on the
 * page, the form's What was done as text with Change to pick again, the
 * reading field labelled Hour meter, the New expiry date, an hour-meter
 * replacement's fixed equipment, the delete and the questions on the reading
 * it leaves. A History row and an equipment page's Done before row carry no
 * button since #324 and #356 slice 3: they open this page, where editing and
 * deleting live.
 * Issue: #324
 */

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

test('the page carries Edit and a ⋯ menu holding Edit and Delete this job', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Edit Menu Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Edit Menu Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Edit Menu Service')

  // Edit in the top bar opens the form.
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Edit this job' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.dialog')).toHaveCount(0)

  // The ⋯ menu holds Edit, then Delete this job last.
  await page.getByRole('button', { name: 'More actions for Past Work Edit Menu Service' }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['Edit', 'Delete this job'])
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(page.getByRole('heading', { name: 'Edit this job' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
})

test('the edit form shows what was done as text, and Change picks another task', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Edit Engine', tracks_hours: true, hours: 600 })
  const oil = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Edit Oil change', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Edit Filter', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: oil.id, date: '2026-04-24', hours_at: 512 })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const modal = page.locator('.dialog')

  // What was done as text, not pickers; the reading field is the Hour meter.
  await expect(modal.getByText('Past Work Edit Engine · Past Work Edit Oil change')).toBeVisible()
  await expect(modal.getByLabel('Task', { exact: true })).toHaveCount(0)
  await expect(modal.getByLabel('Hour meter', { exact: true })).toHaveValue('512')

  // Change reveals the pickers, and another task can be picked.
  await modal.getByRole('button', { name: 'Change' }).click()
  const taskSelect = modal.getByLabel('Task', { exact: true })
  await expect(taskSelect).toHaveValue(String(oil.id))
  await taskSelect.selectOption({ label: 'Past Work Edit Filter' })
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toHaveCount(0)

  // No question on the reading: the job never recorded the current one.
  await expect(page.getByRole('heading', { name: 'Keep the hour meter reading?' })).toHaveCount(0)
  // The page reloads on the edited job: its new task, its reading unchanged.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Edit Filter')
  await expect(page.locator('.facts__row').filter({ hasText: 'Hour meter' })).toContainText('512 h')
})

test('the edit form leaves the Hour meter empty for work logged without a reading', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Edit Unread Engine', tracks_hours: true, hours: 600 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Edit Unread Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.locator('.dialog').getByLabel('Hour meter', { exact: true })).toHaveValue('')
  await page.getByRole('button', { name: 'Cancel' }).click()
})

test('the edit form of an expiry task asks the New expiry date', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Edit Expiry Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Edit Expiry Cartridge', kind: 'expiry' })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24', expiry_date: '2028-04-24' })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.locator('.dialog').getByLabel('New expiry date', { exact: true })).toHaveValue('2028-04-24')
  await page.getByRole('button', { name: 'Cancel' }).click()
})

test('Change can turn the job into a one-off repair', async ({ page }) => {
  await page.clock.setFixedTime('2026-06-21T12:00:00Z')
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Edit OneOff Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Edit OneOff Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const modal = page.locator('.dialog')
  await modal.getByRole('button', { name: 'Change' }).click()
  await modal.getByLabel('One-off repair').check()
  await expect(modal.getByLabel('Task', { exact: true })).toBeDisabled()
  await modal.getByLabel('What was fixed').fill('Past Work Edit OneOff Replaced seal')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toHaveCount(0)

  // The page reloads on the job as a one-off repair, with its own label.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Edit OneOff Replaced seal')
  await expect(page.getByText('Done on Apr 24 · one-off repair', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open the task' })).toHaveCount(0)
})

test("an hour-meter replacement's edit form fixes the equipment, and saving the latest asks which counter the reading is on", async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Edit Meter Engine', tracks_hours: true, hours: 1491 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: eq.id, exceptional_label: 'Hour-meter replaced', date: '2014-05-27', hours_at: 1434, meter_start: 0,
  })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const modal = page.locator('.dialog')
  await expect(modal.getByRole('heading', { name: 'Edit the hour meter replacement' })).toBeVisible()

  // What was done shows the equipment, and cannot change: no Change, no pickers.
  await expect(modal.getByText('Past Work Edit Meter Engine', { exact: true })).toBeVisible()
  await expect(modal.getByRole('button', { name: 'Change' })).toHaveCount(0)
  await expect(modal.getByLabel('Equipment', { exact: true })).toHaveCount(0)
  await expect(modal.getByLabel('One-off repair')).toHaveCount(0)
  await expect(modal.getByLabel('What was fixed')).toHaveValue('Hour-meter replaced')
  await expect(modal.getByLabel("Old counter's last reading")).toHaveValue('1434')
  await expect(modal.getByLabel("New counter's first reading")).toHaveValue('0')

  // Saving the equipment's latest replacement asks which counter the reading is on.
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Which counter is the reading on?' })).toBeVisible()
  await expect(page.locator('.modal')).toContainText('Was that read on the new hour meter, fitted on May 27, 2014?')
  await page.getByRole('button', { name: 'Set it to 0 h' }).click()
  await expect(page.getByRole('heading', { name: 'Which counter is the reading on?' })).toHaveCount(0)
  expect((await (await page.request.get(`${API}/equipments/${eq.id}`)).json()).hours).toBe(0)
})

test('deleting from the ⋯ menu asks with the spec\'s words, then Back leaves the gone page and History no longer lists the job', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Delete Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Delete Service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const row = page.locator('.history-item').filter({ hasText: 'Past Work Delete Service' })
  await expect(row).toBeVisible()
  // A History row opens the past-work page; it has no button of its own.
  await expect(row.getByRole('button')).toHaveCount(0)
  await row.click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Delete Service')

  await page.getByRole('button', { name: 'More actions for Past Work Delete Service' }).click()
  await page.getByRole('menuitem', { name: 'Delete this job' }).click()
  await expect(page.getByText("Delete this job? Its photos go with it, and the task's next date is worked out again. The equipment's hour meter reading is not lowered. This can't be undone.")).toBeVisible()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()

  // No reading to doubt: Back returns to the page the job was opened from.
  await page.waitForURL(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.locator('.history-item').filter({ hasText: 'Past Work Delete Service' })).toHaveCount(0)
})

test('deleting the job that set the reading asks, and Keep still leaves for Back', async ({ page }) => {
  // An equipment at 500 h, set by its latest intervention; an older one recorded 300 h.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Delete Doubt Engine', tracks_hours: true, hours: 100 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Delete Doubt Service', hours_interval: 100 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: daysAgo(10), hours_at: 300 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: daysAgo(1), hours_at: 500 })

  // Opened from outside the app, Back leads to History.
  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'More actions for Past Work Delete Doubt Service' }).click()
  await page.getByRole('menuitem', { name: 'Delete this job' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()

  await expect(page.getByRole('heading', { name: 'Keep the hour meter reading?' })).toBeVisible()
  await expect(page.locator('.modal')).toContainText('This job recorded 500 h, the current reading of Past Work Delete Doubt Engine. The reading may have come from it.')
  const keep = page.getByRole('button', { name: 'Keep the reading' })
  await expect(keep).toBeFocused()
  await keep.click()

  // Keeping the reading still leaves the gone job's page, for Back.
  await page.waitForURL('/s/my-space/history')
  await expect(page.locator('.history-item').filter({ hasText: 'Past Work Delete Doubt Service' })).toHaveCount(0)
  expect((await (await page.request.get(`${API}/equipments/${eq.id}`)).json()).hours).toBe(500)
})

test('editing the reading down asks, and Keep stays on the page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Edit Doubt Engine', tracks_hours: true, hours: 100 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Edit Doubt Service', hours_interval: 100 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: daysAgo(10), hours_at: 300 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: daysAgo(1), hours_at: 500 })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const modal = page.locator('.dialog')
  await modal.getByLabel('Hour meter', { exact: true }).fill('450')
  await modal.getByRole('button', { name: 'Save' }).click()
  await expect(modal).toHaveCount(0)

  await expect(page.getByRole('heading', { name: 'Keep the hour meter reading?' })).toBeVisible()
  const keep = page.getByRole('button', { name: 'Keep the reading' })
  await expect(keep).toBeFocused()
  await keep.click()
  await expect(page.getByRole('heading', { name: 'Keep the hour meter reading?' })).toHaveCount(0)

  // Keeping stays on the page, which shows the edited job; the equipment keeps its reading.
  await expect(page).toHaveURL(`/s/my-space/history/${inv.id}`)
  await expect(page.locator('.facts__row').filter({ hasText: 'Hour meter' })).toContainText('450 h')
  expect((await (await page.request.get(`${API}/equipments/${eq.id}`)).json()).hours).toBe(500)
})

test.describe('on a 360 px wide phone', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test('the top bar\'s Edit and ⋯ fit, and nothing scrolls sideways', async ({ page }) => {
    await page.clock.setFixedTime('2026-06-21T12:00:00Z')
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Edit Phone Boat' })
    const task = await apiPost(page, '/spaces/my-space/tasks', {
      equipment_id: eq.id,
      name: 'Past Work Edit Phone Check the port winch drum, the falls, the blocks and the shackles before every season',
      months_interval: 12,
    })
    const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

    await page.goto(`/s/my-space/history/${inv.id}`)
    await expect(page.getByText('Done on Apr 24', { exact: true })).toBeVisible()
    const actions = page.locator('.topbar__actions').locator('.icon-button')
    await expect(actions).toHaveCount(2)
    for (const box of await actions.evaluateAll(all => all.map(el => el.getBoundingClientRect().right))) {
      expect(box).toBeLessThanOrEqual(360)
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true)
  })
})
