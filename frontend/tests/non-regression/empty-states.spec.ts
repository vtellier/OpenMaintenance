import { expect, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: what the Dashboard, Equipments and History screens say
 * when there is nothing to show (the "Empty state" sections of
 * doc/gui/dashboard.md, doc/gui/equipments.md and doc/gui/history.md).
 * Issue: #150
 *
 * The run shares one database, wiped once, so earlier specs have filled it.
 * These specs answer the lists the screens load instead.
 */

const STUB_EQUIPMENT = {
  id: 990_001,
  name: 'Empty States Stub Boat',
  tracks_hours: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

/** A task that is OK: done, with its next due date far ahead. */
const STUB_OK_TASK = {
  id: 990_002,
  equipment_id: 990_001,
  name: 'Empty States Stub Task',
  due_status: 'ok',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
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

test('with no equipment, the Dashboard keeps its four sections, each with its line, and points to adding the first one', async ({ page }) => {
  await stubLists(page)

  await page.goto('/')
  // Since #325 slice 5 the empty space keeps the four sections, each with one
  // line that says what will be there (doc/gui/dashboard.md, "Empty space");
  // the old caught-up text is gone.
  const doNext = page.locator('.do-next')
  await expect(doNext).toContainText('The most urgent work of your maintenance programs will be here.')
  await expect(doNext.getByRole('link', { name: 'Add your first equipment' })).toHaveAttribute('href', '/s/my-space/equipments')
  await expect(page.locator('.coming-up')).toContainText('What is due in the next months will show on a timeline.')
  await expect(page.locator('.cant-do-yet')).toContainText('Work that needs a professional or a part first can wait here.')
  await expect(page.locator('.home-equipment')).toContainText("Your boat's engine, your car, your boiler: each with its maintenance program, photos and documents.")
  await expect(page.getByText("You're all caught up. Nothing due right now.")).toHaveCount(0)
  await expect(page.locator('.may-be-overdue')).toHaveCount(0)
  await expect(page.locator('.hour-meters')).toHaveCount(0)
})

test('with an equipment and a task, nothing due, Do next says nothing is late, with no call to add one', async ({ page }) => {
  // A task, so the space is not empty: an equipment with no task yet is the
  // empty space, whose Do next line comes with #325 slice 5.
  await stubLists(page, [STUB_EQUIPMENT], [STUB_OK_TASK])

  await page.goto('/')
  await expect(page.locator('.do-next')).toContainText(
    'Nothing is late: you are up to date with every maintenance program. The next work is in the timeline below.',
  )
  await expect(page.getByText("You're all caught up. Nothing due right now.")).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Add your first equipment' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Add a task' })).toHaveCount(0)
})

test('with no equipment and no group, the Equipments list says so and its call opens the add form', async ({ page }) => {
  await stubLists(page)

  await page.goto('/s/my-space/equipments')
  await expect(page.getByText('Add what you maintain: an engine, a winch, a car, a boiler. Each gets its maintenance program, photos and documents.')).toBeVisible()
  await page.getByRole('button', { name: 'Add your first equipment' }).click()
  await expect(page.getByRole('dialog', { name: 'Add equipment' })).toBeVisible()
})

test('with every equipment out of service and no group, the Equipments list says none is in service, and Show out of service lists them', async ({ page }) => {
  await stubLists(page, [{ ...STUB_EQUIPMENT, commissioned_at: '2020-01-01', decommissioned_at: '2025-01-01' }])

  await page.goto('/s/my-space/equipments')
  await expect(page.getByText('No equipment in service.')).toBeVisible()
  await expect(page.getByText('Add what you maintain: an engine, a winch, a car, a boiler. Each gets its maintenance program, photos and documents.')).toHaveCount(0)
  await page.getByLabel('Show out of service (1)').check()
  await expect(page.locator('.card').filter({ hasText: STUB_EQUIPMENT.name })).toBeVisible()
  await expect(page.getByText('No equipment in service.')).toHaveCount(0)
})

test('with no equipment, History says nothing is logged yet and offers to add the first one', async ({ page }) => {
  await stubLists(page)

  await page.goto('/s/my-space/history')
  await expect(page.getByText('Nothing logged yet. Work you log appears here.', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Add your first equipment' })).toHaveAttribute('href', '/s/my-space/equipments')
  await expect(page.getByRole('link', { name: '+ Log work' })).toHaveAttribute('href', '/s/my-space/log')
})

// It said "No interventions match your filters." with no filter set (#170).
test('with equipments but no intervention, History says nothing is logged yet and offers Log work', async ({ page }) => {
  await stubLists(page, [STUB_EQUIPMENT])

  await page.goto('/s/my-space/history')
  await expect(page.getByText('Nothing logged yet. Work you log appears here.', { exact: true })).toBeVisible()
  await expect(page.locator('.page__empty').getByRole('link', { name: 'Log work' })).toHaveAttribute('href', '/s/my-space/log')
  await expect(page.getByText('Nothing matches these filters.')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '+ Log work' })).toHaveAttribute('href', '/s/my-space/log')
})
