import { apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'
import type { Locator } from '@playwright/test'

/**
 * Flow, not a bug: the tour of Home (doc/gui/dashboard.md, "Tour") — six
 * steps over the real screen, each lighting the part it points at with a card
 * next to it, Next, Back and Skip, Escape skipping, "N of 6" saying where it
 * is, the first visit of a browser opening it and ending or skipping marking
 * it as seen, Settings → Show the tour playing it again, and an empty space
 * pointing the steps at their sections. Issue: #327, slice 1.
 *
 * The whole file opts out of the seen mark the shared fixture writes
 * (markTourSeen), so a test meets the tour as a first visit does; the replay
 * test writes the mark itself.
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

/** Answers GET on the four lists the screens load; `equipments` and `tasks` are the only ones not empty. */
async function stubLists(page: Page, equipments: unknown[] = [], tasks: unknown[] = []) {
  await page.route(/\/api\/spaces\/[^\/]+\/(equipments|tasks|interventions|groups)(\?.*)?$/, route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const path = new URL(route.request().url()).pathname
    const list = path.endsWith('/equipments') ? equipments : path.endsWith('/tasks') ? tasks : []
    return route.fulfill({ json: list })
  })
}

/** Waits for the page to have rendered and its effects to have run. */
async function settled(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
}

/**
 * The lit hole wraps the part a step points at, snugly: the part concerned is
 * lit, the rest darkened (doc/gui/dashboard.md, "Tour").
 */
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

test('the first Home visit shows the six steps over the real screen, and ending marks the tour as seen', async ({ page }) => {
  await makeOverdueTask(page, 'Tour Spec Engine', 'Tour Spec Oil change')
  await page.goto('/')

  const tip = page.locator('.tour__tip')
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('1 of 6')
  await expect(tip).toContainText('Start here')
  await expect(tip).toContainText('The app follows the maintenance program of each equipment')
  // Step 1 points at the first card of Do next; Back has no place on it.
  await expectHoleOver(page, page.locator('.do-next__grid .card').first())
  await expect(page.getByRole('button', { name: 'Back' })).toHaveCount(0)

  // Step 2 points at the first card's Set aside button.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('2 of 6')
  await expect(tip).toContainText("Can't do it now?")
  await expectHoleOver(page, page.locator('.do-next__grid .card').first().getByRole('button', { name: 'Set aside' }))

  // Back returns to the first step.
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(tip).toContainText('1 of 6')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('2 of 6')

  // Step 3 points at Coming up.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('3 of 6')
  await expect(tip).toContainText('See what is coming')
  await expectHoleOver(page, page.locator('.coming-up'))

  // Step 4 points at Log work in the navigation.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('4 of 6')
  await expect(tip).toContainText('Log what you did')
  await expectHoleOver(page, page.locator('.navbar-desktop').getByRole('link', { name: 'Log work' }))

  // Step 5 points at Search.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('5 of 6')
  await expect(tip).toContainText('Find anything')
  await expectHoleOver(page, page.getByRole('searchbox', { name: 'Search' }))

  // Step 6 points at Equipment in the navigation; Done ends the tour, and
  // Skip has no place on the last step.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('6 of 6')
  await expect(tip).toContainText('All your equipment')
  await expectHoleOver(page, page.locator('.navbar-desktop').getByRole('link', { name: 'Equipment', exact: true }))
  await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(tip).toHaveCount(0)

  // Ending marked the tour as seen: a reload does not open it again.
  expect(await page.evaluate(() => localStorage.getItem('openmaintenance.tourSeen'))).toBe('1')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Do next', exact: true })).toBeVisible()
  await settled(page)
  await expect(tip).toHaveCount(0)
})

test('Skip and Escape end the tour and mark it as seen', async ({ page }) => {
  await makeOverdueTask(page, 'Tour Skip Boat', 'Tour Skip Task')
  await page.goto('/')
  const tip = page.locator('.tour__tip')
  await expect(tip).toBeVisible()

  await page.getByRole('button', { name: 'Skip' }).click()
  await expect(tip).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('openmaintenance.tourSeen'))).toBe('1')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Do next', exact: true })).toBeVisible()
  await settled(page)
  await expect(tip).toHaveCount(0)

  // A browser the tour was not seen on opens it again, and Escape skips.
  await page.evaluate(() => localStorage.removeItem('openmaintenance.tourSeen'))
  await page.reload()
  await expect(tip).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(tip).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('openmaintenance.tourSeen'))).toBe('1')
})

