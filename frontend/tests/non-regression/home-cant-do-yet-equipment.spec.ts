import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: Home's Can't do yet tiles, Equipment section and empty
 * space (doc/gui/dashboard.md, "Can't do yet", "Equipment" and "Empty
 * space") — one tile per reason that has tasks, each opening the Can't do
 * yet page, the equipments in service with the worst status first then by
 * name as cards (5 on a computer, 4 on a phone) under a "See all N" link,
 * and the four sections' own lines when the space has no equipment yet or no
 * task yet. Issue: #325, slice 5.
 *
 * The run shares one database, wiped once per run, so the lists the page
 * loads are scoped to each test's own equipments. Every test deletes its
 * equipments when done: a task left behind would hold one of Do next's
 * three card slots for the files that run after this one.
 */

/** The local today plus offset days, as the app's today parameter reads it. */
function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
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

/** Answers every list the page loads with the given equipments and tasks. */
async function stubLists(page: Page, equipments: unknown[] = [], tasks: unknown[] = []) {
  await page.route(/\/api\/spaces\/[^/]+\/(equipments|tasks|interventions|groups)(\?.*)?$/, route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const path = new URL(route.request().url()).pathname
    const list = path.endsWith('/equipments') ? equipments : path.endsWith('/tasks') ? tasks : []
    return route.fulfill({ json: list })
  })
}

/** Deletes the test's equipments, tasks and interventions with them. */
async function deleteEquipments(page: Page, ids: number[]) {
  for (const id of ids) {
    const res = await page.request.delete(`${API}/equipments/${id}`)
    expect(res.ok(), `DELETE /equipments/${id}: ${await res.text()}`).toBeTruthy()
  }
}

/** An equipment with one task, done on the given date. */
async function equipmentWithTask(page: Page, name: string, taskName: string, doneDate: string | null, monthsInterval = 1) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: taskName, months_interval: monthsInterval })
  if (doneDate != null) await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: doneDate })
  return { eq, task }
}

test("Can't do yet shows one tile per reason that has tasks, each opening the Can't do yet page", async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Cdy Boat' })
  const aside = async (name: string, reason: string) => {
    const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name, months_interval: 1 })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: day(-60) })
    // The reason "other" refuses without a note saying what the task needs.
    const res = await page.request.put(`${API}/tasks/${task.id}/set-aside?today=${day(0)}`, {
      data: { reason, note: reason === 'other' ? 'a special tool' : undefined },
    })
    expect(res.ok(), await res.text()).toBeTruthy()
  }
  await aside('Cdy Rigger job', 'professional')
  await aside('Cdy Paint job', 'professional')
  await aside('Cdy Survey job', 'professional')
  await aside('Cdy Part job', 'part')
  await aside('Cdy Moment job', 'moment')
  await aside('Cdy Other job', 'other')
  // A task not set aside is in no tile.
  const fine = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'Cdy Fine task', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: fine.id, date: day(0) })
  await scopeLists(page, [boat.id])

  await page.goto('/')
  const section = page.locator('.cant-do-yet')
  await expect(section.getByRole('heading', { name: "Can't do yet" })).toBeVisible()
  await expect(section).toContainText('Set aside until you have what they need.')

  // One tile per reason that has tasks, in the reasons' order, with its count.
  const tiles = section.locator('.tile')
  await expect(tiles).toHaveCount(4)
  await expect(tiles.nth(0)).toHaveText('3 need a professional')
  await expect(tiles.nth(1)).toHaveText('1 needs a part')
  await expect(tiles.nth(2)).toHaveText('1 needs the right moment')
  await expect(tiles.nth(3)).toHaveText('1 needs something else')
  for (let index = 0; index < 4; index++) {
    await expect(tiles.nth(index)).toHaveAttribute('href', '/s/my-space/set-aside')
  }

  // A tile opens the Can't do yet page.
  await tiles.nth(1).click()
  await page.waitForURL('/s/my-space/set-aside')
  await expect(page.getByRole('heading', { name: "Can't do yet", level: 1 })).toBeVisible()
  await expect(page.locator('main')).toContainText('Cdy Part job')

  await deleteEquipments(page, [boat.id])
})

test("Can't do yet is left out when no task is set aside, and a reason with no task has no tile", async ({ page }) => {
  const { eq, task } = await equipmentWithTask(page, 'Cdy Empty Boat', 'Cdy Empty task', day(0), 12)
  await scopeLists(page, [eq.id])

  await page.goto('/')
  await expect(page.locator('.cant-do-yet')).toHaveCount(0)

  // One task set aside for one reason: one tile, and no tile for the others.
  const res = await page.request.put(`${API}/tasks/${task.id}/set-aside?today=${day(0)}`, { data: { reason: 'part' } })
  expect(res.ok(), await res.text()).toBeTruthy()
  await page.reload()
  const tiles = page.locator('.cant-do-yet .tile')
  await expect(tiles).toHaveCount(1)
  await expect(tiles.nth(0)).toHaveText('1 needs a part')

  await deleteEquipments(page, [eq.id])
})

