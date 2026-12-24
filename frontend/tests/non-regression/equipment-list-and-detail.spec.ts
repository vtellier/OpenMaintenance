import { apiPost, expect, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: an equipment card on the list, and the tabs of the
 * equipment detail it opens (doc/gui/equipments.md, "Card content" and
 * "Equipment detail"; doc/gui/dashboard.md, "Flow: Jump to an equipment").
 * Issue: #150
 */

/** Yesterday's date in the browser's timezone. */
async function yesterday(page: Page): Promise<string> {
  return page.evaluate(() => {
    const d = new Date()
    d.setDate(d.getDate() - 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
}

test('a card shows its description, hour-meter, last intervention and most urgent task, and opens the Maintenance program tab', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Card Detail Mower', description: 'Card Detail ride-on mower', tracks_hours: true, hours: 250,
  })
  const done = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Card Detail Blade check', months_interval: 12 })
  // Never done, no commissioning date: incomplete (#103).
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Card Detail Belt', months_interval: 12 })
  const day = await yesterday(page)
  await apiPost(page, '/spaces/my-space/interventions', { task_id: done.id, date: day })
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Card Detail Bare Trailer' })

  await page.goto('/s/my-space/equipments')
  const card = page.locator('.equipment-card').filter({ hasText: 'Card Detail Mower' })
  await expect(card).toContainText('Card Detail ride-on mower')
  await expect(card).toContainText('250 h')
  await expect(card).toContainText('just now')
  // The Last: line shows the date in the short format ("23 Dec"), not YYYY-MM-DD.
  const dayDisplay = await page.evaluate(d => {
    const [y, m, dd] = d.split('-').map(Number)
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    return dd + ' ' + months[m - 1] + (y === new Date().getFullYear() ? '' : ' ' + y)
  }, day)
  await expect(card).toContainText(`Last: Card Detail Blade check, ${dayDisplay}`)
  await expect(card).toContainText('May be overdue')
  await expect(card).toContainText('Card Detail Belt — never done, no commissioning date')

  const bare = page.locator('.equipment-card').filter({ hasText: 'Card Detail Bare Trailer' })
  await expect(bare).toContainText('No job yet')
  await expect(bare.locator('.equipment-card__hours')).toHaveCount(0)
  await expect(bare).not.toContainText(/\d\s?h\b/)

  await card.click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByRole('heading', { name: 'Card Detail Mower', level: 1 })).toBeVisible()
  await expect(page.locator('.sub-tabs').getByRole('link', { name: 'Maintenance program' })).toHaveClass(/(^|\s)active(\s|$)/)
  await expect(page.getByRole('heading', { name: 'Maintenance program', level: 2 })).toBeVisible()
  await expect(page.locator('.task-row').filter({ hasText: 'Card Detail Belt' })).toContainText('May be overdue')
})

test('the History, Documents and Info tabs show the equipment\'s history, files and metadata', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Tabs Detail Generator', description: 'Tabs Detail backup power', icon: '⚡',
    tracks_hours: true, hours: 75, commissioned_at: '2024-03-10',
  })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Tabs Detail Oil service', hours_interval: 100 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03', hours_at: 70 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const tabs = page.locator('.sub-tabs')

  await tabs.getByRole('link', { name: 'History' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}/history`)
  await expect(tabs.getByRole('link', { name: 'History' })).toHaveClass(/(^|\s)active(\s|$)/)
  const row = page.locator('.history-item').filter({ hasText: 'Tabs Detail Oil service' })
  await expect(row).toContainText('3 Feb')
  await expect(row).toContainText('70 h')

  await tabs.getByRole('link', { name: 'Documents' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}/documents`)
  await expect(page.getByText('No documents attached.')).toBeVisible()
  await expect(page.getByText('+ Upload your first document')).toBeVisible()

  await tabs.getByRole('link', { name: 'Info' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}/info`)
  const field = (label: string) => page.locator('.form-field').filter({ hasText: label })
  await expect(field('Name')).toContainText('Tabs Detail Generator')
  await expect(field('Description')).toContainText('Tabs Detail backup power')
  await expect(field('Icon')).toContainText('⚡')
  await expect(field('Date of commissioning')).toContainText('10 Mar 2024')
  await expect(page.locator('.toggle-row')).toContainText('Enabled')
  await expect(field('Current hours')).toContainText('75 h')
  await expect(page.getByText('Date of decommissioning')).toHaveCount(0)
})

test('the equipment name on a Dashboard block opens its Maintenance program tab', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Jump Dashboard Compressor' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Jump Dashboard Drain tank', months_interval: 6 })

  await page.goto('/')
  const block = page.locator('.equipment-block').filter({ hasText: 'Jump Dashboard Compressor' })
  await block.getByRole('link', { name: 'Jump Dashboard Compressor' }).click()

  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByRole('heading', { name: 'Jump Dashboard Compressor', level: 1 })).toBeVisible()
  await expect(page.locator('.task-row').filter({ hasText: 'Jump Dashboard Drain tank' })).toBeVisible()
})

test('the equipment name on a Dashboard hour-meter banner row opens its Maintenance program tab', async ({ page }) => {
  // No reading yet: its row is never folded away with the fresh ones.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Jump Banner Genset', tracks_hours: true })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Jump Banner Oil service', hours_interval: 200 })

  await page.goto('/')
  const bannerRow = page.locator('.hours-banner__row').filter({ hasText: 'Jump Banner Genset' })
  await bannerRow.getByRole('link', { name: 'Jump Banner Genset' }).click()

  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByRole('heading', { name: 'Jump Banner Genset', level: 1 })).toBeVisible()
  await expect(page.locator('.task-row').filter({ hasText: 'Jump Banner Oil service' })).toBeVisible()
})
