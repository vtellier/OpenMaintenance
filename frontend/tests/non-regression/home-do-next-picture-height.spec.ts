import { apiPost, expect, test } from '../fixtures'
import { scopeLists } from '../home-helpers'

/**
 * Bug: on a computer the pictures of Home's Do next cards were 120 px high
 * (the card frame's fallback height), where the approved prototype draws
 * them 150 px (doc/gui/dashboard.md, "Do next"). Issue: #356.
 */

test('on a computer the Do next card pictures are 150 px high', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Do Next Height Engine', icon: '⛵' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Do Next Height Oil', months_interval: 1 })
  // An old past work makes the task overdue, so Home lists it in Do next.
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '1970-01-01' })

  // The run shares one database, so the lists Home loads are scoped to this
  // spec's equipment (tests/home-helpers.ts): no other spec's overdue task
  // can take the card slots this task must hold.
  await scopeLists(page, [eq.id])
  await page.goto('/s/my-space/')
  const card = page.locator('.do-next__grid').locator('.card').filter({ hasText: 'Do Next Height Oil' })
  const picture = card.locator('.card__picture')
  await expect(picture).toBeVisible()
  const box = await picture.boundingBox()
  expect(box).not.toBeNull()
  expect(Math.round(box!.height)).toBe(150)
})
