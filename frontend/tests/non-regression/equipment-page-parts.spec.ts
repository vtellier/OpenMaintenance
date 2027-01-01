import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: the equipment page — everything about one equipment on
 * one page, with no tabs (doc/gui/equipments.md, "Equipment page"; the task
 * rows of doc/gui/tasks.md, "Task row"; the photo grid of
 * doc/gui/photos.md). The old tab addresses open the page at their part.
 * Issue: #322
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

async function uploadTaskPhoto(page: Page, taskId: number, name: string) {
  const res = await page.request.post(`${API}/tasks/${taskId}/files`, {
    multipart: { file: { name, mimeType: 'image/png', buffer: PNG } },
  })
  expect(res.ok(), await res.text()).toBeTruthy()
}

/** A part of the page, scoped by its heading. */
function part(page: Page, heading: string) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: heading, level: 2 }) })
}

test('the page shows everything about the equipment on one page, with no tabs', async ({ page }) => {
  await page.clock.setFixedTime('2026-06-21T12:00:00Z')
  const group = await apiPost(page, '/spaces/my-space/groups', { name: 'Parts Tenders' })
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Parts Main Engine', description: 'Parts 4JH45, 45 hp diesel.', icon: '⚓',
    group_id: group.id, tracks_hours: true, hours: 512, commissioned_at: '2009-05-03',
  })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Parts Oil change', months_interval: 6 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24', hours_at: 480, comments: 'Oil changed at the yard' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)

  // No tabs: one page.
  await expect(page.locator('.sub-tabs')).toHaveCount(0)

  // The name, the notes, the hour meter.
  await expect(page.getByRole('heading', { name: 'Parts Main Engine', level: 1 })).toBeVisible()
  await expect(page.getByText('Parts 4JH45, 45 hp diesel.')).toBeVisible()
  const hourMeter = page.locator('.hour-meter')
  await expect(hourMeter).toContainText('512 h')
  await expect(hourMeter).toContainText('read')
  await expect(hourMeter.getByRole('link', { name: 'Update' })).toHaveAttribute('href', `/s/my-space/equipments/${eq.id}/edit/hours`)

  // The maintenance program and its task row.
  const program = part(page, 'Maintenance program')
  await expect(program).toContainText('What the manufacturer asks for, and how often.')
  await expect(program.getByRole('button', { name: 'Add' })).toBeVisible()
  const row = program.locator('.list-row').filter({ hasText: 'Parts Oil change' })
  await expect(row).toContainText('Every 6 months')
  await expect(row).toHaveAttribute('href', `/s/my-space/tasks/${task.id}`)

  // Report and Export under the program.
  await expect(program.getByRole('link', { name: 'Report' })).toHaveAttribute('href', `/s/my-space/equipments/${eq.id}/report`)
  await expect(program.getByRole('button', { name: 'Export' })).toBeVisible()

  // The other parts, each with its heading.
  for (const heading of ['Photos', 'Documents', 'Done before', 'About']) {
    await expect(page.getByRole('heading', { name: heading, level: 2 })).toBeVisible()
  }

  // Done before lists the job as History lists it (#356, slice 3): a picture
  // (a check mark, there being no photo), what was done, the start of its
  // comment and the date on the right. The whole row opens the past-work page
  // and carries no button — editing and deleting live there —, and the
  // equipment's name is left out, the page being about it.
  const doneBefore = part(page, 'Done before')
  await expect(doneBefore).toContainText('Parts Oil change')
  const doneRow = doneBefore.locator('.history-item').filter({ hasText: 'Parts Oil change' })
  await expect(doneRow).toHaveAttribute('href', `/s/my-space/history/${inv.id}`)
  await expect(doneRow.getByRole('button')).toHaveCount(0)
  await expect(doneRow.locator('.history-item__check')).toBeVisible()
  await expect(doneRow.locator('.history-item__title')).toHaveText('Parts Oil change')
  await expect(doneRow.locator('.history-item__subtitle')).toHaveText('Oil changed at the yard')
  await expect(doneRow.locator('.history-item__date')).toHaveText('Apr 24')
  await expect(doneRow).not.toContainText('Parts Main Engine')
  const about = part(page, 'About')
  await expect(about).toContainText('In service since')
  await expect(about).toContainText('May 3, 2009')
  await expect(about).toContainText('Group')
  await expect(about).toContainText('Parts Tenders')
  await expect(about).toContainText('Added')
  // Each fact is its own row, its label on a line of its own: the label and
  // the value never run together ("In service since3 May 2009").
  const facts = about.locator('.facts__row')
  await expect(facts).toHaveCount(3)
  await expect(facts.first().locator('span').first()).toHaveCSS('display', 'block')

  // The whole row opens the past-work page, where Edit and Delete live.
  await doneRow.click()
  await page.waitForURL(`/s/my-space/history/${inv.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Parts Oil change')
})

test('a task row opens the task page and carries no button', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Row Open Winch' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Row Open Grease', months_interval: 12 })
  // Never done, no in-service date: may be overdue.
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Row Open Anode', months_interval: 12 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const program = part(page, 'Maintenance program')
  const row = program.locator('.list-row').filter({ hasText: 'Row Open Grease' })
  await expect(row).toContainText('May be overdue')
  await expect(row.getByRole('button')).toHaveCount(0)
  await expect(row.getByRole('link')).toHaveCount(0)

  await row.click()
  await page.waitForURL(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByRole('heading', { name: 'Row Open Grease', level: 1 })).toBeVisible()
})

test('a set-aside task row adds "· set aside" to its interval text', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Row Aside Lif raft' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Row Aside Service', months_interval: 12 })
  const res = await page.request.put(`${API}/tasks/${task.id}/set-aside?today=2026-01-01`, { data: { reason: 'professional' } })
  expect(res.ok(), await res.text()).toBeTruthy()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const row = part(page, 'Maintenance program').locator('.list-row').filter({ hasText: 'Row Aside Service' })
  await expect(row).toContainText('Every 12 months · set aside')
})

test('on a decommissioned equipment the rows are in name order, with no timing text', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Row Decom Dinghy', commissioned_at: '2023-01-10', decommissioned_at: '2025-06-01',
  })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Row Decom Zinc', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Row Decom Engine oil', months_interval: 12 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  // The name block says it is out of service.
  await expect(page.getByText(/Out of service since Jun 1, 2025/)).toBeVisible()

  const rows = part(page, 'Maintenance program').locator('.list-row')
  await expect(rows).toHaveText([/Row Decom Engine oil/, /Row Decom Zinc/])
  // No timing text: the tasks of an out-of-service equipment are never due.
  await expect(rows.first()).not.toContainText(/late|over|left|May be overdue|OK/)
})

test('an empty maintenance program says what to do next, and hides Report and Export', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Row Empty Tender' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const program = part(page, 'Maintenance program')
  await expect(program).toContainText('Copy the maintenance schedule from its manual: one task per line, with its interval.')
  await expect(program.getByRole('button', { name: 'Add the first task' })).toBeVisible()
  await expect(program.getByRole('link', { name: 'Report' })).toHaveCount(0)
  await expect(program.getByRole('button', { name: 'Export' })).toHaveCount(0)
})

test('the hour-meter block offers Enter the reading while there is none', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Hour Block Genset', tracks_hours: true })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const hourMeter = page.locator('.hour-meter')
  await expect(hourMeter).toContainText('No reading yet')
  await expect(hourMeter.getByRole('link', { name: 'Enter the reading' }))
    .toHaveAttribute('href', `/s/my-space/equipments/${eq.id}/edit/hours`)
})

test('the old tab addresses open the page at their part, the address unchanged', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Old Tab Engine', commissioned_at: '2009-05-03' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Old Tab Oil', months_interval: 6 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })

  for (const [tab, heading] of [['history', 'Done before'], ['documents', 'Documents'], ['info', 'About']] as const) {
    await page.goto(`/s/my-space/equipments/${eq.id}/${tab}`)
    // The address keeps the old tab.
    await expect(page).toHaveURL(`/s/my-space/equipments/${eq.id}/${tab}`)
    // The whole page is there, with no tabs.
    await expect(page.getByRole('heading', { name: 'Old Tab Engine', level: 1 })).toBeVisible()
    await expect(page.locator('.sub-tabs')).toHaveCount(0)
    // Scrolled to the part the old tab named.
    const section = page.getByRole('heading', { name: heading, level: 2 })
    await expect(section).toBeVisible()
    await expect.poll(async () => {
      const box = await section.boundingBox()
      return box !== null && box.y >= 0 && box.y < 720
    }, { message: `${heading} is scrolled into view` }).toBe(true)
  }
})

test('one column on a phone, two columns on a computer', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Columns Engine' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Columns Oil', months_interval: 6 })

  // On a computer, the parts sit in two columns: the program on the left,
  // Photos on the right.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const program = await part(page, 'Maintenance program').boundingBox()
  const photos = await part(page, 'Photos').boundingBox()
  expect(program).not.toBeNull()
  expect(photos).not.toBeNull()
  expect(photos!.x).toBeGreaterThan(program!.x + program!.width / 2)

  // On a phone, one column, in the spec's order: the program, then Photos,
  // Documents, Done before, About.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  const ordered = ['Maintenance program', 'Photos', 'Documents', 'Done before', 'About']
  const boxes = []
  for (const heading of ordered) {
    boxes.push(await part(page, heading).boundingBox())
  }
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i]!.y).toBeGreaterThan(boxes[i - 1]!.y)
  }
})

test('the Photos part shows the 6 most recent photos, then All N photos shows the rest', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Grid Photos Engine' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Grid Photos Oil', months_interval: 6 })
  for (let i = 1; i <= 7; i++) await uploadTaskPhoto(page, task.id, `grid-photo-${i}.png`)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const photos = part(page, 'Photos')
  await expect(photos.locator('.photo-thumb')).toHaveCount(6)
  const all = photos.getByRole('button', { name: 'All 7 photos' })
  await expect(all).toBeVisible()
  await all.click()
  await expect(photos.locator('.photo-thumb')).toHaveCount(7)

  // A thumbnail opens the viewer, which goes through the grid's photos.
  await photos.locator('.photo-thumb__button').first().click()
  const viewer = page.locator('.photo-viewer')
  await expect(viewer).toBeVisible()
  await expect(viewer).toContainText('1 of 7')
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
})

test('the Photos part says where photos come from when there are none', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Grid Empty Engine' })
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(part(page, 'Photos')).toContainText('No photos yet. Those you add to tasks and past work appear here too.')
})

test('Done before lists the 6 latest jobs, with Log work and the link to its history', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Done Before Engine' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Done Before Oil', months_interval: 6 })
  for (let i = 1; i <= 7; i++) {
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: `2026-03-${String(i).padStart(2, '0')}` })
  }

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const done = part(page, 'Done before')
  await expect(done.locator('.history-item')).toHaveCount(6)
  // Log work opens the Log work screen on this equipment's tasks.
  await expect(done.getByRole('link', { name: 'Log work' }))
    .toHaveAttribute('href', `/s/my-space/log?equipment=${eq.id}`)
  await expect(done.getByRole('link', { name: 'See all in the history' }))
    .toHaveAttribute('href', `/s/my-space/history?equipment=${eq.id}`)
})

test('a long title wraps in Done before, never cut', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Wrap Done Engine' })
  const task = await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: eq.id,
    name: 'Wrap Done Check the port winch drum, the falls, the blocks and the shackles before every season',
    months_interval: 12,
  })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const title = part(page, 'Done before').locator('.history-item__title').filter({ hasText: 'Wrap Done Check' })
  await expect(title).toBeVisible()
  const metrics = await title.evaluate(el => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    height: el.getBoundingClientRect().height,
    fontSize: parseFloat(getComputedStyle(el).fontSize),
  }))
  // Not cut: no hidden overflow, and the title wraps onto several lines
  // (doc/gui/history.md, "History page": the title is never cut, it wraps).
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
  expect(metrics.height).toBeGreaterThan(metrics.fontSize * 1.5)
  // Nothing scrolls sideways from 360 px wide (doc/gui/design.md, "Layout").
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true)
})

test('Done before and Documents say so when they are empty', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Done Empty Engine' })
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(part(page, 'Done before')).toContainText('Nothing logged yet.')
  const documents = part(page, 'Documents')
  await expect(documents).toContainText('No documents yet. Its manual is a good start.')
  await expect(documents.getByText('Add a document')).toBeVisible()
})

test('About shows Not given with Give the date while a task lacks its starting point', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'About Missing Engine' })
  // Never done and no in-service date: the task lacks its starting point.
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'About Missing Oil', months_interval: 6 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const about = part(page, 'About')
  await expect(about).toContainText('In service since')
  await expect(about).toContainText('Not given')
  await expect(about.getByRole('link', { name: 'Give the date' }))
    .toHaveAttribute('href', `/s/my-space/equipments/${eq.id}/edit#commissioned-at`)
})
