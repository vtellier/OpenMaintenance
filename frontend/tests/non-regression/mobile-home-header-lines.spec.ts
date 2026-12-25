import { apiPost, expect, test } from '../fixtures'

/**
 * Review of #325: at 360 px Home's overdue count and Coming up's period
 * picker wrapped onto lines of their own — the count under the Do next
 * title block, the picker under the Late tasks checkbox — where the
 * approved prototype keeps the count beside the title and the checkbox
 * beside the picker (doc/gui/dashboard.md, "Do next" and "Coming up").
 * Issue: #325
 */

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

test.describe('on a 360 px wide phone', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test("Home's overdue count stays beside the Do next title, and the period picker beside the Late tasks checkbox", async ({ page }) => {
    const eq1 = await apiPost(page, '/spaces/my-space/equipments', { name: 'Home Lines Boat' })
    const eq2 = await apiPost(page, '/spaces/my-space/equipments', { name: 'Home Lines Car' })
    const t1 = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq1.id, name: 'Home Lines Oil', months_interval: 1 })
    const t2 = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq2.id, name: 'Home Lines Tires', months_interval: 1 })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: t1.id, date: daysAgo(60) })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: t2.id, date: daysAgo(45) })

    await page.goto('/s/my-space/')
    await expect(page.getByRole('heading', { name: 'Do next', exact: true })).toBeVisible()
    await expect(page.locator('.do-next__count')).toBeVisible()
    await expect(page.locator('.coming-up__periods')).toBeVisible()

    // The count sits beside the title block, not on a line of its own under it.
    const headerBox = (await page.locator('.do-next__header').boundingBox())!
    const countBox = (await page.locator('.do-next__count').boundingBox())!
    const subtitleBox = (await page.locator('.do-next__subtitle').boundingBox())!
    expect(countBox.y).toBeLessThan(subtitleBox.y + subtitleBox.height)
    expect(countBox.x).toBeGreaterThan(headerBox.x + headerBox.width / 2)

    // The Late tasks checkbox and the period picker share one line.
    const lateBox = (await page.locator('.coming-up__late').boundingBox())!
    const periodsBox = (await page.locator('.coming-up__periods').boundingBox())!
    expect(periodsBox.y).toBeLessThan(lateBox.y + lateBox.height)
    expect(lateBox.y).toBeLessThan(periodsBox.y + periodsBox.height)

    // Nothing scrolls sideways (doc/gui/design.md, "Layout").
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true)
  })
})
