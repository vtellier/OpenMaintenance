import { apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: the History page (doc/gui/history.md, "History page",
 * "Filters" and "Empty") — one section per year, rows that wrap with their
 * picture, what was done, its equipment and the start of its comment, and
 * its date on the right; on a computer the reading, the place and who did it
 * in columns that stay aligned; the filters in the address, so Back returns
 * to them; the first 50 rows, then Show more; the empty states.
 * Issue: #324
 */

test('one section per year, newest year first, each row under its year', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Year Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page Year Service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-03-01' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-15' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2025-12-31' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2024-06-30' })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['2026', '2025', '2024'])
  for (const [year, count] of [['2026', 2], ['2025', 1], ['2024', 1]] as const) {
    const section = page.locator('.history-year').filter({ has: page.getByRole('heading', { name: year, level: 2 }) })
    await expect(section.locator('.history-item')).toHaveCount(count)
  }
})

test('a row shows its picture, what was done, its equipment and the start of its comment, and its date on the right', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Row Winch', tracks_hours: true, hours: 600 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page Row Grease', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', {
    task_id: task.id, date: '2026-02-03', hours_at: 512,
    location: 'History Page Row Pontoon', performed_by: 'History Page Row Rigger',
    comments: 'Greased the drum and the falls',
  })
  // A one-off repair looks like the others, with its own label as its title.
  await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: eq.id, exceptional_label: 'History Page Row Replaced pawl', date: '2026-02-04',
    comments: '1234567890'.repeat(5),
  })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const row = page.locator('.history-item').filter({ hasText: 'History Page Row Grease' })
  // The row is a real link to the past-work page, not a div made to look like one.
  expect(await row.evaluate(el => el.tagName)).toBe('A')
  await expect(row).toHaveAttribute('href', `/s/my-space/history/${inv.id}`)
  await expect(row.locator('.history-item__title')).toHaveText('History Page Row Grease')
  await expect(row.locator('.history-item__subtitle')).toHaveText('History Page Row Winch · Greased the drum and the falls')
  await expect(row.locator('.history-item__date')).toContainText('Feb 3')
  // No photo: a check mark stands for the picture.
  await expect(row.locator('.history-item__check')).toBeVisible()
  await expect(row.locator('.history-item__photo')).toHaveCount(0)

  const oneOff = page.locator('.history-item').filter({ hasText: 'History Page Row Replaced pawl' })
  await expect(oneOff.locator('.history-item__title')).toHaveText('History Page Row Replaced pawl')
  // The start of a long comment is cut at 46 characters, with an ellipsis.
  await expect(oneOff.locator('.history-item__subtitle'))
    .toHaveText('History Page Row Winch · ' + '1234567890'.repeat(4) + '123456…')
  expect(await oneOff.getAttribute('class')).toBe(await row.getAttribute('class'))
})

test('on a computer the row also shows the reading, the place and who did it, in columns that stay aligned', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Columns Engine', tracks_hours: true, hours: 900 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page Columns Oil', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', {
    task_id: task.id, date: '2026-02-03', hours_at: 512, location: 'Yard', performed_by: 'Boatyard',
  })
  await apiPost(page, '/spaces/my-space/interventions', {
    task_id: task.id, date: '2026-01-15', hours_at: 490, location: 'A long place name that must not move the columns', performed_by: 'Skipper',
  })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const row = page.locator('.history-item').filter({ hasText: 'History Page Columns Oil' }).first()
  await expect(row.locator('.history-item__reading')).toContainText('512 h')
  await expect(row.locator('.history-item__place')).toHaveText('Yard')
  await expect(row.locator('.history-item__by')).toHaveText('Boatyard')

  // The columns stay aligned from row to row, whatever their content.
  for (const cls of ['.history-item__reading', '.history-item__place', '.history-item__by', '.history-item__date']) {
    const xs = await page.locator(cls).evaluateAll(all => all.map(el => el.getBoundingClientRect().x))
    expect(xs.length).toBe(2)
    expect(xs[0]).toBe(xs[1])
  }
})

test('a long reading — an hour-meter replacement with its total — is never cut, and the columns stay aligned', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Long Reading Engine', tracks_hours: true, hours: 1491 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page Long Reading Service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-15', hours_at: 490 })
  await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: eq.id, exceptional_label: 'History Page Long Reading Meter swap', date: '2026-02-03', hours_at: 1434, meter_start: 0,
  })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const row = page.locator('.history-item').filter({ hasText: 'History Page Long Reading Meter swap' })
  const reading = row.locator('.history-item__reading')
  await expect(reading).toContainText('1,434 h → 0 h (total ')
  // Never cut: the whole reading fits its column, ellipsis or not.
  expect(await reading.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  // The columns stay aligned from row to row, whatever their content.
  for (const cls of ['.history-item__reading', '.history-item__place', '.history-item__by', '.history-item__date']) {
    const xs = await page.locator(cls).evaluateAll(all => all.map(el => el.getBoundingClientRect().x))
    expect(xs.length).toBe(2)
    expect(xs[0]).toBe(xs[1])
  }
})

