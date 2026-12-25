import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: Home's Tasks that may be overdue block (doc/gui/dashboard.md,
 * "Tasks that may be overdue"; doc/gui/tasks.md, "Give the missing dates") —
 * the incomplete tasks, set aside included, the first two as links with what
 * is missing over all of them, and one form for all of them.
 * Issue: #325, slice 2.
 *
 * The run shares one database, wiped once per run, so the lists the page
 * loads are scoped to each test's own equipments: what other specs left
 * behind must not change what the block shows.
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
 * data, read through to the real API: the page shows this test's tasks
 * alone, and a save shows up on the next load.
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

test('the block lists the incomplete tasks with what is missing over all of them, and one form opens for all', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'MBO Boat' })
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'MBO Engine', tracks_hours: true })
  const alpha = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'MBO Alpha oil', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'MBO Beta extinguisher', kind: 'expiry' })
  const gamma = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'MBO Gamma impeller', hours_interval: 100 })
  await scopeLists(page, [boat.id, engine.id])

  await page.goto('/')
  const block = page.locator('.may-be-overdue')
  await expect(block.getByRole('heading', { name: '3 tasks may be overdue' })).toBeVisible()
  // The first two in urgency order as links, with their equipment, then "and 1 more".
  await expect(block.getByRole('link', { name: 'MBO Alpha oil' })).toHaveAttribute('href', `/s/my-space/tasks/${alpha.id}`)
  await expect(block.getByRole('link', { name: 'MBO Beta extinguisher' })).toBeVisible()
  await expect(block).toContainText('MBO Boat')
  await expect(block).toContainText('and 1 more')
  // Three kinds missing over the three tasks: a date or a reading.
  await expect(block).toContainText('The app needs a date or a reading to follow them.')
  // The engine's reading is asked for by its task: the Hour meters block does not hold it.
  await expect(page.locator('.hour-meters')).toHaveCount(0)

  // A set-aside task stays in the block: what it lacks is a value, not the work.
  const aside = await page.request.put(`${API}/tasks/${gamma.id}/set-aside?today=${day(0)}`, { data: { reason: 'part' } })
  expect(aside.ok(), await aside.text()).toBeTruthy()
  await page.reload()
  await expect(block.getByRole('heading', { name: '3 tasks may be overdue' })).toBeVisible()

  // One button opens one form for all of them.
  await block.getByRole('button', { name: 'Give dates' }).click()
  const dialog = page.getByRole('dialog', { name: 'When were they last done?' })
  await expect(dialog).toContainText("A rough date is enough. Leave empty the ones you don't know, they stay on the list.")
  await expect(dialog.getByLabel('Last done', { exact: true })).toBeVisible()
  await expect(dialog.getByLabel('Expiry date printed on it', { exact: true })).toBeVisible()
  await expect(dialog.getByLabel('Hour meter now', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
})

test('the block says what is missing, and its button reads Give a date, Give dates or Give the reading', async ({ page }) => {
  // The lists are stubbed, as the run shares one database.
  const equipment = {
    id: 990_001,
    name: 'MBO Stub Boat',
    tracks_hours: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  let stubTasks: unknown[] = []
  await page.route(/\/api\/spaces\/[^/]+\/(equipments|tasks|interventions|groups)(\?.*)?$/, route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const path = new URL(route.request().url()).pathname
    const list = path.endsWith('/equipments') ? [equipment] : path.endsWith('/tasks') ? stubTasks : []
    return route.fulfill({ json: list })
  })
  const incomplete = (id: number, name: string, missing: string[]) => ({
    id,
    equipment_id: 990_001,
    name,
    kind: 'interval',
    due_status: 'incomplete',
    missing,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  })

  const block = page.locator('.may-be-overdue')

  // One task that lacks its last done date.
  stubTasks = [incomplete(990_002, 'MBO Stub Oil', ['date_baseline'])]
  await page.goto('/')
  await expect(block.getByRole('heading', { name: '1 task may be overdue' })).toBeVisible()
  await expect(block.getByRole('link', { name: 'MBO Stub Oil' })).toHaveAttribute('href', '/s/my-space/tasks/990002')
  await expect(block).toContainText("The app doesn't know when they were last done.")
  await expect(block.getByRole('button', { name: 'Give a date' })).toBeVisible()
  // The button system's fully round shape, not the old square .btn (doc/gui/design.md, "Common parts").
  expect(await block.getByRole('button', { name: 'Give a date' }).evaluate(el => getComputedStyle(el).borderRadius)).toBe('999px')

  // Only expiry dates missing.
  stubTasks = [incomplete(990_002, 'MBO Stub Oil', ['expiry_date'])]
  await page.reload()
  await expect(block).toContainText("The app doesn't know their expiry date.")

  // Only readings missing: the button reads Give the reading.
  stubTasks = [incomplete(990_002, 'MBO Stub Oil', ['hours_reading']), incomplete(990_003, 'MBO Stub Impeller', ['hours_reading'])]
  await page.reload()
  await expect(block.getByRole('heading', { name: '2 tasks may be overdue' })).toBeVisible()
  await expect(block).toContainText("The app doesn't know the hour meter's reading.")
  await expect(block.getByRole('button', { name: 'Give the reading' })).toBeVisible()

  // More than one kind missing over the tasks.
  stubTasks = [incomplete(990_002, 'MBO Stub Oil', ['date_baseline']), incomplete(990_003, 'MBO Stub Impeller', ['expiry_date'])]
  await page.reload()
  await expect(block).toContainText('The app needs a date or a reading to follow them.')
  await expect(block.getByRole('button', { name: 'Give dates' })).toBeVisible()

  // No incomplete task: the block is left out.
  stubTasks = []
  await page.reload()
  await expect(page.locator('.may-be-overdue')).toHaveCount(0)
})

