import { apiPost, expect, failedRequest, test } from '../fixtures'

/**
 * Flow, not a bug: the past-work page /s/:slug/history/:id (doc/gui/history.md,
 * "Past-work page") — what was done and its Done on line, the comment with its
 * line breaks, the photos with Add a photo, the facts each only when it has a
 * value, Open the task and Open <equipment>, Back to the page it was opened
 * from, History otherwise, and a job that is gone. A History row and a task
 * page's done row open it. Edit and Delete on the page are pinned by
 * past-work-edit-delete.spec.ts (#324, slice 3).
 * Issue: #324
 */

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('a standard job reads: what was done, the comment with its line breaks, the facts, and the ways on', async ({ page }) => {
  await page.clock.setFixedTime('2026-06-21T12:00:00Z')
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Read Engine', tracks_hours: true, hours: 600 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Read Oil change', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', {
    task_id: task.id, date: '2026-04-24', hours_at: 512,
    location: 'Past Work Read Yard', performed_by: 'Past Work Read Rigger',
    comments: 'Drained the oil warm\nReplaced the filter',
  })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Read Oil change')
  await expect(page.getByText('Done on Apr 24', { exact: true })).toBeVisible()

  // The comment keeps its line breaks.
  const comment = page.locator('.past-work__comment')
  await expect(comment).toHaveCSS('white-space', 'pre-line')
  expect(await comment.textContent()).toBe('Drained the oil warm\nReplaced the filter')

  // The facts, each with its value, in the spec's order.
  const facts = page.locator('.facts__row')
  await expect(facts).toHaveCount(4)
  await expect(facts.nth(0).locator('.facts__label')).toHaveText('Equipment')
  await expect(facts.nth(0)).toContainText('Past Work Read Engine')
  await expect(facts.nth(1).locator('.facts__label')).toHaveText('Hour meter')
  await expect(facts.nth(1)).toContainText('512 h')
  await expect(facts.nth(2).locator('.facts__label')).toHaveText('Place')
  await expect(facts.nth(2)).toContainText('Past Work Read Yard')
  await expect(facts.nth(3).locator('.facts__label')).toHaveText('Done by')
  await expect(facts.nth(3)).toContainText('Past Work Read Rigger')

  // The ways on: the task, and the equipment.
  await expect(page.getByRole('link', { name: 'Open the task' })).toHaveAttribute('href', `/s/my-space/tasks/${task.id}`)
  await expect(page.getByRole('link', { name: 'Open Past Work Read Engine' })).toHaveAttribute('href', `/s/my-space/equipments/${eq.id}`)
  await page.getByRole('link', { name: 'Open the task' }).click()
  await expect(page.getByRole('heading', { name: 'Past Work Read Oil change', level: 1 })).toBeVisible()

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('link', { name: 'Open Past Work Read Engine' }).click()
  await expect(page.getByRole('heading', { name: 'Past Work Read Engine', level: 1 })).toBeVisible()
})

