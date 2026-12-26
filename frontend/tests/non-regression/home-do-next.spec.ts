import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'
import { day } from '../home-helpers'

/**
 * Flow, not a bug: Home's header drawing and Do next (doc/gui/dashboard.md,
 * "Header" and "Do next"; doc/spaces.md, "Drawing") — the space's drawing on
 * the deep background, the overdue tasks not set aside as cards in urgency
 * order, the rest unfolded as rows, Log work and Set aside on a card, and
 * the texts when no task is late.
 * Issue: #325, slice 1.
 *
 * The run shares one database, wiped once per run, and files run
 * alphabetically with one worker. Only the first three overdue tasks are
 * cards, and only a card carries the buttons, so a test that clicks a
 * card's button gives its task an urgency above every clicking test before
 * it, to hold one of the three card slots when it runs. Urgency is the
 * fraction of the interval elapsed (doc/data-model.md), so a done date in a
 * 30-day month can outrank an older one in a 31-day month: the dates below
 * keep wide margins. The count is read back from the API.
 */

/** An equipment with one overdue task; `doneDate` old enough to hold a card slot. */
async function makeOverdueTask(page: Page, equipmentName: string, taskName: string, doneDate: string) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: equipmentName })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: taskName, months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: doneDate })
  return { eq, task }
}

/** Unfolds the overdue tasks past the three cards, when there are any. */
async function unfoldDoNext(page: Page) {
  await expect(page.getByRole('heading', { name: 'Do next', exact: true })).toBeVisible()
  const more = page.getByRole('button', { name: /See \d+ more overdue/ })
  if (await more.count() > 0) await more.click()
}

/** The titles Do next shows, the cards then the unfolded rows, in their order. */
async function doNextTitles(page: Page): Promise<string[]> {
  const cards = await page.locator('.do-next__grid .card__title').allTextContents()
  const rows = await page.locator('.do-next__rows .list-row__title').allTextContents()
  return [...cards, ...rows]
}

/** The overdue tasks not set aside, as the API answers them for the device's today. */
async function overdueTasks(page: Page): Promise<{ id: number; name: string }[]> {
  const list = await (await page.request.get(`${API}/spaces/my-space/tasks?today=${day(0)}`)).json()
  return list.filter((t: { due_status?: string; set_aside?: unknown }) => t.due_status === 'overdue' && t.set_aside == null)
}

test("Home's header shows the space's drawing, and none gives a plain header", async ({ page }) => {
  // The open instance's own space is always none, so the list is stubbed.
  let drawing: string | undefined = 'boat'
  await page.route(/\/api\/spaces(\?.*)?$/, route => {
    if (route.request().method() !== 'GET') return route.fallback()
    return route.fulfill({
      json: [{ slug: 'my-space', name: 'My space', role: null, ...(drawing === undefined ? {} : { drawing }) }],
    })
  })

  await page.goto('/s/my-space/')
  const header = page.locator('.home-header')
  const drawingSvg = header.locator('.home-header__drawing')
  await expect(drawingSvg).toBeVisible()
  await expect(drawingSvg).toHaveAttribute('aria-hidden', 'true')
  // The name and the date stay, next to the drawing.
  await expect(header).toContainText('My space')
  await expect(header).toContainText(/\d{1,2} [A-Z][a-z]+/)

  drawing = 'car'
  await page.reload()
  await expect(drawingSvg).toBeVisible()

  drawing = 'house'
  await page.reload()
  await expect(drawingSvg).toBeVisible()

  drawing = 'none'
  await page.reload()
  await expect(drawingSvg).toHaveCount(0)

  drawing = undefined
  await page.reload()
  await expect(drawingSvg).toHaveCount(0)
})

