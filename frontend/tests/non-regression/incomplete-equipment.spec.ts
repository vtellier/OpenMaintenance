import { apiPost, expect, test, type Page } from '../fixtures'

/**
 * Feature: an equipment or a task that lacks a value only the user can give is
 *      Incomplete, not overdue, and each screen offers the way to fill it in
 *      (doc/gui/equipments.md, "Incomplete equipment").
 * Added in: issue #103
 */

/** A part of the equipment page, scoped by its heading. */
function part(page: Page, heading: string) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: heading, level: 2 }) })
}

/** A due-task row on Home, which still lists them as .task-row. */
const homeRow = (page: Page, task: string) => page.locator('.task-row').filter({ hasText: task })

/** A task row of the equipment page's maintenance program. */
const programRow = (page: Page, task: string) => part(page, 'Maintenance program').locator('.list-row').filter({ hasText: task })

test('an equipment added without a reading is incomplete until each value is filled in', async ({ page }) => {
  // Add it with the hour-meter on and the reading left empty.
  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Add equipment' })
  await modal.getByPlaceholder('e.g. Main Engine').fill('Incomplete Outboard')
  await modal.locator('.toggle-switch').click()
  await expect(modal.getByLabel('Reading now')).toHaveValue('')
  await expect(modal).toContainText("Leave empty if you don't know it yet.")
  await modal.getByRole('button', { name: /^(Add|Save|Create)/ }).click()

  // Saving opens the equipment's page; back on the list, the card's one line
  // names the missing reading.
  await page.waitForURL(/\/s\/my-space\/equipments\/\d+$/)
  await page.goto('/s/my-space/equipments')
  const card = page.locator('.card').filter({ hasText: 'Incomplete Outboard' })
  await expect(card).toContainText('No reading yet')
  const list = await (await page.request.get('/api/spaces/my-space/equipments')).json()
  const eq = list.find((e: { name: string }) => e.name === 'Incomplete Outboard')
  expect(eq.hours).toBeNull()

  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Incomplete Gearbox oil', hours_interval: 100, months_interval: 12 })
  const cartridge = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Incomplete Cartridge', kind: 'expiry' })

  // The Dashboard lists the tasks, and the banner the missing reading.
  await page.goto('/s/my-space')
  await expect(homeRow(page, 'Incomplete Gearbox oil')).toContainText('May be overdue — never done, no in-service date · no hour meter reading')
  await expect(homeRow(page, 'Incomplete Cartridge')).toContainText('May be overdue — no expiry date')
  const banner = page.locator('.hours-banner__row').filter({ hasText: 'Incomplete Outboard' })
  await expect(banner).toContainText('No reading yet')
  await expect(banner.getByRole('link', { name: 'Enter reading' })).toBeVisible()

  // The equipment page: the hour-meter block offers Enter the reading, the
  // program rows say may be overdue, and there is no reading to correct yet.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const hourMeter = page.locator('.hour-meter')
  await expect(hourMeter).toContainText('No reading yet')
  await expect(hourMeter.getByRole('link', { name: 'Enter the reading' })).toBeVisible()
  await page.getByRole('button', { name: 'More actions for Incomplete Outboard' }).click()
  await expect(page.getByRole('menuitem', { name: 'Correct the reading' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(programRow(page, 'Incomplete Gearbox oil')).toContainText('May be overdue')
  await expect(programRow(page, 'Incomplete Cartridge')).toContainText('May be overdue')

  // 1. The expiry date, from the task's page: its row opens the page, and
  // Give a date opens the form for what the task lacks.
  await programRow(page, 'Incomplete Cartridge').click()
  await page.waitForURL(`/s/my-space/tasks/${cartridge.id}`)
  await page.getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'Incomplete Cartridge' })
  await expect(dialog).toContainText("A rough date is enough. Leave empty the ones you don't know, they stay on the list.")
  await dialog.getByLabel('Expiry date printed on it', { exact: true }).fill('2099-01-31')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)

  // Back on the equipment page, the row no longer says may be overdue: it
  // shows when the task expires.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(programRow(page, 'Incomplete Cartridge')).toContainText('Expires 31 Jan 2099')

  // 2. The reading, from the hour-meter block's Enter the reading.
  await hourMeter.getByRole('link', { name: 'Enter the reading' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}/edit/hours`)
  await expect(page.getByLabel('Reading now')).toHaveValue('')
  // No reading yet: no sentence about confirming one.
  await expect(page.getByText(/If it has not run since/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Update hours' })).toBeDisabled()
  await page.getByLabel('Reading now').fill('40')
  await page.getByRole('button', { name: 'Update hours' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  // The reading is given: the block reads it and offers Update, and the ⋯
  // menu offers Correct the reading. The task still lacks its starting
  // point, so its row still says may be overdue.
  await expect(hourMeter).toContainText('40 h')
  await expect(hourMeter.getByRole('link', { name: 'Enter the reading' })).toHaveCount(0)
  await page.getByRole('button', { name: 'More actions for Incomplete Outboard' }).click()
  await expect(page.getByRole('menuitem', { name: 'Correct the reading' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(programRow(page, 'Incomplete Gearbox oil')).toContainText('May be overdue')

  // 3. The date of commissioning, from the About part's Give the date.
  await page.goto(`/s/my-space/equipments/${eq.id}/info`)
  const about = part(page, 'About')
  await expect(about).toContainText('In service since')
  await expect(about).toContainText('Not given')
  await about.getByRole('link', { name: 'Give the date' }).click()
  await expect(page.getByLabel('In service since')).toBeFocused()
  const lastMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  await page.getByLabel('In service since').fill(lastMonth)
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  // Nothing is missing any more: no row says may be overdue (an OK task shows
  // when it comes next, not a status word), and About gives the date.
  await expect(programRow(page, 'Incomplete Gearbox oil')).not.toContainText('May be overdue')
  await expect(programRow(page, 'Incomplete Cartridge')).not.toContainText('May be overdue')
  await expect(part(page, 'About')).not.toContainText('Not given')
  await expect(hourMeter).toContainText('40 h')
})

test('the Export dialog selects the incomplete tasks, and an incomplete task has its own color', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Incomplete Export Raft' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Incomplete Raft service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Raft flares', kind: 'expiry', current_expiry_date: '2020-01-01' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  // A row's timing text carries its color: warning for an incomplete task,
  // late for an overdue one.
  const color = (task: string, text: string | RegExp) =>
    programRow(page, task).getByText(text).evaluate(el => getComputedStyle(el).color)
  await expect(programRow(page, 'Incomplete Raft service')).toBeVisible()
  expect(await color('Incomplete Raft service', 'May be overdue')).not.toBe(await color('Raft flares', /Expired/))

  await part(page, 'Maintenance program').getByRole('button', { name: 'Export' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export tasks' })
  await dialog.getByRole('button', { name: 'May be overdue' }).click()
  await expect(dialog.getByLabel('Incomplete Raft service')).toBeChecked()
  await expect(dialog.getByLabel('Raft flares')).not.toBeChecked()
})

test('on a phone, the banner row of an equipment with no reading still shows its name', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Phone Banner Outboard', tracks_hours: true })

  await page.goto('/s/my-space')
  const name = page.locator('.hours-banner__row').getByRole('link', { name: 'Phone Banner Outboard' })
  await expect(name).toBeAttached()
  // The name is not cut: it has the width its text needs.
  expect(await name.evaluate(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth)).toBe(true)
})
