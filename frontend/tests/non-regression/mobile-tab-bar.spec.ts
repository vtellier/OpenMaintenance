import { apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: on a phone, bottom tabs replace the top bar
 * (doc/gui/navigation.md, "Navigation pattern (responsive)").
 * The width where it switches is pinned too: a portrait tablet gets the
 * tab bar, a landscape tablet the top bar.
 * Issue: #150, #174, #319, #326
 *
 * Runs only in the `mobile` project (playwright.config.ts).
 */

const tabs = [
  { name: 'Home', path: '/s/my-space/', h1: 'My space' },
  { name: 'Equipment', path: '/s/my-space/equipments', h1: 'Equipment' },
  { name: 'History', path: '/s/my-space/history', h1: 'History' },
  { name: 'Search', path: '/s/my-space/search', h1: 'Search' },
]

test('the bottom tabs replace the top bar: Home, Equipment, Log work in the middle, History, Search', async ({ page }) => {
  await page.goto('/')

  await expect(page.locator('.navbar-desktop')).toBeHidden()
  const tabBar = page.locator('.navbar-mobile')
  await expect(tabBar).toBeVisible()
  // The tabs in order, each with an icon and a label; Log work is the
  // middle tab, highlighted, and links to the Log work page. Settings is
  // not a tab (the gear on Home reaches it); Search opens the Search page.
  // JSX drops the newline whitespace between the tabs, so the text runs
  // together: match with \s* between the labels.
  await expect(tabBar).toHaveText(/Home\s*Equipment\s*Log work\s*History\s*Search/)
  for (const t of tabs) {
    const tab = tabBar.getByRole('link', { name: t.name })
    await expect(tab).toBeVisible()
    await expect(tab.locator('.tabbar__icon')).toBeVisible()
  }
  const logWork = tabBar.getByRole('link', { name: 'Log work' })
  await expect(logWork).toBeVisible()
  await expect(logWork).toHaveAttribute('href', '/s/my-space/log')
  await expect(logWork.locator('.tabbar__icon')).toBeVisible()
  await expect(tabBar.getByRole('link', { name: 'Settings' })).toHaveCount(0)
  await expect(tabBar.getByRole('link', { name: 'Search' })).toHaveAttribute('href', '/s/my-space/search')
})

test('tapping a tab opens its section and highlights that tab', async ({ page }) => {
  await page.goto('/')
  const tabBar = page.locator('.navbar-mobile')

  for (const t of [...tabs.slice(1), tabs[0]]) {
    await tabBar.getByRole('link', { name: t.name }).tap()
    await page.waitForURL(t.path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.h1)
    await expect(tabBar.getByRole('link', { name: t.name })).toHaveClass(/(^|\s)active(\s|$)/)
    for (const other of tabs.filter(o => o !== t)) {
      await expect(tabBar.getByRole('link', { name: other.name })).not.toHaveClass(/(^|\s)active(\s|$)/)
    }
  }
})

test('the tab bar stays at the bottom of the screen while the page scrolls', async ({ page }) => {
  // Enough cards for the Equipment list to be taller than the screen, two per
  // row on a phone.
  for (let i = 1; i <= 16; i++) {
    await apiPost(page, '/spaces/my-space/equipments', { name: `Mobile Tab Bar Scroll ${String(i).padStart(2, '0')}` })
  }

  await page.goto('/s/my-space/equipments')
  await expect(page.locator('.card').filter({ hasText: 'Mobile Tab Bar Scroll 16' })).toBeVisible()
  const tabBar = page.locator('.navbar-mobile')
  const screenHeight = page.viewportSize()!.height

  const bottomOf = async () => {
    const box = await tabBar.boundingBox()
    return box ? Math.round(box.y + box.height) : null
  }
  await expect.poll(bottomOf).toBe(screenHeight)

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await expect.poll(bottomOf).toBe(screenHeight)
  await expect(tabBar.getByRole('link', { name: 'Log work' })).toBeInViewport()
})

test('Settings is the gear at the top right of Home, whose header names the space', async ({ page }) => {
  await page.goto('/s/my-space/')

  // The open instance has one space, so the header shows its name (with
  // two or more it would be the space switcher) and today's date.
  const header = page.locator('.home-header')
  await expect(header).toContainText('My space')
  await expect(header).toContainText(/\d{1,2} [A-Z][a-z]+/)

  const gear = page.getByRole('link', { name: 'Settings', exact: true })
  await expect(gear).toBeVisible()
  await gear.tap()
  await page.waitForURL('/settings')
})

test.describe('on a portrait tablet', () => {
  test.use({ viewport: { width: 768, height: 1024 } })

  // The tab bar shows in every viewport narrower than 1024 px: on a phone and
  // on a portrait tablet alike (doc/gui/navigation.md).
  // Issue: https://github.com/vtellier/OpenMaintenance/issues/174
  test('the tab bar replaces the top bar', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('My space')
    await expect(page.locator('.navbar-desktop')).toBeHidden()
    await expect(page.locator('.navbar-mobile')).toBeVisible()
  })
})

test.describe('on a landscape tablet', () => {
  test.use({ viewport: { width: 1024, height: 768 } })

  // 1024 px is the boundary: from that width up, the top bar shows.
  // Issue: https://github.com/vtellier/OpenMaintenance/issues/174
  test('the top bar stays, with no tab bar', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('My space')
    await expect(page.locator('.navbar-desktop')).toBeVisible()
    await expect(page.locator('.navbar-mobile')).toBeHidden()
  })
})

test('the tabs hide while the Log work page is open, and Back brings them back', async ({ page }) => {
  await page.goto('/s/my-space/')
  const tabBar = page.locator('.navbar-mobile')
  await tabBar.getByRole('link', { name: 'Log work' }).tap()
  await page.waitForURL('/s/my-space/log')
  // The page's own button has the place (doc/gui/navigation.md).
  await expect(tabBar).toBeHidden()
  await expect(page.getByRole('button', { name: 'Tick at least one task' })).toBeVisible()
  await page.goBack()
  await page.waitForURL('/s/my-space/')
  await expect(tabBar).toBeVisible()
})

test.describe('on a 360 px phone', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test('with the tabs hidden, the Continue and Save bars sit at the bottom of the screen', async ({ page }) => {
    // Enough tasks for both steps to be taller than the screen, so the bars stick.
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Narrow Phone Boat', commissioned_at: '2020-01-01' })
    for (let i = 1; i <= 12; i++) {
      await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `Narrow Phone Task ${String(i).padStart(2, '0')}`, months_interval: 12 })
    }

    const screenHeight = page.viewportSize()!.height
    const gapBelow = async () => {
      const box = await page.locator('.log-work__continue-bar').boundingBox()
      return box ? Math.round(screenHeight - (box.y + box.height)) : null
    }

    await page.goto('/s/my-space/log')
    await expect(page.locator('.navbar-mobile')).toBeHidden()
    // At the top of a long step 1 the Continue bar sticks to the bottom of the
    // screen: the hidden tabs reserve no height under it, and no form shows below.
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(gapBelow).toBeLessThanOrEqual(16)

    // Step 2 is long too: the Save bar sticks to the bottom as well.
    for (let i = 1; i <= 12; i++) {
      await page.locator('.log-work__task').filter({ hasText: `Narrow Phone Task ${String(i).padStart(2, '0')}` }).getByRole('checkbox').check()
    }
    await page.getByRole('button', { name: 'Continue with 12 jobs' }).click()
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(gapBelow).toBeLessThanOrEqual(16)
  })
})
