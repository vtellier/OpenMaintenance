import { apiPost, expect, test } from '../fixtures'
import type { Page } from '@playwright/test'

/**
 * Bug: against the approved prototype, on the task and equipment pages the
 * page top bar sat about 16 px lower than the prototype's, and Back was
 * indented about 8 px past the page margin, on a phone and on a computer.
 * The prototype's .top takes margin -12px -10px against main.wrap's
 * padding-top (20 px on a phone, 26 px on a computer) — a net 8 px / 14 px
 * from the top of main — and starts 10 px outside the page margin, so Back
 * begins 10 px left of the page title (doc/gui/navigation.md, "Pages below a
 * section"). Issue: #357, review.
 */

/** The top bar's net top from main's top edge, Back's box against the title's, and the title's net top. */
async function geometry(page: Page) {
  const content = await page.locator('main.app-content').boundingBox()
  const topbar = await page.locator('.topbar').boundingBox()
  const back = await page.locator('.topbar__back').boundingBox()
  const title = await page.locator('main.app-content h1').first().boundingBox()
  if (content === null || topbar === null || back === null || title === null) throw new Error('a box is missing')
  return { barTop: topbar.y - content.y, backLeftOfTitle: title.x - back.x, titleTop: title.y - content.y }
}

/**
 * The bar sits at the prototype's net top, Back starts 10 px left of the
 * title, and — the review flagged only the bar — the title below stays where
 * it was (titleTop is the task page's, whose title directly follows the bar).
 */
async function expectTopBar(page: Page, url: string, netTop: number, titleTop: number | null) {
  await page.goto(url)
  await expect(page.locator('.topbar')).toBeVisible()
  const g = await geometry(page)
  expect(Math.abs(g.barTop - netTop), 'the top bar net top').toBeLessThanOrEqual(1)
  expect(Math.abs(g.backLeftOfTitle - 10), 'Back starts 10 px left of the title').toBeLessThanOrEqual(1)
  if (titleTop !== null) expect(Math.abs(g.titleTop - titleTop), 'the title below stays put').toBeLessThanOrEqual(1)
}

async function makeTaskAndEquipment(page: Page) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Top Bar Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Top Bar Oil', months_interval: 12 })
  return { eq, task }
}

test('on a computer the task and equipment top bars sit at the prototype height, Back at the page margin', async ({ page }) => {
  const { eq, task } = await makeTaskAndEquipment(page)
  await expectTopBar(page, `/s/my-space/tasks/${task.id}`, 14, 76)
  await expectTopBar(page, `/s/my-space/equipments/${eq.id}`, 14, null)
})

test.describe('on a 412 px wide phone', () => {
  test.use({ viewport: { width: 412, height: 915 } })

  test('the task and equipment top bars sit at the prototype height, Back at the page margin', async ({ page }) => {
    const { eq, task } = await makeTaskAndEquipment(page)
    await expectTopBar(page, `/s/my-space/tasks/${task.id}`, 8, 68)
    await expectTopBar(page, `/s/my-space/equipments/${eq.id}`, 8, null)
  })
})
