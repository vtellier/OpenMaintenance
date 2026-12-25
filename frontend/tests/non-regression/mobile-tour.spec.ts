import { apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'
import type { Locator } from '@playwright/test'

/**
 * Flow, not a bug: the tour of Home on a phone (doc/gui/dashboard.md, "Tour";
 * doc/gui/navigation.md) — the steps that point at the navigation point at
 * the bottom tabs, Log work, Search and Equipment, the top bar being hidden
 * on a phone. Issue: #327, slice 1.
 *
 * Like tour.spec.ts, the file opts out of the seen mark the shared fixture
 * writes, so the test meets the tour as a first visit does.
 */
test.use({ markTourSeen: false })

/** The local today plus offset days, as the app's today parameter reads it. */
function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

/** An equipment with one overdue task, so Do next has a card to point at. */
async function makeOverdueTask(page: Page, equipmentName: string, taskName: string) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: equipmentName })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: taskName, months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: day(-60) })
}

/** The lit hole wraps the part a step points at, snugly (doc/gui/dashboard.md, "Tour"). */
async function expectHoleOver(page: Page, target: Locator) {
  await expect.poll(async () => {
    const hole = await page.locator('.tour__hole').boundingBox()
    const box = await target.boundingBox()
    if (hole === null || box === null) return false
    const wraps = hole.x <= box.x + 1 && hole.y <= box.y + 1
      && hole.x + hole.width >= box.x + box.width - 1
      && hole.y + hole.height >= box.y + box.height - 1
    const snug = hole.width - box.width < 24 && hole.height - box.height < 24
    return wraps && snug
  }).toBe(true)
}

test('on a phone the tour points at the bottom tabs for Log work, Search and Equipment', async ({ page }) => {
  await makeOverdueTask(page, 'Tour Mobile Boat', 'Tour Mobile Task')
  await page.goto('/')

  const tip = page.locator('.tour__tip')
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('1 of 6')
  await expectHoleOver(page, page.locator('.do-next__grid .card').first())

  for (let n = 2; n <= 3; n++) {
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(tip).toContainText(`${n} of 6`)
  }

  // Step 4: Log work, the middle tab.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('4 of 6')
  await expect(tip).toContainText('Log what you did')
  await expectHoleOver(page, page.locator('.navbar-mobile').getByRole('link', { name: 'Log work' }))

  // Step 5: Search, the last tab.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('5 of 6')
  await expect(tip).toContainText('Find anything')
  await expectHoleOver(page, page.locator('.navbar-mobile').getByRole('link', { name: 'Search' }))

  // Step 6: Equipment, in the navigation.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('6 of 6')
  await expect(tip).toContainText('All your equipment')
  await expectHoleOver(page, page.locator('.navbar-mobile').getByRole('link', { name: 'Equipment' }))
})