test('the filters are in the address, and Back returns to them', async ({ page }) => {
  const eqA = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Filter Boat A' })
  const eqB = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Filter Boat B' })
  const taskA = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eqA.id, name: 'History Page Filter Service A', months_interval: 12 })
  const taskB = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eqB.id, name: 'History Page Filter Service B', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: taskA.id, date: '2026-01-15' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: taskB.id, date: '2026-03-10' })

  await page.goto('/s/my-space/history')
  // The run shares one database, so earlier specs may have filled the first
  // 50 rows the page shows: ask for the rest when there are more.
  await expect(page.locator('.history-item').first()).toBeVisible()
  const more = page.getByRole('button', { name: 'Show more' })
  if (await more.isVisible()) await more.click()
  await expect(page.locator('.history-item').filter({ hasText: 'History Page Filter Service A' })).toBeVisible()
  await expect(page.locator('.history-item').filter({ hasText: 'History Page Filter Service B' })).toBeVisible()

  await page.getByLabel('Equipment', { exact: true }).selectOption(String(eqA.id))
  await expect(page).toHaveURL(`/s/my-space/history?equipment=${eqA.id}`)
  await expect(page.locator('.history-item').filter({ hasText: 'History Page Filter Service A' })).toBeVisible()
  await expect(page.locator('.history-item').filter({ hasText: 'History Page Filter Service B' })).toHaveCount(0)

  // Back returns to the address before the filter, and the whole list with it.
  await page.evaluate(() => window.history.back())
  await expect(page).toHaveURL('/s/my-space/history')
  await expect(page.locator('.history-item').first()).toBeVisible()
  if (await more.isVisible()) await more.click()
  await expect(page.locator('.history-item').filter({ hasText: 'History Page Filter Service B' })).toBeVisible()
})

test('an address with an equipment or a group filter opens the list filtered, as the equipment page link does', async ({ page }) => {
  const group = await apiPost(page, '/spaces/my-space/groups', { name: 'History Page Address Group' })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Address Boat', group_id: group.id })
  const other = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Address Other' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page Address Service', months_interval: 12 })
  const otherTask = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: other.id, name: 'History Page Address Other service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-15' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: otherTask.id, date: '2026-01-16' })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.getByLabel('Equipment', { exact: true })).toHaveValue(String(eq.id))
  await expect(page.locator('.history-item').filter({ hasText: 'History Page Address Service' })).toBeVisible()
  await expect(page.locator('.history-item').filter({ hasText: 'History Page Address Other service' })).toHaveCount(0)

  await page.goto(`/s/my-space/history?group=${group.id}`)
  await expect(page.getByLabel('Equipment', { exact: true })).toHaveValue(`g:${group.id}`)
  await expect(page.locator('.history-item').filter({ hasText: 'History Page Address Service' })).toBeVisible()
  await expect(page.locator('.history-item').filter({ hasText: 'History Page Address Other service' })).toHaveCount(0)
})

test('the date range is in the address too', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Dates Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page Dates Service', months_interval: 1 })
  for (const day of ['2025-09-30', '2025-10-15', '2025-11-01']) {
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: day })
  }

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await page.getByLabel('From', { exact: true }).fill('2025-10-01')
  await expect(page).toHaveURL(`/s/my-space/history?equipment=${eq.id}&from=2025-10-01`)
  const rows = page.locator('.history-item')
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'Sep 30' })).toHaveCount(0)

  await page.getByLabel('To', { exact: true }).fill('2025-10-31')
  await expect(page).toHaveURL(`/s/my-space/history?equipment=${eq.id}&from=2025-10-01&to=2025-10-31`)
  await expect(rows).toHaveCount(1)
})

test('the date inputs have visible From and To labels, and changing a date replaces the address, adding no history entry per change', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Date Entry Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page Date Entry Service', months_interval: 1 })
  for (const day of ['2025-09-30', '2025-10-15', '2025-11-01']) {
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: day })
  }

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.locator('.history-item')).toHaveCount(3)
  const from = page.getByLabel('From', { exact: true })
  const to = page.getByLabel('To', { exact: true })
  await expect(from).toBeVisible()
  await expect(to).toBeVisible()

  // Typing a date goes keystroke by keystroke: each change replaces the
  // address instead of pushing a browser history entry of its own.
  const before = await page.evaluate(() => window.history.length)
  await from.fill('2025-10-01')
  await expect(page).toHaveURL(`/s/my-space/history?equipment=${eq.id}&from=2025-10-01`)
  await from.fill('2025-10-02')
  await from.fill('2025-10-03')
  await to.fill('2025-10-31')
  expect(await page.evaluate(() => window.history.length)).toBe(before)
  await expect(page).toHaveURL(`/s/my-space/history?equipment=${eq.id}&from=2025-10-03&to=2025-10-31`)
})