test('giving a date from Home saves it, and the task leaves the block without a page reload', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'MBO Flow Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'MBO Flow Oil', months_interval: 12 })
  await scopeLists(page, [boat.id])

  await page.goto('/')
  const block = page.locator('.may-be-overdue')
  await expect(block.getByRole('link', { name: 'MBO Flow Oil' })).toBeVisible()
  await block.getByRole('button', { name: 'Give a date' }).click()

  const dialog = page.getByRole('dialog', { name: 'MBO Flow Oil' })
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await dialog.getByLabel('Last done', { exact: true }).fill(day(-60))
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('1 date saved. The app can now tell when it is due.')).toBeVisible()
  // The task is complete now: the block is left out, on the reloaded data.
  await expect(page.locator('.may-be-overdue')).toHaveCount(0)

  // The starting point is in the history, where it can be edited like any other.
  const interventions = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  const starting = interventions.find((i: { task_id: number }) => i.task_id === task.id)
  expect(starting.date).toBe(day(-60))
  expect(starting.comments).toBe('Starting point.')
})

test('Cancel after a partly refused save says what was saved and reloads Home', async ({ page, expectErrors }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'MBO Cancel Engine', tracks_hours: true })
  await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: engine.id, name: 'MBO Cancel Impeller', months_interval: 12, hours_interval: 100,
  })
  await scopeLists(page, [engine.id])

  // The intervention the form would save is refused; the reading goes through.
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 400))
  await page.route('**/api/spaces/my-space/interventions', route =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Hours cannot be negative' }) })
      : route.continue())

  await page.goto('/')
  const block = page.locator('.may-be-overdue')
  await expect(block.getByRole('link', { name: 'MBO Cancel Impeller' })).toBeVisible()
  await expect(block).toContainText('The app needs a date or a reading to follow them.')
  await block.getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'MBO Cancel Impeller' })

  await dialog.getByLabel('Last done', { exact: true }).fill(day(-30))
  await dialog.getByLabel('Hour meter now', { exact: true }).fill('50')
  await dialog.getByRole('button', { name: 'Save' }).click()

  // The refused value keeps the form open with its reason; the reading is saved.
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Hours cannot be negative')).toBeVisible()

  // Cancel closes the form, says what was saved, and reloads Home: the task
  // still lacks its last done date, and no longer the reading.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible()
  await expect(block).toContainText("The app doesn't know when they were last done.")
  await expect(block).not.toContainText('The app needs a date or a reading to follow them.')
  expect((await (await page.request.get(`${API}/equipments/${engine.id}`)).json()).hours).toBe(50)
})

test('a second Save clears the previous refusal while the save runs, not when it answers', async ({ page, expectErrors }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'MBO Clear Engine', tracks_hours: true })
  await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: engine.id, name: 'MBO Clear Impeller', months_interval: 12, hours_interval: 100,
  })
  await scopeLists(page, [engine.id])

  // The first intervention the form saves is refused; the reading goes through.
  expectErrors(failedRequest('/api/spaces/my-space/interventions', 400))
  let refused = true
  let release: () => void = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/spaces/my-space/interventions', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    if (refused) {
      refused = false
      return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Hours cannot be negative' }) })
    }
    await gate
    return route.continue()
  })

  await page.goto('/')
  await page.locator('.may-be-overdue').getByRole('button', { name: 'Give a date' }).click()
  const dialog = page.getByRole('dialog', { name: 'MBO Clear Impeller' })

  await dialog.getByLabel('Last done', { exact: true }).fill(day(-30))
  await dialog.getByLabel('Hour meter now', { exact: true }).fill('50')
  await dialog.getByRole('button', { name: 'Save' }).click()

  // The refused value keeps the form open with its reason; the reading is saved.
  const reason = dialog.getByText('Hours cannot be negative')
  await expect(reason).toBeVisible()

  // The next save is held at the server: the previous refusal clears when
  // Save is clicked, not when the answer arrives.
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(reason).toHaveCount(0)
  release()
  await expect(dialog).toHaveCount(0)
  // The task is complete now: the block is left out, on the reloaded data.
  await expect(page.locator('.may-be-overdue')).toHaveCount(0)
})