test('Equipment cards the in-service equipments worst status first then by name, 5 on a computer under See all N', async ({ page }) => {
  const overdue = await equipmentWithTask(page, 'Eq Section Overdue', 'Eq Section Overdue task', day(-60))
  const incomplete = await equipmentWithTask(page, 'Eq Section Incomplete', 'Eq Section Incomplete task', null, 12)
  const dueSoon = await equipmentWithTask(page, 'Eq Section Due Soon', 'Eq Section Due Soon task', day(-27))
  const ok = await equipmentWithTask(page, 'Eq Section Beta', 'Eq Section Beta task', day(0), 12)
  const alpha = await apiPost(page, '/spaces/my-space/equipments', { name: 'Eq Section Alpha' })
  const gamma = await apiPost(page, '/spaces/my-space/equipments', { name: 'Eq Section Gamma' })
  // Out of service: never on Home, whatever its tasks.
  const old = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Eq Section Old', commissioned_at: '2020-01-01', decommissioned_at: '2025-01-01',
  })
  const oldTask = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: old.id, name: 'Eq Section Old task', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: oldTask.id, date: day(-60) })
  const ids = [overdue.eq.id, incomplete.eq.id, dueSoon.eq.id, ok.eq.id, alpha.id, gamma.id, old.id]
  await scopeLists(page, ids)

  await page.goto('/')
  const section = page.locator('.home-equipment')
  await expect(section.getByRole('heading', { name: 'Equipment' })).toBeVisible()
  // See all counts the equipments in service: the out-of-service one is not
  // counted, as Home's cards and the Equipments list hide it by default.
  await expect(section.getByRole('link', { name: 'See all 6' })).toHaveAttribute('href', '/s/my-space/equipments')

  // The worst status first — overdue, incomplete, due soon, OK — then the
  // equipments with no status by name; the sixth is past the five cards, and
  // the out-of-service equipment is not among them.
  const cards = section.locator('.card')
  await expect(cards).toHaveCount(5)
  await expect(cards.locator('.card__title')).toHaveText([
    'Eq Section Overdue',
    'Eq Section Incomplete',
    'Eq Section Due Soon',
    'Eq Section Beta',
    'Eq Section Alpha',
  ])
  await expect(cards.nth(0)).toContainText('1 overdue')
  await expect(cards.nth(1)).toContainText('1 may be overdue')
  await expect(cards.nth(2)).toContainText('Next on')
  await expect(cards.nth(3)).toContainText('Nothing late')
  await expect(cards.nth(4)).toContainText('No maintenance program yet')
  await expect(section).not.toContainText('Eq Section Old')
  await expect(section).not.toContainText('Eq Section Gamma')

  // A card opens the equipment page.
  await cards.nth(0).locator('.card__link').click()
  await page.waitForURL(`/s/my-space/equipments/${overdue.eq.id}`)
  await expect(page.getByRole('heading', { name: 'Eq Section Overdue', level: 1 })).toBeVisible()

  await deleteEquipments(page, ids)
})

test('on a phone Equipment shows 4 cards, and nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const ids: number[] = []
  // Each equipment has a task done today, so the space is not the empty
  // space and every card has the same OK status: the order is by name.
  for (const name of ['Eq Phone Alpha', 'Eq Phone Beta', 'Eq Phone Gamma', 'Eq Phone Delta', 'Eq Phone Epsilon', 'Eq Phone Zeta']) {
    ids.push((await equipmentWithTask(page, name, `${name} task`, day(0), 12)).eq.id)
  }
  await scopeLists(page, ids)

  await page.goto('/')
  const cards = page.locator('.home-equipment .card')
  await expect(cards).toHaveCount(4)
  await expect(cards.locator('.card__title')).toHaveText(['Eq Phone Alpha', 'Eq Phone Beta', 'Eq Phone Delta', 'Eq Phone Epsilon'])

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  await deleteEquipments(page, ids)
})