test('the tour takes the focus, keeps the keyboard inside it, and the page behind stays inert', async ({ page }) => {
  await makeOverdueTask(page, 'Tour Keys Car', 'Tour Keys Task')
  await page.goto('/')
  const tip = page.locator('.tour__tip')
  await expect(tip).toBeVisible()

  // The dialog takes the focus: Next first.
  await expect(page.getByRole('button', { name: 'Next' })).toBeFocused()
  // Tab stays inside the dialog: Skip, then back to Next.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Skip' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: 'Next' })).toBeFocused()
  // Enter works the focused button.
  await page.keyboard.press('Enter')
  await expect(tip).toContainText('2 of 6')

  // The page behind is inert: a click on a card hits the tour's overlay.
  const card = page.locator('.do-next__grid .card').first()
  const box = await card.boundingBox()
  expect(box).not.toBeNull()
  const hitOverlay = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y)
    return el !== null && el.closest('.tour-overlay') !== null
  }, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 })
  expect(hitOverlay).toBe(true)
})

test('Settings → Show the tour opens Home and plays the tour again', async ({ page }) => {
  await page.goto('/settings')
  // The tour was already seen on this browser: the replay plays it all the same.
  await page.evaluate(() => localStorage.setItem('openmaintenance.tourSeen', '1'))
  const link = page.getByRole('link', { name: 'Show the tour' })
  await expect(link).toHaveAttribute('href', '/s/my-space/?tour=1')
  await link.click()

  const tip = page.locator('.tour__tip')
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('1 of 6')
  await expect(tip).toContainText('Start here')
  // The address that asked for the tour is consumed, so a reload does not replay it.
  expect(page.url()).not.toContain('tour=1')
})

test('an empty space points the steps at their sections', async ({ page }) => {
  await stubLists(page)
  await page.goto('/')

  const tip = page.locator('.tour__tip')
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('1 of 6')
  await expect(tip).toContainText('Start here')
  // No card exists: the step points at the Do next section instead.
  await expectHoleOver(page, page.locator('.do-next'))

  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('2 of 6')
  await expectHoleOver(page, page.locator('.do-next'))

  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('3 of 6')
  await expectHoleOver(page, page.locator('.coming-up'))

  // The six steps still show: the navigation's parts are on the screen.
  for (let n = 4; n <= 6; n++) {
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(tip).toContainText(`${n} of 6`)
  }
})

test('a step whose part is not on the screen is left out', async ({ page }) => {
  // Review of #327: no test pinned the rule that a step none of whose parts
  // is on the screen is left out (doc/gui/dashboard.md, "Tour"). No reachable
  // Home state leaves one out — every section and bar renders one of its
  // parts — so the test hides Coming up, step 3's only part, from the start
  // of the document, before the tour resolves its steps.
  // Hidden through the style attribute, not an inline <style> element: the
  // binary's Content-Security-Policy blocks a <style> element (style-src-elem)
  // but allows style attributes (style-src-attr 'unsafe-inline'), as the
  // tour's own positioning uses. The Vite dev server sends no policy, which
  // is why an injected <style> passed in pnpm test and failed in test:prod.
  await page.addInitScript(() => {
    const hide = () => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-tour="coming-up"]')) {
        el.style.setProperty('display', 'none', 'important')
      }
    }
    // Kept connected: a re-render that replaces the section hides it again.
    new MutationObserver(hide).observe(document, { childList: true, subtree: true })
    hide()
  })
  await stubLists(page)
  await page.goto('/')

  const tip = page.locator('.tour__tip')
  await expect(tip).toBeVisible()
  // Five steps, not six: "See what is coming" has no part to point at.
  await expect(tip).toContainText('1 of 5')
  await expect(tip).toContainText('Start here')

  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('2 of 5')
  await expect(tip).toContainText("Can't do it now?")

  // The steps after the left-out one keep their order and their parts.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('3 of 5')
  await expect(tip).toContainText('Log what you did')
  await expectHoleOver(page, page.locator('.navbar-desktop').getByRole('link', { name: 'Log work' }))

  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('4 of 5')
  await expect(tip).toContainText('Find anything')

  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('5 of 5')
  await expect(tip).toContainText('All your equipment')
  await expect(tip).not.toContainText('See what is coming')
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(tip).toHaveCount(0)
})

