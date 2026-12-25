import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: Home's Coming up timeline (doc/gui/dashboard.md, "Coming
 * up") — the lines by date with their dots, the late tasks with their bars
 * when shown, a set-aside task by its return date, the hour-meter lines under
 * the timeline, the period and late choices remembered per browser, the list
 * of the same lines for screen readers, and the phone's own defaults.
 * Issue: #325, slice 4.
 *
 * The run shares one database, wiped once per run, so the lists the page loads
 * are scoped to each test's own equipments. Every test deletes its equipments
 * when done: an overdue task left behind would hold one of Do next's three
 * card slots for the files that run after this one.
 */

/** The local today plus offset days, as the app's today parameter reads it. */
function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

/** A date plus calendar months, on the same day or the target month's last day: the backend's addMonths. */
function addMonths(date: Date, months: number): Date {
  const first = new Date(date.getFullYear(), date.getMonth() + months, 1)
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return new Date(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), lastDay))
}

/** A done date and a months interval whose next due date is today, found by the backend's addMonths round trip. */
function dueToday(): { doneDate: string; monthsInterval: number } {
  const today = new Date()
  for (let k = 1; k <= 12; k++) {
    const baseline = addMonths(today, -k)
    if (addMonths(baseline, k).toDateString() !== today.toDateString()) continue
    const month = String(baseline.getMonth() + 1).padStart(2, '0')
    const date = String(baseline.getDate()).padStart(2, '0')
    return { doneDate: `${baseline.getFullYear()}-${month}-${date}`, monthsInterval: k }
  }
  throw new Error('no done date due today found')
}

/**
 * Answers the equipment and task lists with only the given equipments' own
 * data, read through to the real API: the page shows this test's tasks alone.
 */
async function scopeLists(page: Page, equipmentIds: number[]) {
  await page.route(/\/api\/spaces\/[^/]+\/(equipments|tasks)(\?.*)?$/, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const list = await response.json()
    const path = new URL(route.request().url()).pathname
    const scoped = path.endsWith('/equipments')
      ? list.filter((e: { id: number }) => equipmentIds.includes(e.id))
      : list.filter((t: { equipment_id: number }) => equipmentIds.includes(t.equipment_id))
    return route.fulfill({ response, json: scoped })
  })
}

/** Deletes the test's equipments, tasks and interventions with them. */
async function deleteEquipments(page: Page, ids: number[]) {
  for (const id of ids) {
    const res = await page.request.delete(`${API}/equipments/${id}`)
    expect(res.ok(), `DELETE /equipments/${id}: ${await res.text()}`).toBeTruthy()
  }
}

/** The links of the list screen readers get, in their order. */
function srLinks(page: Page) {
  return page.locator('.coming-up__sr').getByRole('link')
}

