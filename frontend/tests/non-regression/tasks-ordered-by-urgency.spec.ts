import { API, expect, test, type Page } from '../fixtures'

/**
 * Bug: Dashboard and Equipment detail ordered tasks by status only, so within
 * a status the order was the creation order, whatever the trigger or how far
 * past due. They now use the urgency order (doc/data-model.md, "Ranking tasks
 * by urgency"): status, then the fraction of the interval elapsed, then name.
 * Since #325 slice 1 the Dashboard's overdue tasks are Do next's cards and
 * rows; the order is pinned there and on the equipment page.
 * Issue: https://github.com/vtellier/OpenMaintenance/issues/68
 * Fixed in: open
 *
 * The run shares one database, wiped once per run: the test unfolds Home's
 * Hour meters block, whose rows fold past the first three behind "See N
 * more", and deletes its equipments when done — what the specs around it
 * leave cannot fold its row away, and what it leaves holds no Do next card
 * slot for them.
 */

// Months before today, as a YYYY-MM-DD commissioning date.
function monthsAgo(n: number): string {
  const d = new Date()
  d.setUTCMonth(d.getUTCMonth() - n)
  return d.toISOString().slice(0, 10)
}

async function createEquipment(page: Page, name: string, commissionedMonthsAgo: number): Promise<number> {
  // Hour-meter at 300 h, in service for the given months, nothing ever performed.
  const res = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name, tracks_hours: true, hours: 300, commissioned_at: monthsAgo(commissionedMonthsAgo) },
  })
  expect(res.ok()).toBeTruthy()
  return (await res.json()).id
}

async function createTask(page: Page, data: Record<string, unknown>) {
  const res = await page.request.post(`${API}/spaces/my-space/tasks`, { data })
  expect(res.ok()).toBeTruthy()
}

/** Unfolds the overdue tasks past the three cards, when there are any. */
async function unfoldDoNext(page: Page) {
  const more = page.getByRole('button', { name: /See \d+ more overdue/ })
  if (await more.count() > 0) await more.click()
}

/** The titles Do next shows, the cards then the unfolded rows, in their order. */
async function doNextTitles(page: Page): Promise<string[]> {
  const cards = await page.locator('.do-next__grid .card__title').allTextContents()
  const rows = await page.locator('.do-next__rows .list-row__title').allTextContents()
  return [...cards, ...rows]
}

/**
 * Unfolds the Hour meters block past its first three rows, when it folds
 * them: the run shares one database, and the specs before this one leave
 * meters of their own, which can fold this test's row away.
 */
async function unfoldHourMeters(page: Page) {
  await expect(page.locator('.hour-meters').getByRole('heading', { name: 'Hour meters' })).toBeVisible()
  const more = page.locator('.hour-meters').getByRole('button', { name: /See \d+ more/ })
  if (await more.count() > 0) await more.click()
}

/** Deletes the test's equipments, tasks and interventions with them. */
async function deleteEquipments(page: Page, ids: number[]) {
  for (const id of ids) {
    const res = await page.request.delete(`${API}/equipments/${id}`)
    expect(res.ok(), `DELETE /equipments/${id}: ${await res.text()}`).toBeTruthy()
  }
}

test('Dashboard and Equipment detail list tasks in urgency order', async ({ page }) => {
  // Created first, so creation order would put its block first. Its only task
  // is two months past a 12-month interval (14 months commissioned), so its
  // urgency stays distinct from the other equipment's.
  const calmId = await createEquipment(page, 'Urgency Order Calm Eq', 14)
  await createTask(page, { equipment_id: calmId, name: 'Order Calm Overdue', months_interval: 12 })

  // Created in an order unrelated to their urgency.
  const id = await createEquipment(page, 'Urgency Order Eq', 13)
  // A month past 12 months: about 1.08 of its interval.
  await createTask(page, { equipment_id: id, name: 'Order Months Overdue', months_interval: 12 })
  // 5 h to go out of 305 h: due soon.
  await createTask(page, { equipment_id: id, name: 'Order Due Soon', hours_interval: 305 })
  // Two OK tasks at the same fraction: the name decides.
  await createTask(page, { equipment_id: id, name: 'Order OK B', months_interval: 60 })
  await createTask(page, { equipment_id: id, name: 'Order OK A', months_interval: 60 })
  // 200 h past 100 h: 3 times its interval, though its date is 11 months ahead.
  await createTask(page, { equipment_id: id, name: 'Order Hours Overdue', hours_interval: 100, months_interval: 24 })

  await page.goto('/s/my-space/equipments/' + id)
  // The maintenance program's rows, in urgency order (one part of the page since #322).
  const program = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Maintenance program', level: 2 }) })
  await expect(program.locator('.list-row__title')).toHaveText([
    'Order Hours Overdue',
    'Order Months Overdue',
    'Order Due Soon',
    'Order OK A',
    'Order OK B',
  ])

  await page.goto('/')
  // The overdue tasks moved to Do next (#325), and since #355 the due-soon
  // task counted in hours stands in Home's Hour meters block: the Coming up
  // timeline holds dated tasks only, with nothing listed under it. The block
  // folds its rows past the first three, so unfold it first.
  await unfoldHourMeters(page)
  await expect(page.locator('.hour-meters').getByRole('link', { name: 'Order Due Soon' })).toBeVisible()
  await expect(page.locator('.coming-up').getByRole('link', { name: /Order Due Soon/ })).toHaveCount(0)

  // Do next holds the overdue tasks in urgency order: 3 times its interval,
  // then 14 months past 12, then 13.
  await unfoldDoNext(page)
  const mine = new Set(['Order Hours Overdue', 'Order Calm Overdue', 'Order Months Overdue'])
  const titles = (await doNextTitles(page)).filter(n => mine.has(n))
  expect(titles).toEqual(['Order Hours Overdue', 'Order Calm Overdue', 'Order Months Overdue'])

  // The run shares one database: delete the equipments, so their overdue
  // tasks hold no Do next card slot for the specs that run after this one.
  await deleteEquipments(page, [calmId, id])
})
