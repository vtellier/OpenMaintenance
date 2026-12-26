import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'
import { scopeLists } from '../home-helpers'
import type { StaleReading } from '../home-helpers'

/**
 * Flow, not a bug: the rows of Home's Hour meters block (doc/gui/dashboard.md,
 * "Hour meters") — every equipment in service that tracks hours, the fewest
 * hours left first, its reading with its age, the bar of its next work with
 * the hours used and left in text beside it (the bar itself hidden from
 * screen readers), the task's name and "and N more within 10 h", the count
 * overdue by hours, no bar where no task has hours left, the first three rows
 * and "See N more", and the rows' small photo copy (#356). Issue: #355, slice 2.
 *
 * The run shares one database, wiped once per run, so the lists the page
 * loads are scoped to each test's own equipments (tests/home-helpers.ts),
 * and each test deletes its equipments when done: what it leaves would
 * otherwise fold another spec's row away behind See N more, or hold one of
 * Do next's three card slots. A reading is shown older than it is by
 * rewriting hours_updated_at in the list answer, as long as it is the
 * stored one.
 */

/** A reading shown `days` old, as long as it is still the stored one. */
function staleReading(eq: { id: number; hours_updated_at: string }, days: number): StaleReading {
  return { id: eq.id, updatedAt: eq.hours_updated_at, shownAs: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString() }
}

/** Deletes the test's equipments, tasks and interventions with them. */
async function deleteEquipments(page: Page, ids: number[]) {
  for (const id of ids) {
    const res = await page.request.delete(`${API}/equipments/${id}`)
    expect(res.ok(), `DELETE /equipments/${id}: ${await res.text()}`).toBeTruthy()
  }
}

/**
 * An hour-tracked equipment with the given reading and one never-done task
 * of the given hours interval: the task is due at the interval, so it has
 * `interval - hours` left.
 */
async function meterWithTask(page: Page, name: string, taskName: string, hours: number, interval: number) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name, tracks_hours: true, hours })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: taskName, hours_interval: interval })
  return { eq, task }
}

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/** Uploads the equipment's photo, and answers the File the server stored. */
async function uploadEquipmentPhoto(page: Page, equipmentId: number, name: string): Promise<{ url: string }> {
  const res = await page.request.fetch(`${API}/equipments/${equipmentId}/photo`, {
    method: 'PUT',
    multipart: { file: { name, mimeType: 'image/png', buffer: PNG } },
  })
  expect(res.ok(), `PUT photo: ${await res.text()}`).toBeTruthy()
  return res.json()
}

/** The names of the block's rows, in their order. */
async function rowNames(page: Page): Promise<string[]> {
  const names = page.locator('.hour-meters__name')
  await expect(names.first()).toBeVisible()
  return names.allTextContents()
}

test('the block rows every hour meter in service, fewest hours left first, with the bar of its next work', async ({ page }) => {
  // 60 h left of a 100 h interval, and 10 h left of another: the fewest
  // hours left first. The engine carries a photo: the row loads its small
  // copy, as every list row does (#356).
  const engine = await meterWithTask(page, 'HM Rows Engine', 'HM Rows Oil change', 40, 100)
  const pump = await meterWithTask(page, 'HM Rows Pump', 'HM Rows Seal', 90, 100)
  const photo = await uploadEquipmentPhoto(page, engine.eq.id, 'hm-rows-engine.png')
  await scopeLists(page, [engine.eq.id, pump.eq.id])

  await page.goto('/s/my-space/')

  const block = page.locator('.hour-meters')
  await expect(block.getByRole('heading', { name: 'Hour meters' })).toBeVisible()
  await expect(block.locator('.hour-meters__row')).toHaveCount(2)
  expect(await rowNames(page)).toEqual(['HM Rows Pump', 'HM Rows Engine'])

  // Each row: the reading with its age, the bar's hours used and left in
  // text, and the next work's name opening its page.
  const pumpRow = block.locator('.hour-meters__row').filter({ hasText: 'HM Rows Pump' })
  await expect(pumpRow).toContainText('90 h, read today')
  await expect(pumpRow.getByText('90 of 100 h used')).toBeVisible()
  await expect(pumpRow.getByText('10 h left')).toBeVisible()
  await expect(pumpRow.getByRole('link', { name: 'HM Rows Seal' })).toHaveAttribute('href', `/s/my-space/tasks/${pump.task.id}`)

  const engineRow = block.locator('.hour-meters__row').filter({ hasText: 'HM Rows Engine' })
  await expect(engineRow).toContainText('40 h, read today')
  await expect(engineRow.getByText('40 of 100 h used')).toBeVisible()
  await expect(engineRow.getByText('60 h left')).toBeVisible()

  // The equipment's line opens its page, and its picture is the small copy.
  await expect(engineRow.getByRole('link', { name: /HM Rows Engine/ })).toHaveAttribute(
    'href',
    `/s/my-space/equipments/${engine.eq.id}`,
  )
  await expect(engineRow.getByRole('img')).toHaveAttribute('src', `${photo.url}?size=small`)

  // The bar itself is hidden from screen readers: the text beside it says
  // the same thing, and they read it.
  await expect(pumpRow.locator('.hour-meters__bar')).toHaveAttribute('aria-hidden', 'true')

  await deleteEquipments(page, [engine.eq.id, pump.eq.id])
})

