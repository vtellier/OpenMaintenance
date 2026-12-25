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
  // The header's Add is the add control on a phone too (#322).
  const add = page.getByRole('button', { name: 'Add', exact: true })
  await expect(add).toBeVisible()
  await add.tap()

  const modal = page.getByRole('dialog', { name: 'Add equipment' })
  await expect(modal.getByRole('heading', { name: 'Add equipment' })).toBeVisible()
  const width = page.viewportSize()!.width
  await expect.poll(async () => {
    const box = await modal.boundingBox()
    return box !== null && box.x >= 0 && box.x + box.width <= width
  }, { message: 'the form lies within the screen width' }).toBe(true)

  await modal.getByPlaceholder('e.g. Main Engine').fill('Mobile Add Canoe')
  await modal.getByRole('button', { name: 'Save', exact: true }).tap()
  // Saving a new equipment opens its page (doc/gui/equipments.md, "Flow: Add
  // or edit an equipment"); the list is checked back on it.
  await page.waitForURL(/\/s\/my-space\/equipments\/\d+$/)
  await page.goto('/s/my-space/equipments')
  await expect(page.locator('.card').filter({ hasText: 'Mobile Add Canoe' })).toBeVisible()
})

test('scrolled to the end, the tab bar leaves the last card uncovered', async ({ page }) => {
  // Enough cards that the list scrolls, two per row on a phone; "Zz" sorts
  // them after the other specs' cards.
  for (let i = 1; i <= 16; i++) {
    await apiPost(page, '/spaces/my-space/equipments', { name: `Zz Mobile Scroll ${String(i).padStart(2, '0')}` })
  }
  await page.goto('/s/my-space/equipments')
  const lastCard = page.locator('.card').filter({ hasText: 'Zz Mobile Scroll 16' })
  await expect(lastCard).toBeVisible()
  const tabBar = page.locator('.navbar-mobile')
  await expect(tabBar).toBeVisible()

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(async () => {
    const cardBox = await lastCard.boundingBox()
    const tabBarBox = await tabBar.boundingBox()
    return cardBox !== null && tabBarBox !== null && cardBox.y + cardBox.height <= tabBarBox.y
  }, { message: "the last card's bottom is at or above the tab bar's top" }).toBe(true)
})

test('History shows each intervention as a row that wraps: its picture, what was done, its equipment, and its date on the right', async ({ page }) => {
  // At 360 px, the narrowest the app supports (doc/gui/design.md, "Layout").
  await page.setViewportSize({ width: 360, height: 740 })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Mobile History Winch' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Mobile History Grease', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03', location: 'Mobile History Pontoon' })

  // Scoped to its equipment: the run shares one database, and the page shows
  // the first 50 rows of the whole list, which earlier specs may have filled.
  await page.goto(`/s/my-space/history?equipment=${eq.id}`)
  const row = page.locator('.history-item').filter({ hasText: 'Mobile History Grease' })
  await expect(row).toBeVisible()
  await expect(row.locator('.history-item__title')).toHaveText('Mobile History Grease')
  await expect(row.locator('.history-item__subtitle')).toHaveText('Mobile History Winch')
  await expect(row.locator('.history-item__date')).toContainText('3 Feb')
  // The date stays on the right, on the same line as the picture: it does not
  // drop under it when the row is too narrow for its text's basis.
  const thumbBox = await row.locator('.history-item__thumb').boundingBox()
  const dateBox = await row.locator('.history-item__date').boundingBox()
  expect(thumbBox).not.toBeNull()
  expect(dateBox).not.toBeNull()
  expect(dateBox!.x).toBeGreaterThan(thumbBox!.x + thumbBox!.width)
  // A row carries no button since #324 slice 3: it opens the past-work page,
  // which holds Edit and Delete.

  // One section per year; on a phone the reading, place and who columns are hidden.
  await expect(page.getByRole('heading', { name: '2026', level: 2 })).toBeVisible()
  await expect(row.locator('.history-item__place')).toBeHidden()
})