test('with no equipment the empty space keeps the four sections, each with its line', async ({ page }) => {
  await stubLists(page)

  await page.goto('/')
  const doNext = page.locator('.do-next')
  await expect(doNext.getByRole('heading', { name: 'Do next' })).toBeVisible()
  await expect(doNext).toContainText('The most urgent work of your maintenance programs will be here.')
  await expect(doNext.getByRole('link', { name: 'Add your first equipment' })).toHaveAttribute('href', '/s/my-space/equipments')
  // The button system's fully round shape, not the old square .btn (doc/gui/design.md, "Common parts").
  expect(await doNext.getByRole('link', { name: 'Add your first equipment' }).evaluate(el => getComputedStyle(el).borderRadius)).toBe('999px')

  const comingUp = page.locator('.coming-up')
  await expect(comingUp.getByRole('heading', { name: 'Coming up' })).toBeVisible()
  await expect(comingUp).toContainText('What is due in the next months will show on a timeline.')
  // Nothing to choose or show yet: no period, no timeline.
  await expect(comingUp.getByRole('button', { name: '3 months' })).toHaveCount(0)
  await expect(page.locator('.coming-up__timeline')).toHaveCount(0)

  const cantDoYet = page.locator('.cant-do-yet')
  await expect(cantDoYet.getByRole('heading', { name: "Can't do yet" })).toBeVisible()
  await expect(cantDoYet).toContainText('Work that needs a professional or a part first can wait here.')
  await expect(cantDoYet.locator('.tile')).toHaveCount(0)

  const equipment = page.locator('.home-equipment')
  await expect(equipment.getByRole('heading', { name: 'Equipment' })).toBeVisible()
  await expect(equipment).toContainText("Your boat's engine, your car, your boiler: each with its maintenance program, photos and documents.")
  await expect(equipment.locator('.card')).toHaveCount(0)

  // The old empty state is gone.
  await expect(page.getByText("You're all caught up. Nothing due right now.")).toHaveCount(0)
})

test('with an equipment but no task the empty space offers Add a task, to the equipment', async ({ page }) => {
  await stubLists(page, [{
    id: 990_001,
    name: 'Empty Space Stub Boat',
    tracks_hours: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }])

  await page.goto('/')
  const doNext = page.locator('.do-next')
  await expect(doNext).toContainText('The most urgent work of your maintenance programs will be here.')
  await expect(doNext.getByRole('link', { name: 'Add a task' })).toHaveAttribute('href', '/s/my-space/equipments/990001')
  await expect(doNext.getByRole('link', { name: 'Add your first equipment' })).toHaveCount(0)

  // The Equipment section keeps its line, not a card: the space has no task yet.
  const equipment = page.locator('.home-equipment')
  await expect(equipment).toContainText("Your boat's engine, your car, your boiler: each with its maintenance program, photos and documents.")
  await expect(equipment.locator('.card')).toHaveCount(0)
  await expect(page.locator('.coming-up')).toContainText('What is due in the next months will show on a timeline.')
  await expect(page.locator('.cant-do-yet')).toContainText('Work that needs a professional or a part first can wait here.')
})

test('with one task Home works: Do next says nothing is late, Equipment cards it, Can\'t do yet is left out', async ({ page }) => {
  const { eq } = await equipmentWithTask(page, 'One Task Boat', 'One Task Service', day(0), 12)
  await scopeLists(page, [eq.id])

  await page.goto('/')
  await expect(page.locator('.do-next')).toContainText(
    'Nothing is late: you are up to date with every maintenance program. The next work is in the timeline below.',
  )
  const section = page.locator('.home-equipment')
  await expect(section.getByRole('link', { name: 'See all 1' })).toHaveAttribute('href', '/s/my-space/equipments')
  await expect(section.locator('.card')).toHaveCount(1)
  await expect(section.locator('.card')).toContainText('One Task Boat')
  await expect(section.locator('.card')).toContainText('Nothing late')
  await expect(page.locator('.cant-do-yet')).toHaveCount(0)
  // Due in 12 months, past the 3-month period: nothing on the timeline.
  await expect(page.locator('.coming-up')).toContainText('Nothing in this period.')

  await deleteEquipments(page, [eq.id])
})

test('on a computer the content column aligns with the header and the top bar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await stubLists(page)

  await page.goto('/')
  await expect(page.locator('.do-next__header h2')).toBeVisible()

  // One column for the whole screen (the approved prototype's .wrap): the
  // content starts where Home's header and the top bar start, at 72 px on a
  // 1280 px viewport — not 32 px left of them.
  const lefts = await page.evaluate(() => {
    const left = (selector: string) => Math.round(document.querySelector(selector)!.getBoundingClientRect().left)
    return {
      content: left('.do-next__header h2'),
      header: left('.home-header__name'),
      topBar: left('.navbar-desktop .navbar__link'),
    }
  })
  expect(lefts.content).toBe(72)
  expect(lefts.content).toBe(lefts.header)
  expect(lefts.content).toBe(lefts.topBar)
})