test('an old reading says at most, and the warning color marks it and the hours left in the due-soon window, in light and dark', async ({ page }) => {
  // A reading shown 12 days old, 60 h left (not due soon), and a fresh one
  // with 5 h left of a 100 h interval (in the due-soon window: at most 10 h
  // and 20% of the interval).
  const stale = await meterWithTask(page, 'HM Rows Stale Engine', 'HM Rows Stale Oil', 40, 100)
  const soon = await meterWithTask(page, 'HM Rows Soon Pump', 'HM Rows Soon Seal', 95, 100)
  await scopeLists(page, [stale.eq.id, soon.eq.id], [staleReading(stale.eq, 12)])

  await page.goto('/s/my-space/')

  const staleRow = page.locator('.hour-meters__row').filter({ hasText: 'HM Rows Stale Engine' })
  await expect(staleRow).toContainText('40 h, read 12 days ago')
  await expect(staleRow.getByText('at most 60 h left')).toBeVisible()

  // The reading's age takes the warning color after 7 days; the hours left
  // in the due-soon window take it too, with the bar. Light values first.
  const warning = 'rgb(154, 74, 8)'
  await expect(staleRow.getByText(/read 12 days ago/)).toHaveCSS('color', warning)
  // The warning color covers the age only, never the reading itself.
  await expect(staleRow.locator('.hour-meters__reading')).not.toHaveCSS('color', warning)
  const soonRow = page.locator('.hour-meters__row').filter({ hasText: 'HM Rows Soon Pump' })
  await expect(soonRow.getByText('5 h left')).toHaveCSS('color', warning)
  await expect(soonRow.locator('.hour-meters__fill')).toHaveCSS('background-color', warning)
  // The stale row's hours left are not due soon: no warning color on them.
  expect(await staleRow.getByText('at most 60 h left').evaluate(el => getComputedStyle(el).color)).not.toBe(warning)

  // Dark: the same tokens, their dark values.
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await expect(page.locator(':root')).toHaveAttribute('data-theme', 'dark')
  const darkWarning = 'rgb(255, 184, 119)'
  await expect(page.locator('.hour-meters__row').filter({ hasText: 'HM Rows Stale Engine' }).getByText(/read 12 days ago/))
    .toHaveCSS('color', darkWarning)
  await expect(page.locator('.hour-meters__row').filter({ hasText: 'HM Rows Soon Pump' }).getByText('5 h left'))
    .toHaveCSS('color', darkWarning)

  await deleteEquipments(page, [stale.eq.id, soon.eq.id])
})

test('the first three rows show, and See 2 more unfolds the others and Show fewer folds them back', async ({ page }) => {
  // Five hour meters, 10 to 50 h left: the fewest hours left first.
  const ids: number[] = []
  for (const [name, hours] of [['HM Rows Five A', 90], ['HM Rows Five B', 80], ['HM Rows Five C', 70], ['HM Rows Five D', 60], ['HM Rows Five E', 50]] as const) {
    const { eq } = await meterWithTask(page, name, name + ' Task', hours, 100)
    ids.push(eq.id)
  }
  await scopeLists(page, ids)

  await page.goto('/s/my-space/')

  const block = page.locator('.hour-meters')
  await expect(block.locator('.hour-meters__row')).toHaveCount(3)
  expect(await rowNames(page)).toEqual(['HM Rows Five A', 'HM Rows Five B', 'HM Rows Five C'])

  const more = block.getByRole('button', { name: 'See 2 more' })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await expect(block.locator('.hour-meters__row')).toHaveCount(5)
  expect(await rowNames(page)).toEqual([
    'HM Rows Five A', 'HM Rows Five B', 'HM Rows Five C', 'HM Rows Five D', 'HM Rows Five E',
  ])

  const fewer = block.getByRole('button', { name: 'Show fewer' })
  await expect(fewer).toHaveAttribute('aria-expanded', 'true')
  await fewer.click()
  await expect(block.locator('.hour-meters__row')).toHaveCount(3)

  await deleteEquipments(page, ids)
})

