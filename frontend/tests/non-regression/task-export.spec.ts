import { apiPost, expect, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: Export tasks from the equipment page's maintenance
 * program, as a Markdown table copied to the clipboard, or downloaded when
 * the clipboard is unavailable (doc/gui/tasks.md, "Export tasks"). The
 * Markdown itself is pinned by the Vitest tests of src/lib/taskExport.ts.
 * Issue: #221
 */

// 13 months before today, as a YYYY-MM-DD commissioning date.
function thirteenMonthsAgo(): string {
  const d = new Date()
  d.setUTCMonth(d.getUTCMonth() - 13)
  return d.toISOString().slice(0, 10)
}

// An equipment at 300 h with an overdue, a due-soon and an OK task.
async function createEquipmentWithTasks(page: Page, name: string): Promise<number> {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name, icon: '🔧', tracks_hours: true, hours: 300, commissioned_at: thirteenMonthsAgo(),
  })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${name} Late`, description: 'a | b', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${name} Soon`, hours_interval: 305 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${name} Fine`, months_interval: 60 })
  return eq.id
}

/** A part of the equipment page, scoped by its heading. */
function part(page: Page, heading: string) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: heading, level: 2 }) })
}

/** The maintenance program part, where Export lives; scoped so the top
 * bar's ⋯ button ("More actions for <the equipment's name>") never matches. */
function program(page: Page) {
  return part(page, 'Maintenance program')
}

test('Export is hidden on an equipment with no tasks', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Export Empty Eq' })

  await page.goto('/s/my-space/equipments/' + eq.id)

  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible()
  await expect(program(page).getByRole('button', { name: 'Export' })).toHaveCount(0)
})

test('the Export dialog selects tasks by shortcut and copies them as a Markdown table', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const id = await createEquipmentWithTasks(page, 'Export Copy Eq')
  await page.goto('/s/my-space/equipments/' + id)

  await program(page).getByRole('button', { name: 'Export' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export tasks' })
  const late = dialog.getByRole('checkbox', { name: 'Export Copy Eq Late' })
  const soon = dialog.getByRole('checkbox', { name: 'Export Copy Eq Soon' })
  const fine = dialog.getByRole('checkbox', { name: 'Export Copy Eq Fine' })

  // Opens with every task selected, in the order of the maintenance program.
  await expect(dialog.getByRole('checkbox')).toHaveCount(3)
  await expect(late).toBeChecked()
  await expect(soon).toBeChecked()
  await expect(fine).toBeChecked()
  await expect(dialog.getByText('3 selected')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Copy (3)' })).toBeEnabled()

  // Each task shows its timing text (doc/gui/dashboard.md, "Timing text"),
  // the same text its row shows on the page.
  const rowOf = (name: string) => dialog.locator('.export-task').filter({ hasText: name })
  await expect(rowOf('Export Copy Eq Late').locator('span.text-late')).toHaveText(/^\d+ days late$/)
  await expect(rowOf('Export Copy Eq Soon').locator('span.text-warning')).toHaveText('5 h left')
  await expect(rowOf('Export Copy Eq Fine').locator('span.text-muted')).toHaveText(/^\w{3} \d{1,2}, \d{4}$/)

  // Each shortcut replaces the selection.
  await dialog.getByRole('button', { name: 'Overdue', exact: true }).click()
  await expect(late).toBeChecked()
  await expect(soon).not.toBeChecked()
  await expect(fine).not.toBeChecked()
  await expect(dialog.getByText('1 selected')).toBeVisible()

  await dialog.getByRole('button', { name: 'Due soon' }).click()
  await expect(late).not.toBeChecked()
  await expect(soon).toBeChecked()
  await expect(fine).not.toBeChecked()

  await dialog.getByRole('button', { name: 'None' }).click()
  await expect(dialog.getByText('0 selected')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Copy (0)' })).toBeDisabled()

  await dialog.getByRole('button', { name: 'All' }).click()
  await fine.uncheck()
  await expect(dialog.getByText('2 selected')).toBeVisible()

  await dialog.getByRole('button', { name: 'Copy (2)' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Copied 2 tasks to the clipboard')).toBeVisible()
  const markdown = await page.evaluate(() => navigator.clipboard.readText())
  const lines = markdown.split('\n')
  expect(lines[0]).toMatch(/^## 🔧 Export Copy Eq — maintenance tasks \(\d{4}-\d{2}-\d{2}\)$/)
  expect(lines[1]).toBe('')
  expect(lines[2]).toBe('| Task | Description | Trigger | Status | Next due | Last done |')
  expect(lines[3]).toBe('|---|---|---|---|---|---|')
  expect(lines).toHaveLength(6)
  // The overdue task first, with its description's pipe escaped; the OK task is not in it.
  expect(lines[4]).toMatch(/^\| Export Copy Eq Late \| a \\\| b \| Every 12 months \| Overdue, .* \| .* \| never \|$/)
  expect(lines[5]).toMatch(/^\| Export Copy Eq Soon \|  \| Every 305\u00a0h \| Due soon, 5\u00a0h left \| .* \| never \|$/)
})

test('the "Copied" notice goes when the task list reloads', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const id = await createEquipmentWithTasks(page, 'Export Notice Eq')
  await page.goto('/s/my-space/equipments/' + id)
  await program(page).getByRole('button', { name: 'Export' }).click()
  await page.getByRole('dialog', { name: 'Export tasks' }).getByRole('button', { name: 'Copy (3)' }).click()
  await expect(page.getByText('Copied 3 tasks to the clipboard')).toBeVisible()

  // A save that reloads the page takes the notice away. Since #323 logging
  // work happens on the Log work screen, opened from Done before, and Done
  // returns to the equipment page.
  const done = part(page, 'Done before')
  await done.getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?equipment=${id}`)
  await page.locator('.log-work__task').filter({ hasText: 'Export Notice Eq Fine' }).getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await page.getByRole('button', { name: 'Save 1 job' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.waitForURL(`/s/my-space/equipments/${id}`)

  await expect(done.locator('.history-item').filter({ hasText: 'Export Notice Eq Fine' })).toBeVisible()
  await expect(page.getByText(/Copied/)).toHaveCount(0)
})