test('the timeline lists the coming tasks by date, a set-aside task by its return date, and a line opens the task page', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Coming Up Boat' })
  const fuel = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Coming Up Fuel filter', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: fuel.id, date: day(-20) })
  const anode = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Coming Up Anode', months_interval: 2 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: anode.id, date: day(0) })
  const raft = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Coming Up Raft service', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: raft.id, date: day(-10) })
  const aside = await page.request.put(`${API}/tasks/${raft.id}/set-aside?today=${day(0)}`, { data: { reason: 'part', until: day(40) } })
  expect(aside.ok(), await aside.text()).toBeTruthy()
  await scopeLists(page, [boat.id])

  await page.goto('/')
  const section = page.locator('.coming-up')
  await expect(section.getByRole('heading', { name: 'Coming up' })).toBeVisible()

  // One line per task, by date: the fuel filter in about 10 days, the raft's
  // return in 40, the anode in about 2 months. The raft has no line at its
  // due date: it is set aside until its return.
  const links = srLinks(page)
  await expect(links).toHaveCount(3)
  await expect(links.nth(0)).toContainText('Coming Up Fuel filter')
  await expect(links.nth(1)).toContainText('Coming Up Raft service')
  await expect(links.nth(1)).toContainText('back on your list')
  await expect(links.nth(2)).toContainText('Coming Up Anode')
  await expect(links.nth(0)).toContainText('(Coming Up Boat)')
  await expect(links.nth(0)).toHaveAttribute('href', `/s/my-space/tasks/${fuel.id}`)
  await expect(links.nth(1)).toHaveAttribute('href', `/s/my-space/tasks/${raft.id}`)

  // The visual timeline carries the same three lines, the return dot hollow.
  await expect(section.locator('.coming-up__row')).toHaveCount(3)
  const raftRow = section.locator('.coming-up__row').filter({ hasText: 'Coming Up Raft service' })
  await expect(raftRow.locator('.coming-up__dot--hollow')).toHaveCount(1)
  const fuelRow = section.locator('.coming-up__row').filter({ hasText: 'Coming Up Fuel filter' })
  await expect(fuelRow.locator('.coming-up__dot')).toHaveCount(1)
  await expect(fuelRow.locator('.coming-up__dot--hollow')).toHaveCount(0)

  // A line opens the task page. Back follows the page the user came from
  // (doc/gui/navigation.md, "Pages below a section"): opened from Home, it
  // leads back to Home. Wait for the page to finish loading before the
  // cleanup below deletes the equipment, or its by-id reads 404 after the
  // delete and the run fails on the console error.
  await fuelRow.click()
  await page.waitForURL(`/s/my-space/tasks/${fuel.id}`)
  await expect(page.getByRole('heading', { name: 'Coming Up Fuel filter', level: 1 })).toBeVisible()
  const back = page.locator('.topbar__back')
  await expect(back).toHaveAttribute('href', '/s/my-space/')
  await expect(back).toContainText('Home')

  // Opened from outside the app, Back leads to the task's equipment
  // (doc/gui/tasks.md, "Task page").
  await page.goto('about:blank')
  await page.goto(`/s/my-space/tasks/${fuel.id}`)
  await expect(page.getByRole('heading', { name: 'Coming Up Fuel filter', level: 1 })).toBeVisible()
  await expect(page.locator('.topbar__back')).toHaveAttribute('href', `/s/my-space/equipments/${boat.id}`)
  await expect(page.locator('.topbar__back')).toContainText('Coming Up Boat')

  await deleteEquipments(page, [boat.id])
})

test('on a computer the late tasks show checked by default, each with its bar, and unchecking hides them', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Coming Up Late Boat' })
  const late = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Coming Up Late Task', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: late.id, date: day(-45) })
  const filter = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Coming Up Late Filter', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: filter.id, date: day(-10) })
  await scopeLists(page, [boat.id])

  await page.goto('/')
  const section = page.locator('.coming-up')
  const checkbox = page.getByRole('checkbox', { name: 'Show late tasks', exact: true })
  await expect(checkbox).toBeChecked()

  // The late task comes first, with how late it is, and a bar on its row.
  const links = srLinks(page)
  await expect(links.nth(0)).toContainText('Coming Up Late Task')
  await expect(links.nth(0)).toContainText(/days late/)
  await expect(links.nth(0)).toHaveAttribute('href', `/s/my-space/tasks/${late.id}`)
  await expect(links.nth(1)).toContainText('Coming Up Late Filter')
  const lateRow = section.locator('.coming-up__row').filter({ hasText: 'Coming Up Late Task' })
  await expect(lateRow.locator('.coming-up__bar')).toHaveCount(1)

  // Unchecking takes the late tasks off the timeline; the dated lines stay.
  await checkbox.uncheck()
  await expect(srLinks(page)).toHaveCount(1)
  await expect(srLinks(page).nth(0)).toContainText('Coming Up Late Filter')
  await expect(section.locator('.coming-up__bar')).toHaveCount(0)

  await checkbox.check()
  await expect(srLinks(page)).toHaveCount(2)

  await deleteEquipments(page, [boat.id])
})

test('a late task due today gets a dot on today, not a zero-width bar', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Coming Up Today Boat' })
  const { doneDate, monthsInterval } = dueToday()
  const task = await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: boat.id, name: 'Coming Up Due today', months_interval: monthsInterval,
  })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: doneDate })
  await scopeLists(page, [boat.id])

  await page.goto('/')
  const section = page.locator('.coming-up')
  // Due today is overdue: it leads the timeline when the late tasks show.
  await expect(page.getByRole('checkbox', { name: 'Show late tasks', exact: true })).toBeChecked()
  const links = srLinks(page)
  await expect(links).toHaveCount(1)
  await expect(links.nth(0)).toContainText('Coming Up Due today')
  await expect(links.nth(0)).toContainText('Due today')
  const row = section.locator('.coming-up__row').filter({ hasText: 'Coming Up Due today' })
  await expect(row.locator('.coming-up__dot--late')).toHaveCount(1)
  await expect(row.locator('.coming-up__bar')).toHaveCount(0)

  await deleteEquipments(page, [boat.id])
})

