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
  const fresh = await apiPost(page, '/spaces/my-space/equipments', { name: 'Decom New Dinghy', group_id: tenders.id })
  // Never done, no commissioning date: incomplete while in service (#103).
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: old.id, name: 'Decom Hull check', months_interval: 12 })

  // The reading is shown 10 days old, as long as it is the stored one, so the
  // equipment is in Home's Hour meters block while in service; and the task
  // list is scoped to these equipments, as the run shares one database.
  const staleAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()
  await page.route(/\/api\/spaces\/[^/]+\/equipments(\?.*)?$/, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const equipments = await response.json()
    for (const e of equipments) {
      if (e.id === old.id && e.hours_updated_at === old.hours_updated_at) e.hours_updated_at = staleAt
    }
    await route.fulfill({ response, json: equipments })
  })
  const tasksRoute = /\/api\/spaces\/[^/]+\/tasks(\?.*)?$/
  await page.route(tasksRoute, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const tasks = await response.json()
    await route.fulfill({
      response,
      json: tasks.filter((t: { equipment_id: number }) => t.equipment_id === old.id || t.equipment_id === fresh.id),
    })
  })

  await page.goto('/')
  // In service: its incomplete task is in the Tasks that may be overdue
  // block, and its stale reading in the Hour meters block (#325 slice 2).
  await expect(page.locator('.may-be-overdue')).toContainText('Decom Hull check')
  await expect(page.locator('.hour-meters')).toContainText('Decom Old Dinghy')
  await page.unroute(tasksRoute)

  // Decommission it from the edit form.
  await page.goto(`/s/my-space/equipments/${old.id}/edit`)
  await page.getByLabel('Out of service since').fill('2025-06-01')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/s/my-space/equipments/${old.id}$`))
  await expect(page.getByText(/Out of service since Jun 1, 2025/)).toBeVisible()

  // The Equipment list hides it, until "Show out of service" shows it dimmed, in its group.
  await page.goto('/s/my-space/equipments')
  const section = page.locator('.equipment-group').filter({ hasText: 'Decom Tenders' })
  await expect(section.locator('.card').filter({ hasText: 'Decom New Dinghy' })).toBeVisible()
  await expect(page.locator('.card').filter({ hasText: 'Decom Old Dinghy' })).toHaveCount(0)
  await page.getByLabel(/Show out of service/).check()
  const dimmed = section.locator('.card--dimmed').filter({ hasText: 'Decom Old Dinghy' })
  await expect(dimmed).toBeVisible()
  await expect(dimmed).toContainText('Out of service since')
  await expect(dimmed).not.toContainText('Overdue')

  // Off the Dashboard: no task to give a date for, no hour-meter reminder.
  // The stale-reading route is still active, so a reminder would show.
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'My space' })).toBeVisible()
  await expect(page.getByText('Decom Hull check')).toHaveCount(0)
  await expect(page.getByText('Decom Old Dinghy')).toHaveCount(0)

  // The Log work screen still offers it, marked and after the equipments in
  // service (the History page's "+ Log work" goes there since #324).
  await page.goto('/s/my-space/log')
  const picker = page.getByLabel('On', { exact: true })
  await expect(picker.getByRole('option').last()).toHaveText('Decom Old Dinghy (out of service)')
})