test('Do next cards the overdue tasks in urgency order, and unfolds the rest as rows', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Do Next Boat' })
  const task = async (name: string, doneDate: string) => {
    const t = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name, months_interval: 1 })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: t.id, date: doneDate })
    return t
  }
  // Created in an order unrelated to their urgency. Alpha and Beta hold the
  // first two card slots: the clicking tests before this file (dashboard-*,
  // done-opens-full-form-prefilled) log their tasks done or clean them up,
  // so nothing foreign outranks them. Beta's done date sits a year after
  // Alpha's: urgency is the fraction of the interval elapsed, and a 30-day
  // month would otherwise let a newer done date outrank an older one.
  await task('Do Next Gamma', '2020-01-01')
  const alpha = await task('Do Next Alpha', '2013-01-01')
  await task('Do Next Delta', '2023-01-01')
  await task('Do Next Beta', '2014-06-01')
  await task('Do Next Epsilon', '2025-06-01')
  // A set-aside task leaves Do next.
  const parked = await task('Do Next Parked', '2010-06-01')
  const aside = await page.request.put(`${API}/tasks/${parked.id}/set-aside?today=${day(0)}`, { data: { reason: 'part' } })
  expect(aside.ok(), await aside.text()).toBeTruthy()
  // A task overdue by its hours reads in hours, not in days.
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'Do Next Engine', tracks_hours: true, hours: 10000 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'Do Next Impeller', hours_interval: 100 })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Do next', exact: true })).toBeVisible()
  await expect(page.getByText('To stay on your maintenance programs')).toBeVisible()

  // The count on the right is the overdue tasks not set aside, as the API answers them.
  const overdue = await overdueTasks(page)
  await expect(page.locator('.do-next__count')).toHaveText(`${overdue.length} overdue`)

  // The first three are cards, the most urgent first; the rest unfold as rows.
  const more = page.getByRole('button', { name: `See ${overdue.length - 3} more overdue` })
  await expect(more).toBeVisible()
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  // Issue #357, slice 3: "See N more overdue" is full width, as in the
  // approved prototype.
  const moreBox = await more.boundingBox()
  const sectionBox = await page.locator('.do-next').boundingBox()
  expect(moreBox!.width).toBeGreaterThan(sectionBox!.width - 2)
  await unfoldDoNext(page)
  const mine = (await doNextTitles(page)).filter(n => n.startsWith('Do Next '))
  expect(mine).toEqual([
    'Do Next Alpha',
    'Do Next Beta',
    'Do Next Impeller',
    'Do Next Gamma',
    'Do Next Delta',
    'Do Next Epsilon',
  ])
  expect(mine).not.toContain('Do Next Parked')

  // A card shows the equipment's name and how late the task is, and opens the task page.
  const first = page.locator('.do-next__grid .card').filter({ hasText: 'Do Next Alpha' })
  await expect(first).toContainText('Do Next Boat')
  await expect(first).toContainText(/days late/)
  await expect(first.locator('.card__link')).toHaveAttribute('href', `/s/my-space/tasks/${alpha.id}`)
  const hoursCard = page.locator('.do-next__grid .card').filter({ hasText: 'Do Next Impeller' })
  await expect(hoursCard).toContainText('Do Next Engine')
  await expect(hoursCard).toContainText(/h over/)

  // One coral button at most: the first card's Log work is the main one.
  await expect(first.getByRole('link', { name: 'Log work' })).toHaveClass(/button--main/)
  const second = page.locator('.do-next__grid .card').filter({ hasText: 'Do Next Beta' })
  await expect(second.getByRole('link', { name: 'Log work' })).toHaveClass(/button--secondary/)

  // Issue #357, slice 3: Log work takes the free width beside Set aside, as
  // in the approved prototype.
  const logBox = await first.getByRole('link', { name: 'Log work' }).boundingBox()
  const asideBox = await first.getByRole('button', { name: 'Set aside' }).boundingBox()
  const actionsBox = await first.locator('.card__actions').boundingBox()
  expect(logBox!.width).toBeGreaterThan(asideBox!.width)
  expect(logBox!.width).toBeGreaterThan((actionsBox!.width - 28) / 2)

  // Folding back hides the rows again.
  const fewer = page.getByRole('button', { name: 'Show fewer' })
  await expect(fewer).toHaveAttribute('aria-expanded', 'true')
  await fewer.click()
  await expect(page.locator('.do-next__rows')).toHaveCount(0)
  await expect(page.getByRole('button', { name: `See ${overdue.length - 3} more overdue` })).toBeVisible()
})

