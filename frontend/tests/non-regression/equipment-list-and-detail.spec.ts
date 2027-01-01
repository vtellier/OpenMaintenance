import { apiPost, expect, failedRequest, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: an equipment card on the list, and the equipment page it
 * opens — everything about the equipment on one page, with no tabs
 * (doc/gui/equipments.md, "Card" and "Equipment page"; doc/gui/dashboard.md,
 * "Flow: Jump to an equipment").
 * Issue: #150, #322
 */

/** A part of the equipment page, scoped by its heading. */
function part(page: Page, heading: string) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: heading, level: 2 }) })
}

test('a card shows its emoji, name and the one line on how it stands, and opens the equipment page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Card Detail Mower', description: 'Card Detail ride-on mower', tracks_hours: true, hours: 250,
  })
  const done = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Card Detail Blade check', months_interval: 1200 })
  // Never done, no commissioning date: incomplete (#103).
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Card Detail Belt', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: done.id, date: '2025-03-15' })
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Card Detail Bare Trailer' })

  await page.goto('/s/my-space/equipments')
  // One incomplete task: the card's one line says it may be overdue.
  const card = page.locator('.card').filter({ hasText: 'Card Detail Mower' })
  await expect(card).toContainText('Card Detail Mower')
  await expect(card).toContainText('🔧')
  await expect(card).toContainText('1 may be overdue')

  // No task at all: the line says there is no maintenance program yet.
  const bare = page.locator('.card').filter({ hasText: 'Card Detail Bare Trailer' })
  await expect(bare).toContainText('No maintenance program yet')

  await card.click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByRole('heading', { name: 'Card Detail Mower', level: 1 })).toBeVisible()
  // No tabs: the whole page, with its maintenance program and its task rows.
  await expect(page.locator('.sub-tabs')).toHaveCount(0)
  const program = part(page, 'Maintenance program')
  await expect(program).toBeVisible()
  await expect(program.locator('.list-row').filter({ hasText: 'Card Detail Belt' })).toContainText('May be overdue')
})

test('the old History, Documents and Info addresses open the same page at their part', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Tabs Detail Generator', description: 'Tabs Detail backup power', icon: '⚡',
    tracks_hours: true, hours: 75, commissioned_at: '2024-03-10',
  })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Tabs Detail Oil service', hours_interval: 100 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03', hours_at: 70 })

  // The old History address: the whole page at Done before, the address unchanged.
  await page.goto(`/s/my-space/equipments/${eq.id}/history`)
  await expect(page).toHaveURL(`/s/my-space/equipments/${eq.id}/history`)
  await expect(page.getByRole('heading', { name: 'Tabs Detail Generator', level: 1 })).toBeVisible()
  await expect(page.locator('.sub-tabs')).toHaveCount(0)
  const row = part(page, 'Done before').locator('.history-item').filter({ hasText: 'Tabs Detail Oil service' })
  // The row shows the job and its date; the reading it carried as meta text
  // is gone from Done before's rows since #356 slice 3 (it shows in History).
  await expect(row).toContainText('Feb 3')

  // The old Documents address: the Documents part.
  await page.goto(`/s/my-space/equipments/${eq.id}/documents`)
  await expect(page).toHaveURL(`/s/my-space/equipments/${eq.id}/documents`)
  const documents = part(page, 'Documents')
  await expect(documents).toContainText('No documents yet. Its manual is a good start.')
  await expect(documents.getByText('Add a document')).toBeVisible()

  // The old Info address: the About part, and the name, notes, icon and hour
  // meter the old Info tab listed as fields.
  await page.goto(`/s/my-space/equipments/${eq.id}/info`)
  await expect(page).toHaveURL(`/s/my-space/equipments/${eq.id}/info`)
  const about = part(page, 'About')
  await expect(about).toContainText('In service since')
  await expect(about).toContainText('Mar 10, 2024')
  await expect(page.getByText('Out of service since')).toHaveCount(0)
  await expect(page.locator('.equipment-notes')).toContainText('Tabs Detail backup power')
  await expect(page.locator('.equipment-picture')).toContainText('⚡')
  await expect(page.locator('.hour-meter')).toContainText('75 h')
})

test('the equipment card on Home opens its equipment page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Jump Dashboard Compressor' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Jump Dashboard Drain tank', months_interval: 1 })
  // Done 27 days ago on a 1-month interval: due in a few days, so the
  // equipment has a due-soon status on Home.
  await apiPost(page, '/spaces/my-space/interventions', {
    task_id: task.id,
    date: new Date(Date.now() - 27 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  })
  // The run shares one database: Home's lists answer with this test's own
  // equipment alone, so its card is among the few Home shows.
  await page.route(/\/api\/spaces\/[^/]+\/(equipments|tasks)(\?.*)?$/, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const list = await response.json()
    const path = new URL(route.request().url()).pathname
    const scoped = path.endsWith('/equipments')
      ? list.filter((e: { id: number }) => e.id === eq.id)
      : list.filter((t: { equipment_id: number }) => t.equipment_id === eq.id)
    return route.fulfill({ response, json: scoped })
  })

  await page.goto('/')
  // Since #325 slice 5 the equipment name on Home is its card in the
  // Equipment section, the old due-task blocks are gone.
  const card = page.locator('.home-equipment .card').filter({ hasText: 'Jump Dashboard Compressor' })
  await card.click()

  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByRole('heading', { name: 'Jump Dashboard Compressor', level: 1 })).toBeVisible()
  await expect(part(page, 'Maintenance program').locator('.list-row').filter({ hasText: 'Jump Dashboard Drain tank' })).toBeVisible()
})

test('a failed load of the list says so in place, with Try again, and a later success clears it', async ({ page, expectErrors }) => {
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Retry List Mower' })
  expectErrors(failedRequest('/api/spaces/my-space/equipments', 500))
  let fail = true
  await page.route('**/api/spaces/my-space/equipments', route => {
    if (fail && route.request().method() === 'GET') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) })
    }
    return route.continue()
  })

  await page.goto('/s/my-space/equipments')
  // A load that fails says so in place, with Try again (doc/gui/design.md, "Layout").
  const failed = page.getByRole('alert')
  await expect(failed).toContainText('Failed to load the equipment')
  await expect(failed.getByRole('button', { name: 'Try again' })).toBeVisible()

  // Try again loads the list, and the error clears.
  fail = false
  await failed.getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('.card').filter({ hasText: 'Retry List Mower' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a failed load of the equipment page says so in place, with Try again, and a later success clears it', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Retry Detail Mower' })
  expectErrors(failedRequest(`/api/equipments/${eq.id}`, 500))
  let fail = true
  await page.route(`**/api/equipments/${eq.id}`, route => {
    if (fail && route.request().method() === 'GET') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) })
    }
    return route.continue()
  })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const failed = page.getByRole('alert')
  await expect(failed).toContainText('Failed to load equipment')
  await expect(failed.getByRole('button', { name: 'Try again' })).toBeVisible()

  // Try again loads the page: a later success clears the error, and the page shows.
  fail = false
  await failed.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Retry Detail Mower', level: 1 })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
