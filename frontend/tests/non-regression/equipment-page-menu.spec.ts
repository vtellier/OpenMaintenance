import { apiPost, expect, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: the equipment page's top bar — Edit, and the ⋯ menu that
 * holds Edit, Report, Export tasks, Correct the reading, Hour meter replaced
 * and Delete equipment, each only when it applies (doc/gui/equipments.md,
 * "Equipment page"; doc/gui/tasks.md, "Export tasks": Report and Export
 * tasks are not shown when the equipment has no tasks).
 * Issue: #322
 */

async function openMenu(page: Page, name: string) {
  await page.getByRole('button', { name: `More actions for ${name}` }).click()
  return page.getByRole('menu', { name: `More actions for ${name}` })
}

test('the top bar shows Edit and the ⋯ menu, whose items are in the spec\'s order', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Menu Order Engine', tracks_hours: true, hours: 512 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Menu Order Oil', months_interval: 6 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(page.locator('.topbar__actions').getByRole('link', { name: 'Edit', exact: true })).toBeVisible()

  const menu = await openMenu(page, 'Menu Order Engine')
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Edit',
    'Report',
    'Export tasks',
    'Correct the reading',
    'Hour meter replaced',
    'Delete equipment',
  ])
})

test('the ⋯ menu leaves out Report and Export tasks when the equipment has no tasks', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Menu No Tasks Engine', tracks_hours: true, hours: 512 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const menu = await openMenu(page, 'Menu No Tasks Engine')
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Edit',
    'Correct the reading',
    'Hour meter replaced',
    'Delete equipment',
  ])
})

test('the ⋯ menu leaves out the hour-meter actions when the equipment does not track hours', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Menu No Meter Engine' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Menu No Meter Oil', months_interval: 6 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const menu = await openMenu(page, 'Menu No Meter Engine')
  await expect(menu.getByRole('menuitem')).toHaveText(['Edit', 'Report', 'Export tasks', 'Delete equipment'])
})

test('the ⋯ menu leaves out Correct the reading while there is no reading, and keeps Hour meter replaced', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Menu No Reading Engine', tracks_hours: true })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Menu No Reading Oil', months_interval: 6 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const menu = await openMenu(page, 'Menu No Reading Engine')
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Edit',
    'Report',
    'Export tasks',
    'Hour meter replaced',
    'Delete equipment',
  ])
})

test('the menu\'s links open the pages they name', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Menu Links Engine', tracks_hours: true, hours: 512 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Menu Links Oil', months_interval: 6 })
  const eqPage = `/s/my-space/equipments/${eq.id}`

  // Edit, from the top bar and from the menu.
  await page.goto(eqPage)
  await page.locator('.topbar__actions').getByRole('link', { name: 'Edit', exact: true }).click()
  await page.waitForURL(`${eqPage}/edit`)
  await expect(page.getByRole('heading', { name: 'Edit equipment' })).toBeVisible()

  await page.goto(eqPage)
  await (await openMenu(page, 'Menu Links Engine')).getByRole('menuitem', { name: 'Edit' }).click()
  await page.waitForURL(`${eqPage}/edit`)

  // Report.
  await page.goto(eqPage)
  await (await openMenu(page, 'Menu Links Engine')).getByRole('menuitem', { name: 'Report' }).click()
  await page.waitForURL(`${eqPage}/report`)

  // Correct the reading.
  await page.goto(eqPage)
  await (await openMenu(page, 'Menu Links Engine')).getByRole('menuitem', { name: 'Correct the reading' }).click()
  await page.waitForURL(`${eqPage}/edit/hours/correct`)
  await expect(page.getByRole('heading', { name: 'Correct reading' })).toBeVisible()

  // Delete equipment.
  await page.goto(eqPage)
  await (await openMenu(page, 'Menu Links Engine')).getByRole('menuitem', { name: 'Delete equipment' }).click()
  await page.waitForURL(`${eqPage}/delete`)
  await expect(page.getByRole('heading', { name: 'Delete equipment' })).toBeVisible()
})

test('Export tasks opens the Export dialog, and Hour meter replaced the replacement form', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Menu Forms Engine', tracks_hours: true, hours: 512 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Menu Forms Oil', months_interval: 6 })
  const eqPage = `/s/my-space/equipments/${eq.id}`

  await page.goto(eqPage)
  await (await openMenu(page, 'Menu Forms Engine')).getByRole('menuitem', { name: 'Export tasks' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export tasks' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)

  await page.goto(eqPage)
  await (await openMenu(page, 'Menu Forms Engine')).getByRole('menuitem', { name: 'Hour meter replaced' }).click()
  await expect(page.getByRole('heading', { name: 'Hour meter replaced' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('heading', { name: 'Hour meter replaced' })).toHaveCount(0)
})
