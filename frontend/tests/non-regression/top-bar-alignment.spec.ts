import { expect, test } from '../fixtures'
import type { Locator } from '@playwright/test'

/**
 * Issue #361, answer 9 (doc/gui/navigation.md, "Top bar"): on a computer,
 * the bar's first item moves 14 px to the left — its own inner padding — so
 * that its text starts where the page's content starts, and its background
 * when active extends past the margin. With two spaces or more the switcher
 * comes first and nothing moves: it has a visible frame, whose edge is
 * already on the page's margin.
 *
 * Desktop only: below 1024 px the bottom tabs replace the top bar, and the
 * mobile project runs only the smoke, navigation and mobile-* specs.
 */

/** The left edge of an element's text, in px. */
async function textLeft(locator: Locator): Promise<number> {
  return locator.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return range.getBoundingClientRect().left
  })
}

test('the top bar first item lines its text up with the page content on a computer', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.goto('/s/my-space/equipments')

  const title = page.locator('.page h1').first()
  await expect(title).toHaveText('Equipment')
  const home = page.locator('.navbar-desktop .navbar__link').first()
  await expect(home).toHaveText('Home')

  // The link's text starts where the page's content starts; today it sits
  // 14 px to the right, the link's own inner padding.
  const titleLeft = await textLeft(title)
  expect(Math.abs((await textLeft(home)) - titleLeft)).toBeLessThanOrEqual(1)
})

test('the active first item background extends past the margin on a computer', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.goto('/s/my-space/')

  // Home's header title sits on the page's margin, as the content does.
  const title = page.locator('.home-header__name')
  await expect(title).toBeVisible()
  const home = page.locator('.navbar-desktop .navbar__link').first()
  await expect(home).toHaveText('Home')
  await expect(home).toHaveClass(/active/)

  const titleLeft = await textLeft(title)
  expect(Math.abs((await textLeft(home)) - titleLeft)).toBeLessThanOrEqual(1)
  // The background extends past the margin by the link's 14 px padding.
  const box = await home.boundingBox()
  expect(box).not.toBeNull()
  expect(Math.abs(box!.x - (titleLeft - 14))).toBeLessThanOrEqual(1)
})

test('with two spaces the switcher comes first and nothing moves', async ({ page }) => {
  // The open instance has one space, so the list is stubbed, as
  // tour.spec.ts does.
  await page.route(/\/api\/spaces$/, route => route.request().method() === 'GET'
    ? route.fulfill({ json: [
        { slug: 'my-space', name: 'Top Bar Boat', drawing: 'none', role: null },
        { slug: 'other-space', name: 'Top Bar House', drawing: 'none', role: null },
      ] })
    : route.fallback())
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.goto('/s/my-space/')

  const switcher = page.locator('.navbar-desktop .space-switcher__button')
  await expect(switcher).toBeVisible()
  const title = page.locator('.home-header__name')
  await expect(title).toBeVisible()
  const titleLeft = await textLeft(title)

  // The switcher's frame edge is already on the page's margin.
  const switcherBox = await switcher.boundingBox()
  expect(switcherBox).not.toBeNull()
  expect(Math.abs(switcherBox!.x - titleLeft)).toBeLessThanOrEqual(1)

  // Nothing moves: the first link keeps its place right after the switcher,
  // the switcher's own margin and the inner's gap between them.
  const home = page.locator('.navbar-desktop .navbar__link').first()
  await expect(home).toHaveText('Home')
  const homeBox = await home.boundingBox()
  expect(homeBox).not.toBeNull()
  const gap = parseFloat(await page.locator('.navbar-desktop__inner').evaluate(el => getComputedStyle(el).columnGap))
  const switcherMargin = parseFloat(await page.locator('.navbar-desktop .space-switcher').evaluate(el => getComputedStyle(el).marginRight))
  expect(Math.abs(homeBox!.x - (switcherBox!.x + switcherBox!.width + switcherMargin + gap))).toBeLessThanOrEqual(1)
})
