import { apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: what changes on a phone besides the tab bar
 * (doc/gui/equipments.md, "Layout"; doc/gui/history.md, "Responsive layout").
 * Issue: #150, #168
 *
 * Runs only in the `mobile` project (playwright.config.ts).
 */

test('the add-equipment form fits the screen, and the new card is listed', async ({ page }) => {
  await page.goto('/s/my-space/equipments')
  await expect(page.getByRole('heading', { name: 'Equipment', exact: true, level: 1 })).toBeVisible()
  // On a phone the floating button is the only add control (#168).
  const fab = page.getByRole('button', { name: 'Add equipment', exact: true })
  await expect(fab).toBeVisible()
  await fab.tap()

  const modal = page.locator('.modal')
  await expect(modal.getByRole('heading', { name: 'Add equipment' })).toBeVisible()
  const width = page.viewportSize()!.width
  await expect.poll(async () => {
    const box = await modal.boundingBox()
    return box !== null && box.x >= 0 && box.x + box.width <= width
  }, { message: 'the form lies within the screen width' }).toBe(true)

  await modal.getByPlaceholder('e.g. Main Engine').fill('Mobile Add Canoe')
  await modal.getByRole('button', { name: 'Save', exact: true }).tap()
  await expect(modal).toBeHidden()
  await expect(page.locator('.equipment-card').filter({ hasText: 'Mobile Add Canoe' })).toBeVisible()
})

// Issue: https://github.com/vtellier/OpenMaintenance/issues/168
test('the floating + button adds an equipment, above the tab bar', async ({ page }) => {
  await page.goto('/s/my-space/equipments')
  await expect(page.getByRole('heading', { name: 'Equipment', exact: true, level: 1 })).toBeVisible()

  // The floating button's name: its visible text is only a "+".
  const fab = page.getByRole('button', { name: 'Add equipment', exact: true })
  await expect(fab).toBeVisible()
  const tabBar = page.locator('.navbar-mobile')
  await expect(tabBar).toBeVisible()
  await expect.poll(async () => {
    const fabBox = await fab.boundingBox()
    const tabBarBox = await tabBar.boundingBox()
    return fabBox !== null && tabBarBox !== null && fabBox.y + fabBox.height <= tabBarBox.y
  }, { message: 'the floating button sits above the tab bar' }).toBe(true)
  // On a phone the header button hides: the floating one replaces it.
  await expect(page.getByRole('button', { name: '+ Add equipment', exact: true })).toBeHidden()

  await fab.tap()
  const modal = page.locator('.modal')
  await modal.getByPlaceholder('e.g. Main Engine').fill('Mobile Fab Kayak')
  await modal.getByRole('button', { name: 'Save', exact: true }).tap()

  await expect(modal).toBeHidden()
  await expect(page.locator('.equipment-card').filter({ hasText: 'Mobile Fab Kayak' })).toBeVisible()
})

// Issue: https://github.com/vtellier/OpenMaintenance/issues/168
test('scrolled to the end, the floating + button leaves the last card uncovered', async ({ page }) => {
  // Enough cards that the list scrolls; "Zz" sorts them after the other specs' cards.
  for (let i = 1; i <= 10; i++) {
    await apiPost(page, '/spaces/my-space/equipments', { name: `Zz Mobile Scroll ${String(i).padStart(2, '0')}` })
  }
  await page.goto('/s/my-space/equipments')
  const lastCard = page.locator('.equipment-card').filter({ hasText: 'Zz Mobile Scroll 10' })
  await expect(lastCard).toBeVisible()
  const fab = page.getByRole('button', { name: 'Add equipment', exact: true })
  await expect(fab).toBeVisible()

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(async () => {
    const cardBox = await lastCard.boundingBox()
    const fabBox = await fab.boundingBox()
    return cardBox !== null && fabBox !== null && cardBox.y + cardBox.height <= fabBox.y
  }, { message: "the last card's bottom is at or above the floating button's top" }).toBe(true)
})

test('History shows each intervention as a card, its date under its task, with no table header', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Mobile History Winch' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Mobile History Grease', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03', location: 'Mobile History Pontoon' })

  await page.goto('/s/my-space/history')
  const card = page.locator('.history-item').filter({ hasText: 'Mobile History Grease' })
  await expect(card).toBeVisible()
  await expect(card).toContainText('3 Feb')
  await expect(card).toContainText('Mobile History Pontoon')
  await expect(card.getByRole('button', { name: 'Edit' })).toBeVisible()

  await expect(page.locator('.history-header')).toBeHidden()
  const taskLine = card.getByText('Mobile History Winch / Mobile History Grease')
  const dateLine = card.getByText('3 Feb')
  await expect.poll(async () => {
    const taskBox = await taskLine.boundingBox()
    const dateBox = await dateLine.boundingBox()
    return taskBox !== null && dateBox !== null && dateBox.y >= taskBox.y + taskBox.height
  }, { message: 'the date starts below the task line' }).toBe(true)
})

// Review of #319: at 360 px, the equipment page's "Export", "Report" and
// "+ Add task" ran past the page margin (doc/gui/design.md, "Layout": from
// 360 px wide, nothing scrolls sideways).
test.describe('on a 360 px wide phone', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test("the maintenance program's actions stay inside the page margins", async ({ page }) => {
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Narrow Phone Tender' })
    await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Narrow Phone Check', months_interval: 12 })

    await page.goto(`/s/my-space/equipments/${eq.id}`)
    const heading = page.getByRole('heading', { name: 'Maintenance program', level: 2 })
    await expect(heading).toBeVisible()
    const margin = (await heading.boundingBox())!.x

    for (const control of [
      page.getByRole('button', { name: 'Export' }),
      page.getByRole('link', { name: 'Report' }),
      page.getByRole('button', { name: '+ Add task' }),
    ]) {
      const box = (await control.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(margin)
      expect(box.x + box.width).toBeLessThanOrEqual(360 - margin)
    }
  })
})