test('in a short window the card sits beside the lit part when neither above nor below fits', async ({ page }) => {
  // Review of #327: at 740x360 the card covered the lit Set aside button.
  await page.setViewportSize({ width: 740, height: 360 })
  await makeOverdueTask(page, 'Tour Short Boat', 'Tour Short Task')
  await page.goto('/')

  const tip = page.locator('.tour__tip')
  const hole = page.locator('.tour__hole')
  await expect(tip).toBeVisible()

  /** The card's box never meets the hole's: it never covers the lit part. */
  async function expectClear(step: number) {
    await expect.poll(async () => {
      const t = await tip.boundingBox()
      const h = await hole.boundingBox()
      if (t === null || h === null) return false
      return t.x + t.width <= h.x || h.x + h.width <= t.x || t.y + t.height <= h.y || h.y + h.height <= t.y
    }, { message: `step ${step}: the card covers the lit part` }).toBe(true)
  }

  // Step 2 points at the Set aside button: in 360 px neither above nor below
  // fits, so the card sits beside the part, clear of it sideways and on the
  // screen.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(tip).toContainText('2 of 6')
  await expectClear(2)
  const t = (await tip.boundingBox())!
  const h = (await hole.boundingBox())!
  expect(t.x + t.width <= h.x || t.x >= h.x + h.width, 'the card sits beside the part, not over it').toBe(true)
  expect(t.x).toBeGreaterThanOrEqual(0)
  expect(t.x + t.width).toBeLessThanOrEqual(740)
  expect(t.y).toBeGreaterThanOrEqual(0)
  expect(t.y + t.height).toBeLessThanOrEqual(360)

  // The steps pointing at a bottom tab keep the card above it. Steps 1 and 3
  // point at parts as wide as the window (the first card, the Coming up
  // section): in a 360 px-tall window no placement clears a part that spans
  // the width and most of the height, so the card keeps its fallback there.
  for (let n = 3; n <= 6; n++) {
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(tip).toContainText(`${n} of 6`)
    if (n >= 4) await expectClear(n)
  }
})

test('the tour does not open over another dialog, the switcher\'s New space one included', async ({ page }) => {
  // Two spaces, so the switcher shows (doc/gui/navigation.md): the open
  // instance has one, so the list is stubbed.
  await page.route(/\/api\/spaces$/, route => route.request().method() === 'GET'
    ? route.fulfill({ json: [
        { slug: 'my-space', name: 'Tour Dialog Boat', drawing: 'none', role: null },
        { slug: 'other-space', name: 'Tour Dialog House', drawing: 'none', role: null },
      ] })
    : route.fallback())
  // The page's lists wait until the New space dialog is open.
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(/\/api\/spaces\/my-space\/(equipments|tasks)(\?.*)?$/, async route => {
    await gate
    return route.fallback()
  })

  await page.goto('/s/my-space/')
  // The switcher's New space dialog opens while Home is still loading.
  await page.getByRole('button', { name: 'Tour Dialog Boat' }).click()
  await page.locator('.space-switcher__menu').getByRole('button', { name: '+ New space' }).click()
  const dialog = page.getByRole('dialog', { name: 'New space' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Name')).toBeFocused()
  release()

  // Home loads: the tour must not open over the dialog nor take its focus
  // (doc/gui/dashboard.md, "Tour": it never opens over another dialog).
  await expect(page.getByRole('heading', { name: 'Do next', exact: true })).toBeVisible()
  await settled(page)
  await expect(page.locator('.tour__tip')).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Name')).toBeFocused()
})

test('a resize only re-places the tour: it neither scrolls back nor takes the focus again', async ({ page }) => {
  await makeOverdueTask(page, 'Tour Resize Boat', 'Tour Resize Task')
  await page.goto('/')

  const tip = page.locator('.tour__tip')
  await expect(tip).toBeVisible()
  await expect(tip).toContainText('1 of 6')

  // Scroll away from the part step 1 points at, and move the focus off Next.
  const scrolled = await page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight)
    return window.scrollY
  })
  expect(scrolled).toBeGreaterThan(0)
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Skip' })).toBeFocused()

  // A resize resolves the steps again (the bars swap at the width's
  // breakpoint): the hole and the card are placed again, but the page does
  // not scroll back and the focus stays where it is.
  await page.setViewportSize({ width: 1100, height: 700 })
  await settled(page)
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled)
  await expect(page.getByRole('button', { name: 'Skip' })).toBeFocused()
  await expect(tip).toContainText('1 of 6')
})