test('the late lines are the tasks Do next shows: its three cards, or all once unfolded', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Coming Up Fold Boat' })
  // Five overdue tasks, all done over a month ago on a monthly interval.
  const doneDates = [day(-100), day(-90), day(-80), day(-70), day(-60)]
  for (let index = 0; index < doneDates.length; index++) {
    const task = await apiPost(page, '/spaces/my-space/tasks', {
      equipment_id: boat.id, name: `Coming Up Fold ${index + 1}`, months_interval: 1,
    })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: doneDates[index] })
  }
  await scopeLists(page, [boat.id])

  await page.goto('/')
  const section = page.locator('.coming-up')
  await expect(page.getByRole('checkbox', { name: 'Show late tasks', exact: true })).toBeChecked()

  // Folded, Do next shows three cards: the timeline bars the same three.
  await expect(page.locator('.do-next__grid .card')).toHaveCount(3)
  await expect(section.locator('.coming-up__bar')).toHaveCount(3)
  await expect(srLinks(page)).toHaveCount(3)

  // Unfolded, Do next shows all five: the timeline bars all five.
  await page.getByRole('button', { name: 'See 2 more overdue' }).click()
  await expect(page.locator('.do-next__rows .list-row')).toHaveCount(2)
  await expect(section.locator('.coming-up__bar')).toHaveCount(5)
  await expect(srLinks(page)).toHaveCount(5)

  // Folding back returns to the three cards' bars.
  await page.getByRole('button', { name: 'Show fewer' }).click()
  await expect(section.locator('.coming-up__bar')).toHaveCount(3)
  await expect(srLinks(page)).toHaveCount(3)

  await deleteEquipments(page, [boat.id])
})

test('the period and late choices switch the timeline and are remembered per browser', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Coming Up Period Boat' })
  // Due in about 4 months: beyond the 3 months it starts on, within 6.
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Coming Up Period Task', months_interval: 6 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: day(-60) })
  await scopeLists(page, [boat.id])

  await page.goto('/')
  const section = page.locator('.coming-up')
  // Nothing in the 3 months it starts on.
  await expect(section).toContainText('Nothing in this period.')
  await expect(srLinks(page)).toHaveCount(0)
  const three = page.getByRole('button', { name: '3 months', exact: true })
  const six = page.getByRole('button', { name: '6 months', exact: true })
  const year = page.getByRole('button', { name: '1 year', exact: true })
  await expect(page.getByRole('group', { name: 'How far ahead' })).toBeVisible()
  await expect(three).toHaveAttribute('aria-pressed', 'true')
  await expect(six).toHaveAttribute('aria-pressed', 'false')

  // 6 months brings the task onto the timeline.
  await six.click()
  await expect(six).toHaveAttribute('aria-pressed', 'true')
  await expect(three).toHaveAttribute('aria-pressed', 'false')
  await expect(section).not.toContainText('Nothing in this period.')
  await expect(srLinks(page)).toHaveCount(1)
  await expect(srLinks(page).nth(0)).toContainText('Coming Up Period Task')

  // Both choices are remembered per browser: they survive a reload.
  await page.getByRole('checkbox', { name: 'Show late tasks', exact: true }).uncheck()
  await year.click()
  await page.reload()
  await expect(year).toHaveAttribute('aria-pressed', 'true')
  await expect(six).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('checkbox', { name: 'Show late tasks', exact: true })).not.toBeChecked()
  await expect(srLinks(page)).toHaveCount(1)

  await deleteEquipments(page, [boat.id])
})

test('tasks counted in hours are lines under the timeline, and a task counted in both keeps its dot and its hours', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Coming Up Engine', tracks_hours: true, hours: 50, commissioned_at: day(-10),
  })
  const impeller = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'Coming Up Impeller', hours_interval: 100 })
  const belt = await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: engine.id, name: 'Coming Up Belt', hours_interval: 100, months_interval: 1,
  })
  // Counted in both, but its date is past the 3 months the timeline starts on.
  const farBelt = await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: engine.id, name: 'Coming Up Far belt', hours_interval: 100, months_interval: 6,
  })
  await scopeLists(page, [engine.id])

  await page.goto('/')
  const section = page.locator('.coming-up')

  // Counted in hours only: nobody knows when the hours will be reached, so
  // the line sits under the timeline, not on it.
  const hoursLine = section.getByRole('link', { name: 'By hour meter: Coming Up Impeller (Coming Up Engine), 50 h left' })
  await expect(hoursLine).toBeVisible()
  await expect(hoursLine).toHaveAttribute('href', `/s/my-space/tasks/${impeller.id}`)
  await expect(srLinks(page)).toHaveCount(1)

  // Counted in both: its dot on the timeline, and its hours on the same line.
  await expect(srLinks(page).nth(0)).toContainText('Coming Up Belt')
  await expect(srLinks(page).nth(0)).toContainText(' or 50 h')
  await expect(srLinks(page).nth(0)).toHaveAttribute('href', `/s/my-space/tasks/${belt.id}`)

  // Counted in both with its date past the period: no dot in the period, but
  // its hours still show, as a line under the timeline.
  const farHoursLine = section.getByRole('link', { name: 'By hour meter: Coming Up Far belt (Coming Up Engine), 50 h left' })
  await expect(farHoursLine).toBeVisible()
  await expect(farHoursLine).toHaveAttribute('href', `/s/my-space/tasks/${farBelt.id}`)
  await expect(srLinks(page)).toHaveCount(1)

  await deleteEquipments(page, [engine.id])
})

