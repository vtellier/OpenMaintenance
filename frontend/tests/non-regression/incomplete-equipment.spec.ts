import { apiPost, expect, test } from '../fixtures'
import type { Page } from '@playwright/test'

/**
 * Feature: an equipment or a task that lacks a value only the user can give is
 *      Incomplete, not overdue, and each screen offers the way to fill it in
 *      (doc/gui/equipments.md, "Incomplete equipment").
 * Added in: issue #103
 */

const row = (page: Page, task: string) => page.locator('.task-row').filter({ hasText: task })
const headerBadge = (page: Page) => page.locator('.detail-header__title').getByText('May be overdue', { exact: true })

test('an equipment added without a reading is incomplete until each value is filled in', async ({ page }) => {
  // Add it with the hour-meter on and the reading left empty.
  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: /Add equipment|Add your first equipment/ }).first().click()
  const modal = page.locator('.modal')
  await modal.getByPlaceholder('e.g. Main Engine').fill('Incomplete Outboard')
  await modal.locator('.toggle-switch').click()
  await expect(modal.getByLabel('Initial hours')).toHaveValue('')
  await expect(modal).toContainText("Leave empty if you don't know it yet.")
  await modal.getByRole('button', { name: /^(Add|Save|Create)/ }).click()

  const card = page.locator('.equipment-card').filter({ hasText: 'Incomplete Outboard' })
  await expect(card).toContainText('No reading yet')
  await expect(card).toContainText('No hour meter reading')
  await expect(card.locator('.due-indicator')).toHaveText('May be overdue')
  const list = await (await page.request.get('/api/spaces/my-space/equipments')).json()
  const eq = list.find((e: { name: string }) => e.name === 'Incomplete Outboard')
  expect(eq.hours).toBeNull()

  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Incomplete Gearbox oil', hours_interval: 100, months_interval: 12 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Incomplete Cartridge', kind: 'expiry' })

  // The Dashboard lists the tasks, and the banner the missing reading.
  await page.goto('/s/my-space')
  await expect(row(page, 'Incomplete Gearbox oil')).toContainText('May be overdue — never done, no in-service date · no hour meter reading')
  await expect(row(page, 'Incomplete Cartridge')).toContainText('May be overdue — no expiry date')
  const banner = page.locator('.hours-banner__row').filter({ hasText: 'Incomplete Outboard' })
  await expect(banner).toContainText('No reading yet')
  await expect(banner.getByRole('link', { name: 'Enter reading' })).toBeVisible()

  // The detail page: the badge, the hour-meter spot, no reading to correct.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const header = page.locator('.detail-header')
  await expect(headerBadge(page)).toBeVisible()
  await expect(header).toContainText('No reading yet')
  await expect(header.getByRole('link', { name: 'Correct reading' })).toHaveCount(0)

  // 1. The expiry date, from the task's row.
  await row(page, 'Incomplete Cartridge').getByRole('button', { name: 'Set expiry date' }).click()
  await expect(page.getByLabel('Expiry date printed on it')).toBeFocused()
  await expect(page.getByRole('dialog', { name: 'Edit task' }).getByText("Leave empty if you don't know it yet. The app will remind you to give it.")).toBeVisible()
  await page.getByLabel('Expiry date printed on it').fill('2099-01-31')
  await page.getByRole('dialog', { name: 'Edit task' }).getByRole('button', { name: 'Save' }).click()
  await expect(row(page, 'Incomplete Cartridge').locator('.due-indicator')).toHaveText('OK')

  // 2. The reading: an empty field cannot be saved.
  await row(page, 'Incomplete Gearbox oil').getByRole('link', { name: 'Enter reading' }).click()
  await expect(page.getByLabel('New hours')).toHaveValue('')
  await expect(page.locator('.form-field').filter({ hasText: 'Current hours' })).toContainText('No reading')
  await expect(page.getByRole('button', { name: 'Update hours' })).toBeDisabled()
  await page.getByLabel('New hours').fill('40')
  await page.getByRole('button', { name: 'Update hours' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(header).toContainText('40 h')
  await expect(header.getByRole('link', { name: 'Correct reading' })).toBeVisible()
  await expect(row(page, 'Incomplete Gearbox oil')).toContainText('May be overdue — never done, no in-service date')
  await expect(row(page, 'Incomplete Gearbox oil').getByRole('link', { name: 'Enter reading' })).toHaveCount(0)

  // 3. The date of commissioning, from the Info tab.
  await page.goto(`/s/my-space/equipments/${eq.id}/info`)
  const commissioning = page.locator('.info-tab').locator('.form-field').filter({ hasText: 'In service since' })
  await expect(commissioning).toContainText('Not set')
  await commissioning.getByRole('link', { name: 'Set date' }).click()
  await expect(page.getByLabel('In service since')).toBeFocused()
  const lastMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  await page.getByLabel('In service since').fill(lastMonth)
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

  // Nothing is missing any more.
  await expect(row(page, 'Incomplete Gearbox oil').locator('.due-indicator')).toHaveText('OK')
  await expect(headerBadge(page)).toHaveCount(0)
})

test('the Export dialog selects the incomplete tasks, and an incomplete task has its own color', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Incomplete Export Raft' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Incomplete Raft service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Raft flares', kind: 'expiry', current_expiry_date: '2020-01-01' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const color = (task: string) => row(page, task).locator('.due-indicator').evaluate(el => getComputedStyle(el).color)
  await expect(row(page, 'Incomplete Raft service')).toBeVisible()
  expect(await color('Incomplete Raft service')).not.toBe(await color('Raft flares'))

  await page.getByRole('button', { name: 'Export' }).click()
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