test('no reading yet and no hours left show no bar, and tasks overdue by hours are counted', async ({ page }) => {
  // A reading with no task, no reading at all, and a task overdue by hours
  // (due at 100 h, read at 150 h): none has a bar to show.
  const bare = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Rows A Bare', tracks_hours: true, hours: 10 })
  const noReading = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Rows B No Reading', tracks_hours: true })
  const overdue = await meterWithTask(page, 'HM Rows C Overdue', 'HM Rows C Overdue Task', 150, 100)
  await scopeLists(page, [bare.id, noReading.id, overdue.eq.id])

  await page.goto('/s/my-space/')

  const block = page.locator('.hour-meters')
  await expect(block.locator('.hour-meters__row')).toHaveCount(3)
  // No hours left to show anywhere: by name.
  expect(await rowNames(page)).toEqual(['HM Rows A Bare', 'HM Rows B No Reading', 'HM Rows C Overdue'])

  const bareRow = block.locator('.hour-meters__row').filter({ hasText: 'HM Rows A Bare' })
  await expect(bareRow).toContainText('10 h, read today')
  await expect(bareRow.locator('.hour-meters__bar')).toHaveCount(0)

  const noReadingRow = block.locator('.hour-meters__row').filter({ hasText: 'HM Rows B No Reading' })
  await expect(noReadingRow).toContainText('No reading yet')
  await expect(noReadingRow.locator('.hour-meters__bar')).toHaveCount(0)

  // The overdue task never stands behind a bar: the count stands alone.
  const overdueRow = block.locator('.hour-meters__row').filter({ hasText: 'HM Rows C Overdue' })
  await expect(overdueRow).toContainText('1 overdue by hours, in Do next')
  await expect(overdueRow.locator('.hour-meters__bar')).toHaveCount(0)

  await deleteEquipments(page, [bare.id, noReading.id, overdue.eq.id])
})

test('the next work is named, with the others within 10 h counted', async ({ page }) => {
  // 60 h left, another task 5 h after it (counted), and one 100 h after
  // (not counted).
  const { eq, task } = await meterWithTask(page, 'HM Rows More Engine', 'HM Rows More Oil', 40, 100)
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'HM Rows More Filter', hours_interval: 105 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'HM Rows More Belts', hours_interval: 200 })
  await scopeLists(page, [eq.id])

  await page.goto('/s/my-space/')

  const row = page.locator('.hour-meters__row').filter({ hasText: 'HM Rows More Engine' })
  await expect(row.getByRole('link', { name: /HM Rows More Oil/ })).toHaveAttribute('href', `/s/my-space/tasks/${task.id}`)
  await expect(row).toContainText('and 1 more within 10 h')
  await expect(row).not.toContainText('HM Rows More Belts')

  await deleteEquipments(page, [eq.id])
})

test('the block fits a phone and a computer, in light and dark, and nothing scrolls sideways at 360 px', async ({ page }) => {
  const one = await meterWithTask(page, 'HM Rows Viewport Engine With A Long Name', 'HM Rows Viewport Oil Change And Filter', 40, 100)
  const two = await meterWithTask(page, 'HM Rows Viewport Pump', 'HM Rows Viewport Seal', 90, 100)
  await scopeLists(page, [one.eq.id, two.eq.id], [staleReading(one.eq, 12)])

  const noSidewaysScroll = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  }

  // A phone (412 px), light.
  await page.setViewportSize({ width: 412, height: 900 })
  await page.goto('/s/my-space/')
  await expect(page.locator('.hour-meters').getByRole('heading', { name: 'Hour meters' })).toBeVisible()
  await expect(page.locator('.hour-meters__row')).toHaveCount(2)
  await noSidewaysScroll()

  // A computer (1360 px), dark.
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await expect(page.locator(':root')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('.hour-meters__row')).toHaveCount(2)
  await noSidewaysScroll()

  // 360 px: nothing scrolls sideways.
  await page.setViewportSize({ width: 360, height: 800 })
  await page.reload()
  await expect(page.locator('.hour-meters__row')).toHaveCount(2)
  await noSidewaysScroll()

  await deleteEquipments(page, [one.eq.id, two.eq.id])
})

test('a long equipment name wraps beside its picture at 360 px, not under it', async ({ page }) => {
  // A name long enough to need several lines at 360 px.
  const { eq } = await meterWithTask(page, 'HM Wrap Engine With A Very Long Name That Must Wrap', 'HM Wrap Oil', 40, 100)
  await scopeLists(page, [eq.id])

  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/s/my-space/')

  const row = page.locator('.hour-meters__row').filter({ hasText: 'HM Wrap Engine' })
  await expect(row).toBeVisible()
  const thumb = await row.locator('.hour-meters__thumb').boundingBox()
  const name = await row.locator('.hour-meters__name').boundingBox()
  if (thumb == null || name == null) throw new Error('the row has no laid-out picture and name')
  // Beside the picture: to its right, on the same line — not dropped under it.
  expect(name.x).toBeGreaterThanOrEqual(thumb.x + thumb.width)
  expect(name.y).toBeLessThan(thumb.y + thumb.height)
  expect(name.y + name.height).toBeGreaterThan(thumb.y)
  // And nothing scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  await deleteEquipments(page, [eq.id])
})