test('on a phone the late tasks start hidden under a "Late tasks" label, and nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Coming Up Phone Boat' })
  const late = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Coming Up Phone Late', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: late.id, date: day(-40) })
  const filter = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Coming Up Phone Filter', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: filter.id, date: day(-10) })
  await scopeLists(page, [boat.id])

  await page.goto('/')
  const section = page.locator('.coming-up')
  const checkbox = page.getByRole('checkbox', { name: 'Late tasks', exact: true })
  await expect(checkbox).not.toBeChecked()
  await expect(srLinks(page)).toHaveCount(1)
  await expect(srLinks(page).nth(0)).toContainText('Coming Up Phone Filter')

  // Checking it shows the late task, with its bar.
  await checkbox.check()
  await expect(srLinks(page)).toHaveCount(2)
  await expect(srLinks(page).nth(0)).toContainText('Coming Up Phone Late')
  await expect(srLinks(page).nth(0)).toContainText(/days late/)
  await expect(section.locator('.coming-up__bar')).toHaveCount(1)

  // Nothing scrolls sideways at 360 px.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  // The named months never overlap on the axis, even near a month end.
  const boxes = await section
    .locator('.coming-up__month')
    .evaluateAll(spans =>
      spans
        .map(s => s.getBoundingClientRect())
        .map(r => ({ left: r.left, right: r.right }))
        .sort((a, b) => a.left - b.left),
    )
  for (let index = 1; index < boxes.length; index++) {
    expect(boxes[index].left >= boxes[index - 1].right, `month labels ${index - 1} and ${index} overlap`).toBe(true)
  }

  await deleteEquipments(page, [boat.id])
})

test('below the one 1024 px breakpoint Home takes the phone side, at 1000 px too', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Coming Up Mid Boat' })
  const late = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Coming Up Mid Late', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: late.id, date: day(-40) })
  const filter = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Coming Up Mid Filter', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: filter.id, date: day(-10) })
  await scopeLists(page, [boat.id])

  await page.goto('/')
  // One breakpoint for the layout, 1024 px (doc/gui/design.md, "Layout"): at
  // 1000 px the late tasks start hidden under the phone's label, and the
  // rows keep the phone's stacked layout, not the computer's name column.
  const checkbox = page.getByRole('checkbox', { name: 'Late tasks', exact: true })
  await expect(checkbox).not.toBeChecked()
  const row = page.locator('.coming-up__row').first()
  await expect(row).toBeVisible()
  expect(await row.evaluate(el => getComputedStyle(el).display)).toBe('block')

  await deleteEquipments(page, [boat.id])
})

test('the timeline holds more than fifty tasks', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Coming Up Many Boat' })
  // 55 tasks done today on a monthly interval: all due in about a month.
  for (let index = 0; index < 55; index++) {
    const name = `Coming Up Many Task ${String(index).padStart(2, '0')}`
    const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name, months_interval: 1 })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: day(0) })
  }
  await scopeLists(page, [boat.id])

  await page.goto('/')
  const section = page.locator('.coming-up')
  await expect(section.getByRole('heading', { name: 'Coming up' })).toBeVisible()
  await expect(srLinks(page)).toHaveCount(55)
  await expect(section.locator('.coming-up__row')).toHaveCount(55)
  // The first and the last, in date order then name order.
  await expect(srLinks(page).nth(0)).toContainText('Coming Up Many Task 00')
  await expect(srLinks(page).nth(54)).toContainText('Coming Up Many Task 54')

  await deleteEquipments(page, [boat.id])
})
