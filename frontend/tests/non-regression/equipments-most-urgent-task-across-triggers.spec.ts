import { API, apiPost, expect, test, type Page } from '../fixtures'

/**
 * Bug: on the Equipments page, the status summary of an equipment with several
 * tasks due soon picked the wrong most urgent one when they were due by
 * different triggers. The card now names the most urgent due-soon task's
 * timing text, the first in the urgency order (doc/data-model.md, "Ranking
 * tasks by urgency"; doc/gui/equipments.md, "Card"). The overdue timing text
 * the card showed before #322 is dropped by the spec; the count of overdue
 * tasks is pinned by equipment-card-lines.spec.ts.
 * Issue: https://github.com/vtellier/OpenMaintenance/issues/68
 * Fixed in: open
 */

/** A calendar day n days from today, as a YYYY-MM-DD date. */
function dayFromToday(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function createEquipment(page: Page, name: string, hours: number, commissionedDaysAgo: number) {
  return apiPost(page, '/spaces/my-space/equipments', {
    name, tracks_hours: true, hours, commissioned_at: dayFromToday(-commissionedDaysAgo),
  })
}

function cardLine(page: Page, equipmentName: string) {
  return page.locator('.card').filter({ hasText: equipmentName })
}

test('a task due soon by hours with a further-through months task can be the most urgent', async ({ page }) => {
  // Hour-meter at 100 h, in service for 350 days.
  const eq = await createEquipment(page, 'Urgency Future Date Eq', 100, 350)

  // Every 101 h, never done: due at 101 h, 1 h left, 99% through its interval.
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Future Date Hours Task', hours_interval: 101 })
  // Every 12 months, due in about 15 days, 96% through its interval.
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Future Date Months Task', months_interval: 12 })

  await page.goto('/s/my-space/equipments')

  // Both are due soon; the hours task is further through its interval, so its
  // timing text is the one the card names.
  const card = cardLine(page, 'Urgency Future Date Eq')
  await expect(card).toContainText('1 h left')
  await expect(card).not.toContainText('Next on')
})

test('a task due soon by months further through its interval outranks one by hours', async ({ page }) => {
  // Hour-meter at 91 h, in service for 340 days.
  const eq = await createEquipment(page, 'Urgency Clock Hours Eq', 91, 340)

  // Every 100 h, never done: due at 100 h, 9 h left, 91% through its interval.
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Clock Hours Hours Task', hours_interval: 100 })
  // Every 12 months, due in about 25 days, 93% through its interval.
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Clock Hours Months Task', months_interval: 12 })

  await page.goto('/s/my-space/equipments')

  // The months task is further through its interval, so its timing text wins.
  const card = cardLine(page, 'Urgency Clock Hours Eq')
  await expect(card).toContainText(/Next on \d{1,2} [A-Z][a-z]{2}/)
  await expect(card).not.toContainText('9 h left')
})
