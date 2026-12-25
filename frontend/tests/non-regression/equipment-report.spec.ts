import { API, apiPost, expect, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: the Report page of an equipment, a document to print for a
 * professional (doc/gui/report.md). The document's content is pinned by the
 * Vitest tests of src/lib/report.ts; these specs pin the page: the link, the
 * route, the controls and the preview they drive.
 * Issue: #223
 */

// 13 months before today, as a YYYY-MM-DD commissioning date.
function thirteenMonthsAgo(): string {
  const d = new Date()
  d.setUTCMonth(d.getUTCMonth() - 13)
  return d.toISOString().slice(0, 10)
}

// An equipment at 300 h with an overdue (never logged), a due-soon and an OK task.
async function createEquipmentWithTasks(page: Page, name: string): Promise<number> {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name, icon: '🔧', tracks_hours: true, hours: 300, commissioned_at: thirteenMonthsAgo(),
  })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${name} Late`, months_interval: 12 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${name} Soon`, hours_interval: 305 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${name} Fine`, months_interval: 60 })
  return eq.id
}

// The document's task names, in the printed order, read from its table rows.
async function printedTasks(page: Page): Promise<string[]> {
  const doc = page.getByRole('article', { name: 'Report document' })
  const rows = doc.getByRole('row')
  const count = await rows.count()
  const names: string[] = []
  for (let i = 1; i < count; i++) names.push((await rows.nth(i).getByRole('cell').nth(1).innerText()).trim())
  return names
}

test('Report is hidden on an equipment with no tasks', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Report Empty Eq' })

  await page.goto('/s/my-space/equipments/' + eq.id)

  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Report' })).toHaveCount(0)
})

test('the Report link opens the report page, titled after the equipment', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Link Eq')
  await page.goto('/s/my-space/equipments/' + id)

  // Exact: a task row's name can contain "Report" too.
  const link = page.getByRole('link', { name: 'Report', exact: true })
  await expect(link).toHaveAttribute('href', `/s/my-space/equipments/${id}/report`)
  await link.click()

  await expect(page).toHaveURL(`/s/my-space/equipments/${id}/report`)
  await expect(page).toHaveTitle('Report Link Eq report | OpenMaintenance')
  await expect(page.getByRole('link', { name: /Report Link Eq/ })).toHaveAttribute('href', `/s/my-space/equipments/${id}`)
})

test('the address from before spaces opens the report under the equipment\'s space', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Legacy Eq')

  await page.goto(`/equipments/${id}/report`)

  await expect(page).toHaveURL(`/s/my-space/equipments/${id}/report`)
  await expect(page.getByRole('heading', { level: 1, name: '🔧 Report Legacy Eq' })).toBeVisible()
})

test('the report prints the overdue and due-soon tasks, numbered, in urgency order', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Default Eq')

  await page.goto(`/s/my-space/equipments/${id}/report`)

  const doc = page.getByRole('article', { name: 'Report document' })
  await expect(doc.getByRole('heading', { level: 1, name: '🔧 Report Default Eq' })).toBeVisible()
  await expect(doc.getByRole('heading', { name: 'Work to do' })).toBeVisible()
  await expect(page.getByText('2 of 3 tasks selected')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Report Default Eq Late' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Report Default Eq Soon' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Report Default Eq Fine' })).not.toBeChecked()
  expect(await printedTasks(page)).toEqual(['Report Default Eq Late', 'Report Default Eq Soon'])
  await expect(doc.getByRole('row').nth(1).getByRole('cell').first()).toHaveText('1')
  await expect(doc.getByRole('row').nth(2).getByRole('cell').first()).toHaveText('2')
  // A task never logged reads "Date unknown", never a number of days.
  await expect(doc.getByRole('row').nth(1)).toContainText('Date unknown')
})

test('the Title and Subtitle fields show in the document, and an emptied title brings the default back', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Title Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)
  const doc = page.getByRole('article', { name: 'Report document' })
  const title = page.getByRole('textbox', { name: 'Title', exact: true })

  await expect(title).toHaveValue('🔧 Report Title Eq')
  await title.fill('Engine report')
  await page.getByRole('textbox', { name: 'Subtitle' }).fill('Serial 42')
  await expect(doc.getByRole('heading', { level: 1, name: 'Engine report' })).toBeVisible()
  await expect(doc.getByText('Serial 42')).toBeVisible()

  await title.fill('')
  await expect(doc.getByRole('heading', { level: 1, name: '🔧 Report Title Eq' })).toBeVisible()
})

test('the shortcuts replace the selection', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Shortcut Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)
  const doc = page.getByRole('article', { name: 'Report document' })
  const tasks = page.getByRole('group', { name: 'Tasks' })

  await tasks.getByRole('button', { name: 'None' }).click()
  await expect(doc.getByText('No task selected.')).toBeVisible()
  await expect(doc.getByRole('table')).toHaveCount(0)
  await expect(page.getByText('0 of 3 tasks selected')).toBeVisible()

  await tasks.getByRole('button', { name: 'All' }).click()
  expect(await printedTasks(page)).toEqual(['Report Shortcut Eq Late', 'Report Shortcut Eq Soon', 'Report Shortcut Eq Fine'])

  await tasks.getByRole('button', { name: 'Due soon' }).click()
  expect(await printedTasks(page)).toEqual(['Report Shortcut Eq Soon'])

  await tasks.getByRole('button', { name: 'Overdue', exact: true }).click()
  expect(await printedTasks(page)).toEqual(['Report Shortcut Eq Late'])
})

test('Overdue and Due soon are disabled when they would select no task, and All and None stay enabled', async ({ page }) => {
  // An equipment at 300 h with a due-soon and an OK task: nothing is overdue.
  const nothingOverdue = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Report NoOverdue Eq', icon: '🔧', tracks_hours: true, hours: 300, commissioned_at: thirteenMonthsAgo(),
  })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: nothingOverdue.id, name: 'Report NoOverdue Eq Soon', hours_interval: 305 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: nothingOverdue.id, name: 'Report NoOverdue Eq Fine', months_interval: 60 })
  // The same, with an overdue task instead of the due-soon one: nothing is due soon.
  const nothingDueSoon = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Report NoDueSoon Eq', icon: '🔧', tracks_hours: true, hours: 300, commissioned_at: thirteenMonthsAgo(),
  })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: nothingDueSoon.id, name: 'Report NoDueSoon Eq Late', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: nothingDueSoon.id, name: 'Report NoDueSoon Eq Fine', months_interval: 60 })
  const tasks = page.getByRole('group', { name: 'Tasks' })

  await page.goto(`/s/my-space/equipments/${nothingOverdue.id}/report`)

  await expect(tasks.getByRole('button', { name: 'Overdue', exact: true })).toBeDisabled()
  await expect(tasks.getByRole('button', { name: 'Due soon', exact: true })).toBeEnabled()
  await expect(tasks.getByRole('button', { name: 'All', exact: true })).toBeEnabled()
  await expect(tasks.getByRole('button', { name: 'None', exact: true })).toBeEnabled()

  await page.goto(`/s/my-space/equipments/${nothingDueSoon.id}/report`)

  await expect(tasks.getByRole('button', { name: 'Due soon', exact: true })).toBeDisabled()
  await expect(tasks.getByRole('button', { name: 'Overdue', exact: true })).toBeEnabled()
  await expect(tasks.getByRole('button', { name: 'All', exact: true })).toBeEnabled()
  await expect(tasks.getByRole('button', { name: 'None', exact: true })).toBeEnabled()
})

test('the sorts reorder the list and keep the selection', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Sort Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)
  const tasks = page.getByRole('group', { name: 'Tasks' })

  await tasks.getByRole('button', { name: 'All' }).click()
  await tasks.getByRole('button', { name: 'Name' }).click()

  expect(await printedTasks(page)).toEqual(['Report Sort Eq Fine', 'Report Sort Eq Late', 'Report Sort Eq Soon'])

  await tasks.getByRole('button', { name: 'Urgency' }).click()

  expect(await printedTasks(page)).toEqual(['Report Sort Eq Late', 'Report Sort Eq Soon', 'Report Sort Eq Fine'])
})

test('the report language translates the document and not the controls', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Lang Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)
  const doc = page.getByRole('article', { name: 'Report document' })
  await expect(doc).toHaveAttribute('lang', 'en')

  await page.getByLabel('Report language').selectOption('fr')

  await expect(doc).toHaveAttribute('lang', 'fr')
  await expect(doc.getByRole('heading', { name: 'Travaux à effectuer' })).toBeVisible()
  await expect(doc.getByRole('row').nth(1)).toContainText('Date inconnue')
  await expect(page.getByLabel('Report language')).toBeVisible()
})

test('Print calls window.print', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { printCalls: number }
    w.printCalls = 0
    window.print = () => { w.printCalls++ }
  })
  const id = await createEquipmentWithTasks(page, 'Report Print Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)

  await page.getByRole('button', { name: 'Print', exact: true }).click()

  expect(await page.evaluate(() => (window as unknown as { printCalls: number }).printCalls)).toBe(1)
})

test('Move down and the handle\'s ArrowUp reorder the printed tasks and renumber them', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Order Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)
  const doc = page.getByRole('article', { name: 'Report document' })
  const late = 'Report Order Eq Late'
  const soon = 'Report Order Eq Soon'

  await expect(page.getByRole('button', { name: `Move ${late} up` })).toBeDisabled()
  await page.getByRole('button', { name: `Move ${late} down` }).click()

  expect(await printedTasks(page)).toEqual([soon, late])
  await expect(doc.getByRole('row').nth(2).getByRole('cell').first()).toHaveText('2')
  await expect(doc.getByRole('row').nth(2)).toContainText(late)

  const handle = page.getByRole('button', { name: `Move ${late}`, exact: true })
  await handle.focus()
  await page.keyboard.press('ArrowUp')

  expect(await printedTasks(page)).toEqual([late, soon])
  await expect(handle).toBeFocused()

  await page.keyboard.press('ArrowDown')

  expect(await printedTasks(page)).toEqual([soon, late])
  await expect(handle).toBeFocused()
})

test('dragging the handle with the pointer moves the task before the row under it', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Drag Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)
  await page.getByRole('group', { name: 'Tasks' }).getByRole('button', { name: 'All' }).click()
  const handle = page.getByRole('button', { name: 'Move Report Drag Eq Late', exact: true })
  const last = page.getByRole('checkbox', { name: 'Report Drag Eq Fine' })
  // The list can start below the fold, and the mouse reaches the viewport only.
  await last.evaluate(e => e.scrollIntoView({ block: 'center' }))

  const from = (await handle.boundingBox())!
  const to = (await last.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 20, to.y + to.height + 20, { steps: 8 })
  await page.mouse.up()

  expect(await printedTasks(page)).toEqual(['Report Drag Eq Soon', 'Report Drag Eq Fine', 'Report Drag Eq Late'])
})

test('the page keeps scrolling while a dragged handle is held still near the bottom edge', async ({ page }) => {
  const id = await createEquipmentWith20Tasks(page, 'Report Scroll Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)
  await page.getByRole('button', { name: 'All', exact: true }).click()
  const handle = page.getByRole('button', { name: 'Move Report Scroll Eq task 01', exact: true })

  const from = (await handle.boundingBox())!
  const viewport = page.viewportSize()!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, viewport.height - 10)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200)
  await page.mouse.up()
})

test('ticking an intervention day prints Last interventions, and a comment only after Show comments', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report History Eq')
  const tasks = await (await page.request.get(`${API}/spaces/my-space/tasks?equipment_id=${id}`)).json()
  const late = tasks.find((t: { name: string }) => t.name === 'Report History Eq Late')
  await apiPost(page, '/spaces/my-space/interventions', {
    task_id: late.id, date: '2026-03-05', location: 'Yard', comments: 'Invoice 4200',
  })
  await page.goto(`/s/my-space/equipments/${id}/report`)
  const doc = page.getByRole('article', { name: 'Report document' })
  const interventions = page.getByRole('group', { name: 'Last interventions' })

  await expect(doc.getByRole('heading', { name: 'Last interventions' })).toHaveCount(0)
  await expect(interventions.getByRole('checkbox', { name: /5 Mar/ })).not.toBeChecked()
  await expect(interventions.getByRole('checkbox', { name: 'Show comments' })).not.toBeChecked()

  await interventions.getByRole('checkbox', { name: /5 Mar/ }).check()

  await expect(doc.getByRole('heading', { name: 'Last interventions' })).toBeVisible()
  await expect(doc.getByText('Report History Eq Late', { exact: true }).first()).toBeVisible()
  await expect(doc).toContainText('Yard')
  await expect(doc).not.toContainText('Invoice 4200')

  await interventions.getByRole('checkbox', { name: 'Show comments' }).check()

  await expect(doc).toContainText('Report History Eq Late: Invoice 4200')
})

test('an equipment with no intervention says so in the Last interventions group', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report NoHistory Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)

  await expect(page.getByRole('group', { name: 'Last interventions' }).getByText('No interventions yet.')).toBeVisible()
})

test('the report remembers the language, order and selection after a reload, and Reset restores the defaults', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Memory Eq')
  const [late, soon, fine] = ['Late', 'Soon', 'Fine'].map(n => `Report Memory Eq ${n}`)
  await page.goto(`/s/my-space/equipments/${id}/report`)
  const doc = page.getByRole('article', { name: 'Report document' })

  await page.getByLabel('Report language').selectOption('de')
  await page.getByRole('checkbox', { name: fine }).check()
  await page.getByRole('button', { name: `Move ${late} down` }).click()
  expect(await printedTasks(page)).toEqual([soon, late, fine])

  await page.reload()

  await expect(page.getByLabel('Report language')).toHaveValue('de')
  await expect(doc).toHaveAttribute('lang', 'de')
  expect(await printedTasks(page)).toEqual([soon, late, fine])

  await page.getByRole('button', { name: 'Reset', exact: true }).click()

  await expect(page.getByLabel('Report language')).toHaveValue('en')
  expect(await printedTasks(page)).toEqual([late, soon])

  await page.reload()

  await expect(page.getByLabel('Report language')).toHaveValue('en')
  expect(await printedTasks(page)).toEqual([late, soon])
})

test('the report works when the storage refuses access', async ({ page }) => {
  await page.addInitScript(() => {
    // Only the report's key is refused: the rest of the app reads the storage too.
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      const original = Storage.prototype[method]
      Storage.prototype[method] = function (this: Storage, key: string, ...rest: [string]) {
        if (key.startsWith('openmaintenance:report:')) throw new DOMException('denied', 'SecurityError')
        return (original as (k: string, ...r: [string]) => never).call(this, key, ...rest)
      } as typeof original
    }
  })
  const id = await createEquipmentWithTasks(page, 'Report NoStorage Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)

  await page.getByLabel('Report language').selectOption('es')

  await expect(page.getByRole('article', { name: 'Report document' })).toHaveAttribute('lang', 'es')
})

// An equipment with 20 overdue tasks, to pin that they print on one page, and
// one intervention on the first of them, for the history.
async function createEquipmentWith20Tasks(page: Page, name: string): Promise<number> {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name, icon: '🔧' })
  let first = 0
  for (let i = 1; i <= 20; i++) {
    const task = await apiPost(page, '/spaces/my-space/tasks', {
      equipment_id: eq.id, name: `${name} task ${String(i).padStart(2, '0')}`, months_interval: 12,
    })
    if (i === 1) first = task.id
  }
  await apiPost(page, '/spaces/my-space/interventions', {
    task_id: first, date: '2026-03-05', location: 'Yard', comments: 'Invoice 4200',
  })
  return eq.id
}

test('the print view shows only the document, in black on white whatever the theme', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('openmaintenance:theme', 'dark'))
  const id = await createEquipmentWithTasks(page, 'Report Print Eq')
  await page.goto(`/s/my-space/equipments/${id}/report`)
  await expect(page.locator(':root')).toHaveAttribute('data-theme', 'dark')

  await page.emulateMedia({ media: 'print' })

  await expect(page.getByRole('article', { name: 'Report document' })).toBeVisible()
  await expect(page.locator('.navbar-desktop')).toBeHidden()
  await expect(page.locator('.navbar-mobile')).toBeHidden()
  await expect(page.locator('.report-toolbar')).toBeHidden()
  await expect(page.locator('.report-controls')).toBeHidden()
  const colours = await page.evaluate(() => ({
    page: getComputedStyle(document.documentElement).backgroundColor,
    doc: getComputedStyle(document.querySelector('.report-doc')!).color,
    docBackground: getComputedStyle(document.querySelector('.report-doc')!).backgroundColor,
  }))
  expect(colours).toEqual({ page: 'rgb(255, 255, 255)', doc: 'rgb(0, 0, 0)', docBackground: 'rgb(255, 255, 255)' })
})

// Counts the pages of a PDF from its page objects ("/Type /Page", not "/Pages").
function pageCount(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length
}

for (const format of ['A4', 'Letter'] as const) {
  test(`20 tasks print on one ${format} page, and the history makes it two`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium only')
    const id = await createEquipmentWith20Tasks(page, `Report Pages ${format} Eq`)
    await page.goto(`/s/my-space/equipments/${id}/report`)
    await page.getByRole('button', { name: 'All', exact: true }).click()
    await expect(page.getByText('20 of 20 tasks selected')).toBeVisible()

    expect(pageCount(await page.pdf({ format }))).toBe(1)

    await page.getByRole('group', { name: 'Last interventions' }).getByRole('checkbox', { name: /5 Mar/ }).check()
    await expect(page.getByRole('article', { name: 'Report document' }).getByRole('heading', { name: 'Last interventions' })).toBeVisible()

    expect(pageCount(await page.pdf({ format }))).toBe(2)
  })
}

test('from 1024 px the controls and the preview sit side by side, with no sideways scroll', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Report Wide Eq')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/s/my-space/equipments/${id}/report`)
  await expect(page.getByRole('article', { name: 'Report document' })).toBeVisible()

  const layout = await page.evaluate(() => {
    const controls = document.querySelector('.report-controls')!.getBoundingClientRect()
    const box = document.querySelector('.report-preview')!.getBoundingClientRect()
    return {
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      sideBySide: box.left >= controls.right && Math.abs(box.top - controls.top) < 2,
    }
  })

  expect(layout).toEqual({ sideways: 0, sideBySide: true })
})