test('a card opens the task page, and its Log work opens the Log work screen with the task ticked', async ({ page }) => {
  // Older than the cards this file's first test left, to hold a card slot.
  const { task } = await makeOverdueTask(page, 'Do Next Way Boat', 'Do Next Way Task', '2014-03-01')

  await page.goto('/')
  const card = page.locator('.do-next__grid .card').filter({ hasText: 'Do Next Way Task' })
  await expect(card).toBeVisible()
  await card.locator('.card__link').click()
  await page.waitForURL(`/s/my-space/tasks/${task.id}`)

  await page.goto('/')
  await card.getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?task=${task.id}`)
  // Step 2 opens with this task as the only job.
  await expect(page.locator('.log-work__job').filter({ hasText: 'Do Next Way Task' })).toBeVisible()
  await expect(page.locator('.log-work__job')).toHaveCount(1)
})

test('Set aside on a card takes the task out of Do next, and Undo puts it back', async ({ page }) => {
  const { task } = await makeOverdueTask(page, 'Do Next Aside Boat', 'Do Next Aside Task', '2014-01-01')

  await page.goto('/')
  const card = page.locator('.do-next__grid .card').filter({ hasText: 'Do Next Aside Task' })
  await expect(card).toBeVisible()
  await card.getByRole('button', { name: 'Set aside' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Set aside' })).toBeVisible()
  await expect(dialog).toContainText('Do Next Aside Task leaves “Do next” and moves to “Can\'t do yet”.')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)

  // The task leaves Do next, and the message says what happened, with Undo.
  const section = page.locator('.do-next')
  await expect(section).not.toContainText('Do Next Aside Task')
  const message = page.locator('.message')
  await expect(message).toContainText('Set aside.')
  await message.getByRole('button', { name: 'Undo' }).click()
  await expect(section).toContainText('Do Next Aside Task')

  // The task is really back, not only drawn: the API answers it overdue again.
  const back = await (await page.request.get(`${API}/tasks/${task.id}?today=${day(0)}`)).json()
  expect(back.set_aside ?? null).toBeNull()
})

test('Do next congratulates when nothing is late, and promises nothing when a task may be overdue', async ({ page }) => {
  // The run shares one database, so the lists are stubbed.
  const equipment = {
    id: 990_001,
    name: 'Do Next Stub Boat',
    tracks_hours: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  // One OK task to start: since #325 slice 5 a space with no task yet is the
  // empty space, whose Do next line is another text.
  let stubTasks: unknown[] = [{
    id: 990_003,
    equipment_id: 990_001,
    name: 'Do Next Stub OK Task',
    due_status: 'ok',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }]
  await page.route(/\/api\/spaces\/[^/]+\/(equipments|tasks|interventions|groups)(\?.*)?$/, route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const path = new URL(route.request().url()).pathname
    const list = path.endsWith('/equipments') ? [equipment] : path.endsWith('/tasks') ? stubTasks : []
    return route.fulfill({ json: list })
  })

  await page.goto('/')
  const section = page.locator('.do-next')
  await expect(section).toContainText('Well done!')
  await expect(section).toContainText('Nothing is late: you are up to date with every maintenance program.')

  // A task that may be overdue: the app cannot promise more than that none is known to be late.
  stubTasks = [{
    id: 990_002,
    equipment_id: 990_001,
    name: 'Do Next Stub Task',
    kind: 'expiry',
    due_status: 'incomplete',
    missing: ['expiry_date'],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }]
  await page.reload()
  await expect(section).toContainText('No task is known to be late.')
  await expect(section).not.toContainText('Nothing is late')
})

test('Do next congratulates with a green tick and counts the tasks set aside, with a link to them', async ({ page }) => {
  // The run shares one database, so the lists are stubbed.
  const equipment = {
    id: 990_011,
    name: 'Do Next Messages Stub Boat',
    tracks_hours: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  const aside = { reason: 'part', since: '2026-01-01' }
  const task = (id: number, name: string, dueStatus: string, setAside?: unknown) => ({
    id,
    equipment_id: 990_011,
    name,
    due_status: dueStatus,
    ...(setAside === undefined ? {} : { set_aside: setAside }),
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  })
  // One OK task to start: since #325 slice 5 a space with no task yet is the
  // empty space, whose Do next line is another text.
  let stubTasks: unknown[] = [task(990_011, 'Do Next Messages OK', 'ok')]
  await page.route(/\/api\/spaces\/[^/]+\/(equipments|tasks|interventions|groups)(\?.*)?$/, route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const path = new URL(route.request().url()).pathname
    const list = path.endsWith('/equipments') ? [equipment] : path.endsWith('/tasks') ? stubTasks : []
    return route.fulfill({ json: list })
  })

  await page.goto('/')
  const section = page.locator('.do-next')
  const done = section.locator('.do-next__done')
  const info = section.locator('.do-next__aside')

  // Nothing late and nothing set aside: the green message, with its tick, and no info.
  await expect(done).toContainText('Well done!')
  await expect(done).toContainText('Nothing is late: you are up to date with every maintenance program.')
  await expect(done.locator('.do-next__done-icon')).toBeVisible()
  await expect(info).toHaveCount(0)

  // A late task set aside: still congratulated, and the info counts it, with its link.
  stubTasks = [task(990_011, 'Do Next Messages OK', 'ok'), task(990_012, 'Do Next Messages Late', 'overdue', aside)]
  await page.reload()
  await expect(done).toContainText('Every late task you can do now is done.')
  await expect(info).toContainText('1 late task is set aside until you have what it needs.')
  await expect(info.locator('.do-next__aside-icon')).toBeVisible()
  await expect(info.getByRole('link', { name: 'See it' })).toHaveAttribute('href', '/s/my-space/set-aside')

  // None of the set-aside tasks is late: the info counts them without "late".
  stubTasks = [
    task(990_011, 'Do Next Messages OK', 'ok'),
    task(990_012, 'Do Next Messages Aside OK', 'ok', aside),
    task(990_013, 'Do Next Messages Aside Soon', 'due_soon', aside),
  ]
  await page.reload()
  await expect(done).toContainText('Nothing is late: you are up to date with every maintenance program.')
  await expect(info).toContainText('2 tasks are set aside until you have what they need.')
  await expect(info.getByRole('link', { name: 'See them' })).toHaveAttribute('href', '/s/my-space/set-aside')

  // Some late, some not: the info counts the late ones among them.
  stubTasks = [
    task(990_011, 'Do Next Messages OK', 'ok'),
    task(990_012, 'Do Next Messages Aside OK', 'ok', aside),
    task(990_013, 'Do Next Messages Aside Late', 'overdue', aside),
  ]
  await page.reload()
  await expect(info).toContainText('2 tasks are set aside until you have what they need, 1 of them late.')

  // A task that may be overdue: no congratulations and no tick, and the info stays.
  stubTasks = [
    task(990_011, 'Do Next Messages OK', 'ok'),
    task(990_012, 'Do Next Messages Aside Late', 'overdue', aside),
    { ...task(990_014, 'Do Next Messages Incomplete', 'incomplete'), kind: 'expiry', missing: ['expiry_date'] },
  ]
  await page.reload()
  await expect(section).toContainText('No other task is known to be late.')
  await expect(done).toHaveCount(0)
  await expect(info).toContainText('1 late task is set aside until you have what it needs.')

  // With a card in Do next the info message goes away: the Can't do yet section is enough.
  stubTasks = [
    task(990_011, 'Do Next Messages OK', 'ok'),
    task(990_012, 'Do Next Messages Aside Late', 'overdue', aside),
    task(990_015, 'Do Next Messages Overdue', 'overdue'),
  ]
  await page.reload()
  await expect(section.locator('.do-next__grid .card')).toHaveCount(1)
  await expect(info).toHaveCount(0)
})

test('on a phone, only the first card carries the buttons, and it is the largest', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Do Next Phone Boat' })
  // The two highest urgencies of the run so far: the first and second cards.
  // Beta's done date sits months after Alpha's, clear of the month-length
  // normalization (a 30-day interval can outrank an older 31-day one).
  for (const [name, doneDate] of [['Do Next Phone Alpha', '2012-01-01'], ['Do Next Phone Beta', '2012-08-01']] as const) {
    const t = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name, months_interval: 1 })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: t.id, date: doneDate })
  }

  await page.goto('/')
  const first = page.locator('.do-next__grid .card').filter({ hasText: 'Do Next Phone Alpha' })
  const second = page.locator('.do-next__grid .card').filter({ hasText: 'Do Next Phone Beta' })
  await expect(first).toBeVisible()
  await expect(second).toBeVisible()

  // Only the first card carries the buttons on a phone.
  await expect(first.getByRole('link', { name: 'Log work' })).toBeVisible()
  await expect(first.getByRole('button', { name: 'Set aside' })).toBeVisible()
  await expect(second.getByRole('link', { name: 'Log work' })).toBeHidden()
  await expect(second.getByRole('button', { name: 'Set aside' })).toBeHidden()

  // The first card is the largest: it spans the grid's columns.
  const firstBox = await first.boundingBox()
  const secondBox = await second.boundingBox()
  expect(firstBox !== null && secondBox !== null && firstBox.width > secondBox.width * 1.5).toBe(true)

  // Nothing scrolls sideways at 360 px.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})