test('the page shows the first 50 rows, then Show more in place', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page More Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page More Service', months_interval: 1 })
  const base = new Date('2026-06-30T00:00:00Z').getTime()
  for (let i = 0; i < 51; i++) {
    const date = new Date(base - i * 86400000).toISOString().slice(0, 10)
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date })
  }

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.locator('.history-item')).toHaveCount(50)
  const more = page.getByRole('button', { name: 'Show more' })
  await expect(more).toBeVisible()
  await more.click()
  await expect(page.locator('.history-item')).toHaveCount(51)
  await expect(more).toHaveCount(0)
})

test('after Show more, a row and Back keep the number of rows shown and the scroll position', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Back Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page Back Service', months_interval: 1 })
  const base = new Date('2026-06-30T00:00:00Z').getTime()
  for (let i = 0; i < 51; i++) {
    const date = new Date(base - i * 86400000).toISOString().slice(0, 10)
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date })
  }

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.locator('.history-item')).toHaveCount(50)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(page.locator('.history-item')).toHaveCount(51)

  // Scrolled to the bottom, the last row is in view and opens the past-work
  // page on a full page load.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const scrolled = await page.evaluate(() => window.scrollY)
  expect(scrolled).toBeGreaterThan(0)
  await page.locator('.history-item').last().click()
  await expect(page).toHaveURL(/\/s\/my-space\/history\/\d+$/)

  // Back returns to the same address (navigation.md, "Pages below a section":
  // at the same scroll position), with all 51 rows still shown.
  await page.locator('.topbar__back').click()
  await expect(page).toHaveURL(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.locator('.history-item')).toHaveCount(51)
  await expect.poll(async () => {
    const y = await page.evaluate(() => window.scrollY)
    return Math.abs(y - scrolled) <= 2
  }).toBe(true)
})

test('filters that match nothing say so, and Clear the filters brings the list back', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Empty Boat' })
  const other = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Empty Other' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page Empty Service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-15' })

  await page.goto(`/s/my-space/history?equipment=${other.id}`)
  await expect(page.getByText('Nothing matches these filters.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear the filters' }).click()
  await expect(page).toHaveURL('/s/my-space/history')
  // The list is back. The run shares one database, so earlier specs may have
  // filled the first 50 rows the page shows: ask for the rest when there are
  // more. Waiting for the empty text to go first lets the list re-render.
  await expect(page.getByText('Nothing matches these filters.')).toHaveCount(0)
  const more = page.getByRole('button', { name: 'Show more' })
  if (await more.isVisible()) await more.click()
  await expect(page.locator('.history-item').filter({ hasText: 'History Page Empty Service' })).toBeVisible()
})

test('below 1024 px the reading, place and who are hidden, and the dates hide behind a Dates button that says what it holds', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Narrow Columns Boat', tracks_hours: true, hours: 100 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'History Page Narrow Columns Service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', {
    task_id: task.id, date: '2026-02-03', hours_at: 90, location: 'Pontoon', performed_by: 'Rigger',
  })

  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  await expect(page.locator('.history-item__reading')).toBeHidden()
  await expect(page.locator('.history-item__place')).toBeHidden()
  await expect(page.locator('.history-item__by')).toBeHidden()

  const dates = page.getByRole('button', { name: 'Dates', exact: true })
  await expect(dates).toBeVisible()
  await expect(page.getByLabel('From', { exact: true })).toBeHidden()
  await dates.click()
  await expect(page.getByLabel('From', { exact: true })).toBeVisible()
  await page.getByLabel('From', { exact: true }).fill('2025-01-01')
  await expect(page.getByRole('button', { name: 'Since Jan 1, 2025' })).toBeVisible()
  await expect(page).toHaveURL(`/s/my-space/history?equipment=${eq.id}&from=2025-01-01`)
})

test.describe('on a 360 px wide phone', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test('no title is cut: it wraps, and nothing scrolls sideways', async ({ page }) => {
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'History Page Phone Boat' })
    const task = await apiPost(page, '/spaces/my-space/tasks', {
      equipment_id: eq.id,
      name: 'History Page Phone Check the port winch drum, the falls, the blocks and the shackles before every season',
      months_interval: 12,
    })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })

    await page.goto(`/s/my-space/history?equipment=${eq.id}`)
    const title = page.locator('.history-item__title').filter({ hasText: 'History Page Phone Check' })
    await expect(title).toBeVisible()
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
