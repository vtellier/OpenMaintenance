import { apiPost, expect, test } from '../fixtures'

/**
 * Feature, not a bug: a decommissioned equipment keeps its history, and its
 * tasks are never due (doc/gui/equipments.md, doc/gui/dashboard.md,
 * doc/gui/interventions.md, ADR 0003).
 * Issue: https://github.com/vtellier/OpenMaintenance/issues/113
 */

test('decommissioning an equipment takes it off the Dashboard and the list, and keeps it for logging past work', async ({ page }) => {
  const tenders = await apiPost(page, '/spaces/my-space/groups', { name: 'Decom Tenders' })
  const old = await apiPost(page, '/spaces/my-space/equipments', { name: 'Decom Old Dinghy', group_id: tenders.id, tracks_hours: true, hours: 120 })
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Decom New Dinghy', group_id: tenders.id })
  // Never done, no commissioning date: overdue while in service.
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: old.id, name: 'Decom Hull check', months_interval: 12 })

  await page.goto('/')
  await expect(page.locator('.equipment-block').filter({ hasText: 'Decom Old Dinghy' })).toBeVisible()
  await expect(page.locator('.hours-banner')).toContainText('Decom Old Dinghy')

  // Decommission it from the edit form.
  await page.goto(`/s/my-space/equipments/${old.id}/edit`)
  await page.getByLabel('Out of service since').fill('2025-06-01')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/s/my-space/equipments/${old.id}$`))
  await expect(page.locator('.detail-header')).toContainText('Out of service')

  // The Equipment list hides it, until "Show out of service" shows it dimmed, in its group.
  await page.goto('/s/my-space/equipments')
  const section = page.locator('.equipment-group').filter({ hasText: 'Decom Tenders' })
  await expect(section.locator('.equipment-card').filter({ hasText: 'Decom New Dinghy' })).toBeVisible()
  await expect(page.locator('.equipment-card').filter({ hasText: 'Decom Old Dinghy' })).toHaveCount(0)
  await page.getByLabel(/Show out of service/).check()
  const dimmed = section.locator('.equipment-card--decommissioned').filter({ hasText: 'Decom Old Dinghy' })
  await expect(dimmed).toBeVisible()
  await expect(dimmed).toContainText('Out of service since')
  await expect(dimmed).not.toContainText('Overdue')

  // Off the Dashboard: no due task, no hour-meter reminder.
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'My space' })).toBeVisible()
  await expect(page.locator('.equipment-block').filter({ hasText: 'Decom Old Dinghy' })).toHaveCount(0)
  await expect(page.getByText('Decom Old Dinghy')).toHaveCount(0)

  // The intervention form still offers it, marked and after the equipments in service.
  await page.goto('/s/my-space/history')
  await page.getByRole('button', { name: '+ Log intervention' }).click()
  const picker = page.locator('.modal').getByLabel('Equipment', { exact: true })
  await expect(picker.getByRole('option').last()).toHaveText('Decom Old Dinghy (out of service)')
})
