import { apiPost, expect, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: the app shell's navigation of the new look
 * (doc/gui/navigation.md, "Navigation pattern (responsive)"; the words of
 * doc/gui/design.md, "Words on screen").
 * Issue: #150, #319
 *
 * Runs in both projects: on desktop the navigation in view is the top
 * bar, on a phone the bottom tabs. The other one is hidden, so the spec
 * only ever finds the one the viewport shows.
 *
 * The top bar of the old look had the app's name as a link to the
 * Dashboard; the new spec drops it (navigation.md lists the switcher,
 * the sections, the search box and Log work), so the test that pinned
 * it is gone.
 */

const sections = [
  { name: 'Home', path: '/s/my-space/', h1: 'My space' },
  { name: 'Equipment', path: '/s/my-space/equipments', h1: 'Equipment' },
  { name: 'History', path: '/s/my-space/history', h1: 'History' },
]

/** The navigation the viewport shows: the top bar, or the bottom tabs. */
function appNav(page: Page) {
  return page.locator('.navbar-desktop').or(page.locator('.navbar-mobile')).filter({ visible: true })
}

/** Checks that `current` is the one highlighted section. */
async function expectHighlighted(page: Page, current: string) {
  for (const s of sections) {
    const link = appNav(page).getByRole('link', { name: s.name })
    if (s.name === current) await expect(link).toHaveClass(/(^|\s)active(\s|$)/)
    else await expect(link).not.toHaveClass(/(^|\s)active(\s|$)/)
  }
}

test('opening the app at / lands on Home', async ({ page }) => {
  await page.goto('/')
  await page.waitForURL('/s/my-space/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My space')
  await expectHighlighted(page, 'Home')
})

test('each section is one click away in the navigation, and is highlighted once open', async ({ page }) => {
  await page.goto('/settings')

  for (const s of sections) {
    await appNav(page).getByRole('link', { name: s.name }).click()
    await page.waitForURL(s.path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(s.h1)
    await expectHighlighted(page, s.name)
  }
})

test('Settings is one click away: a link in the top bar, the gear on Home on a phone', async ({ page, isMobile }) => {
  await page.goto('/s/my-space/')
  if (isMobile) {
    // On a phone Settings is not a tab: the gear at the top right of Home.
    await page.getByRole('link', { name: 'Settings', exact: true }).click()
  } else {
    await appNav(page).getByRole('link', { name: 'Settings' }).click()
  }
  await page.waitForURL('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
})

test('the Settings gear of Home shows on a phone only, not at the top bar width', async ({ page, isMobile }) => {
  await page.goto('/s/my-space/')
  const gear = page.locator('.home-header__gear')
  if (isMobile) {
    await expect(gear).toBeVisible()
  } else {
    // From 1024 px up Settings is a link of the top bar, and the gear must
    // not show beside it (review of #319: the icon button's display:grid
    // overrode the gear's display:none at 1280 px).
    await expect(gear).toBeHidden()
    await expect(appNav(page).getByRole('link', { name: 'Settings' })).toBeVisible()
  }
})

test("Home's header is full width, joined to the top bar, with the space's name as its h1", async ({ page, isMobile }) => {
  await page.goto('/s/my-space/')

  const header = page.locator('.home-header')
  await expect(header).toBeVisible()

  // Full width: the deep background spans the screen, not the page column
  // (review of #319: the header sat inset in the page column).
  const box = await page.evaluate(() => {
    const r = document.querySelector('.home-header')!.getBoundingClientRect()
    return { left: r.left, width: r.width, top: r.top, docWidth: document.documentElement.clientWidth }
  })
  expect(Math.round(box.left)).toBe(0)
  expect(Math.round(box.width)).toBe(box.docWidth)

  // The space's name is the page's h1, with today's date under it. The open
  // instance's drawing is always none, so the header stays plain; the
  // drawing itself is pinned in home-do-next.spec.ts with a stubbed list
  // (doc/gui/dashboard.md, "Header").
  await expect(page.getByRole('heading', { name: 'My space', level: 1 })).toBeVisible()
  await expect(header).toContainText(/\d{1,2} [A-Z][a-z]+/)

  if (isMobile) {
    await expect(page.locator('.home-header__gear')).toBeVisible()
  } else {
    // Joined to the top bar: no page background between the two deep blocks.
    const joined = await page.evaluate(() => {
      const h = document.querySelector('.home-header')!.getBoundingClientRect()
      const bar = document.querySelector('.navbar-desktop')!.getBoundingClientRect()
      return { headerTop: h.top, barBottom: bar.bottom }
    })
    expect(Math.round(joined.headerTop)).toBe(Math.round(joined.barBottom))
  }
})

test('an equipment page highlights Equipment', async ({ page }) => {
  // Both projects create it: the page is found by its id, not its name.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Navigation Highlight Pump' })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByRole('heading', { name: 'Navigation Highlight Pump', level: 1 })).toBeVisible()
  await expectHighlighted(page, 'Equipment')
})

test('Log work in the navigation opens the Log work page, with nothing ticked yet', async ({ page }) => {
  await page.goto('/s/my-space/')

  await appNav(page).getByRole('link', { name: 'Log work' }).click()

  await page.waitForURL('/s/my-space/log')
  // Step 1, choose the jobs (doc/gui/interventions.md): nothing is ticked
  // yet, so the Continue button asks for one.
  await expect(page.getByRole('heading', { name: 'Log work', level: 1 })).toBeVisible()
  await expect(page.getByText('Tick everything you did. You give the date and place once.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tick at least one task' })).toBeDisabled()
})

test('logging work from the navigation saves the job, and the History shows it', async ({ page, isMobile }) => {
  // Both projects run this spec against the same backend, so the names carry
  // the project: the History would otherwise show the other project's job too.
  const suffix = isMobile ? 'Phone' : 'Desktop'
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: `Nav Log Save Pump ${suffix}` })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `Nav Log Save Task ${suffix}`, months_interval: 12 })
  await page.goto('/s/my-space/')

  await appNav(page).getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL('/s/my-space/log')

  // Step 1: tick the task, then Continue; step 2 asks nothing that is not
  // already answered, so one tap saves.
  await page.locator('.log-work__task').filter({ hasText: `Nav Log Save Task ${suffix}` }).getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await page.getByRole('button', { name: 'Save 1 job' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  // Done returns Home, the page Log work was opened from.
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/$/)

  await page.goto('/s/my-space/history')
  await expect(page.locator('.history-item').filter({ hasText: `Nav Log Save Task ${suffix}` })).toBeVisible()
})