test('a one-off repair reads with its own label, no task, and no comment', async ({ page }) => {
  await page.clock.setFixedTime('2026-06-21T12:00:00Z')
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work OneOff Pump' })
  const inv = await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: eq.id, exceptional_label: 'Past Work OneOff Replaced pawl', date: '2026-04-24',
  })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work OneOff Replaced pawl')
  await expect(page.getByText('Done on Apr 24 · one-off repair', { exact: true })).toBeVisible()
  await expect(page.getByText('No comment.', { exact: true })).toBeVisible()

  // Only the facts that have a value: the equipment, and nothing else.
  const facts = page.locator('.facts__row')
  await expect(facts).toHaveCount(1)
  await expect(facts.nth(0).locator('.facts__label')).toHaveText('Equipment')
  await expect(facts.nth(0)).toContainText('Past Work OneOff Pump')

  // A one-off repair has no task to open.
  await expect(page.getByRole('link', { name: 'Open the task' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Open Past Work OneOff Pump' })).toBeVisible()

  // Opened from outside the app, Back leads to History, and says so.
  await expect(page.locator('.topbar__back')).toHaveAttribute('href', '/s/my-space/history')
  await expect(page.locator('.topbar__back')).toContainText('History')
})

test('an hour-meter replacement reads its two readings with the total, as in the list', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Total Engine', tracks_hours: true, hours: 1491 })
  await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: eq.id, exceptional_label: 'Past Work Total Earlier repair', date: '2013-06-10', hours_at: 1380,
  })
  const replacement = await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: eq.id, exceptional_label: 'Past Work Total Meter swap', date: '2014-05-27', hours_at: 1434, meter_start: 0,
  })

  await page.goto(`/s/my-space/history/${replacement.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Total Meter swap')
  await expect(page.getByText('Done on May 27, 2014 · one-off repair', { exact: true })).toBeVisible()
  const facts = page.locator('.facts__row')
  await expect(facts.nth(1).locator('.facts__label')).toHaveText('Hour meter')
  await expect(facts.nth(1)).toContainText('1,434 h → 0 h (total 1,434 h)')
})

test('a new expiry date shows in the facts', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Expiry Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Expiry Cartridge', kind: 'expiry' })
  const inv = await apiPost(page, '/spaces/my-space/interventions', {
    task_id: task.id, date: '2026-04-24', expiry_date: '2028-04-24',
  })

  await page.goto(`/s/my-space/history/${inv.id}`)
  const facts = page.locator('.facts__row')
  await expect(facts).toHaveCount(2)
  await expect(facts.nth(1).locator('.facts__label')).toHaveText('New expiry date')
  await expect(facts.nth(1)).toContainText('Apr 24, 2028')
})

test('a photo added on the page is saved at once and shows in the grid', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Photo Winch' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Photo Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

  await page.goto(`/s/my-space/history/${inv.id}`)
  // The grid sits under the plain title "Photos", without the v2 "saved
  // immediately" label (doc/gui/photos.md, "Photo grid"; #357).
  await expect(page.getByRole('heading', { name: 'Photos' })).toBeVisible()
  await expect(page.getByText('saved immediately')).toHaveCount(0)
  await expect(page.getByText('No photos yet.')).toBeVisible()
  await page.getByLabel('Add a photo', { exact: true }).setInputFiles([
    { name: 'past-work-deck.png', mimeType: 'image/png', buffer: PNG },
  ])
  // The grid names a photo by its place in it, not by its file (photoAltText).
  await expect(page.getByRole('img', { name: 'Photo 1 of Past Work Photo Service' })).toBeVisible()
})

test('a History row opens the past-work page, and Back returns to the filters', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Back Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Back Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await page.locator('.history-item').filter({ hasText: 'Past Work Back Service' }).click()
  await expect(page).toHaveURL(`/s/my-space/history/${inv.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Back Service')

  // Back returns to the page it was opened from, with its filters, and names it.
  await expect(page.locator('.topbar__back')).toContainText('History')
  await page.locator('.topbar__back').click()
  await expect(page).toHaveURL(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.locator('.history-item').filter({ hasText: 'Past Work Back Service' })).toBeVisible()
})

test('a task page\'s done row opens the past-work page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work DoneRow Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work DoneRow Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24', comments: 'Past Work DoneRow note' })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.locator('.done-row').filter({ hasText: 'Past Work DoneRow note' }).click()
  await expect(page).toHaveURL(`/s/my-space/history/${inv.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work DoneRow Service')
  // Back names where it leads: the task page it was opened from.
  await expect(page.locator('.topbar__back')).toHaveAttribute('href', `/s/my-space/tasks/${task.id}`)
  await expect(page.locator('.topbar__back')).toContainText('Past Work DoneRow Service')
})

test('a job that is gone says Not here any more', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/interventions/999999', 404))
  await page.goto('/s/my-space/history/999999')
  await expect(page.getByRole('heading', { name: 'Not here any more' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/s/my-space/')
})

test('a past-work address under another space\'s slug moves to the job\'s space, not the gone state', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Foreign Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Past Work Foreign Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

  // navigation.md, "Addresses that name another space": a past-work page loads
  // the job by id and moves to its space, also when the slug is not one of the
  // account's; it replaces the address, so Back does not return to it.
  await page.goto('/s/my-space/history')
  await page.goto(`/s/another-space/history/${inv.id}`)
  await expect(page).toHaveURL(`/s/my-space/history/${inv.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Past Work Foreign Service')
  await expect(page.getByRole('heading', { name: 'Not here any more' })).toHaveCount(0)

  // Back skips the wrong address.
  await page.goBack()
  await expect(page).toHaveURL('/s/my-space/history')
})

test.describe('on a 360 px wide phone', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test('no title is cut: it wraps, and nothing scrolls sideways', async ({ page }) => {
    await page.clock.setFixedTime('2026-06-21T12:00:00Z')
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Past Work Phone Boat' })
    const task = await apiPost(page, '/spaces/my-space/tasks', {
      equipment_id: eq.id,
      name: 'Past Work Phone Check the port winch drum, the falls, the blocks and the shackles before every season',
      months_interval: 12,
    })
    const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

    await page.goto(`/s/my-space/history/${inv.id}`)
    // Wait for the loaded page — its Done on line — before measuring the
    // title: the loading state already shows the job's name as its title.
    await expect(page.getByText('Done on Apr 24', { exact: true })).toBeVisible()
    const title = page.getByRole('heading', { level: 1 })
    await expect(title).toHaveText('Past Work Phone Check the port winch drum, the falls, the blocks and the shackles before every season')
    const metrics = await title.evaluate(el => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      height: el.getBoundingClientRect().height,
      fontSize: parseFloat(getComputedStyle(el).fontSize),
    }))
    // Not cut: no hidden overflow, and the title wraps onto several lines.
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
    expect(metrics.height).toBeGreaterThan(metrics.fontSize * 1.5)
    // Nothing scrolls sideways from 360 px wide (doc/gui/design.md, "Layout").
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true)
  })
})