// Review of #319: at 360 px, the equipment page's "Export", "Report" and
// "Add" ran past the page margin (doc/gui/design.md, "Layout": from 360 px
// wide, nothing scrolls sideways).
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
      page.getByRole('button', { name: 'Add', exact: true }),
    ]) {
      const box = (await control.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(margin)
      expect(box.x + box.width).toBeLessThanOrEqual(360 - margin)
    }
  })

  // Review of #327: at 360 px the white Settings gear sat on the boat
  // drawing's yellow sun — icons need 3:1 (doc/gui/design.md,
  // "Accessibility"). The drawing keeps left of the gear, as the approved
  // prototype draws it.
  test('the header drawing stays left of the Settings gear', async ({ page }) => {
    // The open instance's space cannot carry a drawing (doc/spaces.md,
    // "Drawing"), so the list is stubbed with one that does.
    await page.route(/\/api\/spaces$/, route => route.request().method() === 'GET'
      ? route.fulfill({ json: [{ slug: 'my-space', name: 'My space', drawing: 'boat', role: null }] })
      : route.fallback())
    await page.goto('/s/my-space/')

    const gear = page.locator('.home-header__gear')
    const drawing = page.locator('.home-header__drawing')
    await expect(gear).toBeVisible()
    await expect(drawing).toBeVisible()
    await expect.poll(async () => {
      const g = await gear.boundingBox()
      const d = await drawing.boundingBox()
      if (g === null || d === null) return false
      // The boxes do not meet: the drawing is left of the gear.
      return d.x + d.width <= g.x || g.x + g.width <= d.x || d.y + d.height <= g.y || g.y + g.height <= d.y
    }, { message: 'the drawing stays clear of the gear' }).toBe(true)
  })

  // Review of #322: at 360 px the group's status line squeezed the name, which
  // was cut with an ellipsis (doc/gui/design.md, "Layout": from 360 px wide,
  // nothing scrolls sideways).
  test("a group's header keeps its whole name, its status line on its own row", async ({ page }) => {
    const group = await apiPost(page, '/spaces/my-space/groups', { name: 'Narrow Phone Winches' })
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Narrow Phone Grouped Winch', group_id: group.id })
    // An overdue task (its expiry date is past) puts a status line on the header.
    await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Narrow Phone Grouped Grease', kind: 'expiry', current_expiry_date: '2020-01-01' })

    await page.goto('/s/my-space/equipments')
    const header = page.locator('.equipment-group').filter({ hasText: 'Narrow Phone Winches' }).locator('.equipment-group__toggle')
    await expect(header).toBeVisible()
    const name = header.locator('.equipment-group__name')
    const status = header.locator('.equipment-group__line')
    await expect(status).toContainText('1 overdue')
    await expect.poll(async () => {
      const nameBox = await name.boundingBox()
      const statusBox = await status.boundingBox()
      return nameBox !== null && statusBox !== null && statusBox.y >= nameBox.y + nameBox.height - 1
    }, { message: 'the status line sits on its own row under the name' }).toBe(true)
    // The name is not cut to make room for the status beside it.
    expect(await name.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  })

  // Review of #322: at 360 px the "Show out of service" checkbox squeezed the
  // page's title instead of taking its own line under it.
  test('the out-of-service checkbox takes its own line under the title', async ({ page }) => {
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Narrow Phone Old Boat' })
    // Decommission it from the edit form, as decommissioned-equipment.spec.ts does.
    await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
    await page.getByLabel('Out of service since').fill('2025-06-01')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.waitForURL(`/s/my-space/equipments/${eq.id}`)

    await page.goto('/s/my-space/equipments')
    const title = page.getByRole('heading', { name: 'Equipment', exact: true, level: 1 })
    const check = page.getByRole('checkbox', { name: /Show out of service/ })
    await expect(check).toBeVisible()
    await expect.poll(async () => {
      const titleBox = await title.boundingBox()
      const checkBox = await check.boundingBox()
      return titleBox !== null && checkBox !== null && checkBox.y >= titleBox.y + titleBox.height - 1
    }, { message: 'the checkbox sits on its own line under the title' }).toBe(true)
    // Nothing scrolls sideways (doc/gui/design.md, "Layout").
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true)
  })
})

// Issue #327, slice 3 (doc/gui/design.md, "Layout"): from 360 px wide nothing
// scrolls sideways, whatever the length of a name typed by the user.
test('a long unbroken name never makes a page scroll sideways at 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  const long = 'Supercalifragilisticexpialidocious_port_side_windlass_controller'
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: long, description: long, tracks_hours: true, hours: 10 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: long, months_interval: 1 })
  const job = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2025-01-01', comments: long, location: long, performed_by: long })

  for (const [path, ready] of [
    [`equipments/${eq.id}`, '.equipment-picture'],
    [`equipments/${eq.id}/edit`, '.topbar__back'],
    [`equipments/${eq.id}/edit/hours`, '.topbar__back'],
    [`equipments/${eq.id}/delete`, '.topbar__back'],
    [`equipments/${eq.id}/report`, '.report-controls'],
    [`tasks/${task.id}`, '.topbar__back'],
    [`history/${job.id}`, '.topbar__back'],
    ['log', '.log-work__filter'],
    [`search?q=${long.slice(0, 10)}`, '.list-row'],
    [long, '.not-found'],
  ]) {
    await page.goto(`/s/my-space/${path}`)
    await expect(page.locator(ready).first()).toBeVisible()
    await expect.poll(
      () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      { message: `${path} scrolls sideways` },
    ).toBeLessThanOrEqual(0)
  }
})

// Issue #327, slice 3 (doc/gui/design.md, "Accessibility"): the focus stays in
// sight with the keyboard, not under the bottom tabs or a sticky button.
test('the keyboard never leaves the focused field under the bars at the bottom', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Zz Mobile Focus' })
  for (let i = 1; i <= 10; i++) {
    await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `Zz Focus ${i}`, months_interval: 12 })
  }
  await page.goto(`/s/my-space/log?equipment=${eq.id}`)
  const bar = page.locator('.log-work__continue-bar')
  await expect(page.getByRole('checkbox').first()).toBeVisible()
  await page.locator('.log-work__filter').focus()
  for (let i = 1; i <= 10; i++) {
    await page.keyboard.press('Tab')
    const focused = await page.locator(':focus').boundingBox()
    const top = (await bar.boundingBox())!.y
    expect(focused!.y + focused!.height, `Tab ${i} hides the focus under the bar`).toBeLessThanOrEqual(top)
  }
})