test('Cancel closes the Export dialog without copying', async ({ page }) => {
  const id = await createEquipmentWithTasks(page, 'Export Cancel Eq')
  await page.goto('/s/my-space/equipments/' + id)

  await program(page).getByRole('button', { name: 'Export' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export tasks' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(/Copied/)).toHaveCount(0)
})

test('the Markdown is downloaded when the clipboard write fails', async ({ page }) => {
  // Plain http on the LAN has no clipboard: make its write fail.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      configurable: true,
    })
  })
  const id = await createEquipmentWithTasks(page, 'Export Download Eq')
  await page.goto('/s/my-space/equipments/' + id)

  await program(page).getByRole('button', { name: 'Export' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export tasks' })
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Copy (3)' }).click()

  const file = await download
  expect(file.suggestedFilename()).toBe('export-download-eq-tasks.md')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Clipboard unavailable — downloaded export-download-eq-tasks.md')).toBeVisible()
})

test('on a decommissioned equipment, Overdue and Due soon are disabled', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'Export Decom Eq', commissioned_at: '2023-01-10', decommissioned_at: '2025-06-01',
  })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Export Decom Flush', months_interval: 12 })
  await page.goto('/s/my-space/equipments/' + eq.id)

  await program(page).getByRole('button', { name: 'Export' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export tasks' })

  await expect(dialog.getByRole('button', { name: 'Overdue', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Due soon' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'All' })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: 'None' })).toBeEnabled()
  // No timing text is shown: its tasks have no due status.
  await expect(dialog.locator('.export-task')).toHaveCount(1)
  await expect(dialog.locator('.export-task span')).toHaveCount(1)
})
