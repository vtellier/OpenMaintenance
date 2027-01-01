import { apiPost, expect, test } from '../fixtures'
import { taskRow } from '../log-work-helpers'

/**
 * Flow, not a bug: logging from the global History screen, a backdated
 * standard intervention and an exceptional one (doc/gui/history.md,
 * doc/gui/interventions.md, "Fields", "Side effects on save"). Since #324
 * the History page's "+ Log work" is a link to the Log work screen, so the
 * logging goes through its two steps. The History page's own layout — the
 * year sections, the rows, the filters in the address, Show more — is
 * pinned by history-page.spec.ts, and the phone layout by
 * mobile-layout.spec.ts.
 * Issue: #150
 */

test('a backdated intervention logged from History is listed under its date, newest first', async ({ page }) => {
  await page.clock.setFixedTime('2026-06-21T12:00:00Z')
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Backdated Log Furler' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Backdated Log Rinse drum', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-10' })

  await page.goto('/s/my-space/history')
  await page.getByRole('link', { name: '+ Log work' }).click()
  await page.waitForURL('/s/my-space/log')
  await taskRow(page, 'Backdated Log Rinse drum').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await page.getByLabel('Date', { exact: true }).fill('2025-03-14')
  await page.getByLabel('Done by', { exact: true }).fill('Backdated Log Rigger')
  await page.getByRole('button', { name: 'Save 1 job' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()

  await page.goto('/s/my-space/history')
  await page.getByLabel('Equipment', { exact: true }).selectOption({ label: 'Backdated Log Furler' })
  const rows = page.locator('.history-item')
  await expect(rows.locator('.history-item__date')).toHaveText(['Jan 10', 'Mar 14, 2025'])
  await expect(rows.filter({ hasText: 'Mar 14, 2025' })).toContainText('Backdated Log Rigger')
})

const ONE_OFF_TOOLTIP = 'A one-off repair is not part of your maintenance program (e.g. replacing a broken part). '
  + 'It appears in the history but changes no due date.'

test('the ⓘ next to One-off repair explains it on hover', async ({ page }) => {
  // The ⓘ lives in the full intervention form, which since #324 the History
  // page no longer opens: it is reached from a job's past-work page, where
  // Edit then Change reveals the pickers.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Tooltip Log Furler' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Tooltip Log Rinse drum', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-10' })

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const dialog = page.locator('.dialog')
  await dialog.getByRole('button', { name: 'Change' }).click()
  const icon = dialog.getByText('ⓘ', { exact: true })
  await expect(icon).toBeVisible()

  // style.css draws the tooltip after the icon, hidden until the icon is hovered.
  const tooltip = () => icon.evaluate(el => {
    const after = getComputedStyle(el, '::after')
    return { text: after.content, shown: after.opacity === '1' }
  })
  await expect.poll(tooltip).toEqual({ text: JSON.stringify(ONE_OFF_TOOLTIP), shown: false })
  await icon.hover()
  await expect.poll(tooltip).toEqual({ text: JSON.stringify(ONE_OFF_TOOLTIP), shown: true })
})

test('an exceptional intervention needs its label instead of a task, and leaves the task as due as before', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Exceptional Log Pump' })
  // Never done, no commissioning date: incomplete (#103).
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Exceptional Log Service', months_interval: 12 })

  await page.goto('/s/my-space/history')
  await page.getByRole('link', { name: '+ Log work' }).click()
  await page.waitForURL('/s/my-space/log')
  // Nothing ticked and no one-off repair: Continue asks for a job.
  const continueButton = page.getByRole('button', { name: /^(Tick at least one task|Continue with \d+ jobs?)$/ })
  await expect(continueButton).toBeDisabled()
  await expect(continueButton).toHaveText('Tick at least one task')
  await page.getByLabel('One-off repair', { exact: true }).fill('Exceptional Log Replaced cracked housing')
  await page.getByLabel('On', { exact: true }).selectOption({ label: 'Exceptional Log Pump' })
  await expect(continueButton).toHaveText('Continue with 1 job')
  await continueButton.click()
  await page.getByRole('button', { name: 'Save 1 job' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()

  await page.goto('/s/my-space/history')
  await expect(page.locator('.history-item').filter({ hasText: 'Exceptional Log Replaced cracked housing' }))
    .toContainText('Exceptional Log Pump')

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const row = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Maintenance program', level: 2 }) })
    .locator('.list-row').filter({ hasText: 'Exceptional Log Service' })
  await expect(row).toContainText('May be overdue')
  // The one-off repair logged no job against the task: its page says Never logged.
  await row.click()
  await page.waitForURL(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByRole('heading', { name: 'Never logged' })).toBeVisible()
})

test('an exceptional intervention is listed like a standard one, not marked apart', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Look Alike Bilge' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Look Alike Clean strainer', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })
  await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: eq.id, exceptional_label: 'Look Alike Replaced float switch', date: '2026-02-04',
  })

  await page.goto('/s/my-space/history')
  await page.getByLabel('Equipment', { exact: true }).selectOption({ label: 'Look Alike Bilge' })
  const rows = page.locator('.history-item')
  const standard = rows.filter({ hasText: 'Look Alike Clean strainer' })
  const exceptional = rows.filter({ hasText: 'Look Alike Replaced float switch' })
  await expect(standard).toBeVisible()
  await expect(exceptional).toBeVisible()
  await expect(exceptional).toHaveAttribute('class', (await standard.getAttribute('class'))!)
  await expect(exceptional).not.toContainText(/exceptional/i)
})

test('the date range filter keeps the interventions from its first day to its last, both included', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Date Range Furnace' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Date Range Sweep', months_interval: 1 })
  for (const day of ['2025-09-30', '2025-10-01', '2025-10-31', '2025-11-01']) {
    await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: day })
  }

  await page.goto('/s/my-space/history')
  await page.getByLabel('Equipment', { exact: true }).selectOption({ label: 'Date Range Furnace' })
  const dates = page.locator('.history-item').locator('.history-item__date')
  await expect(dates).toHaveText(['Nov 1, 2025', 'Oct 31, 2025', 'Oct 1, 2025', 'Sep 30, 2025'])

  await page.getByLabel('From', { exact: true }).fill('2025-10-01')
  await expect(dates).toHaveText(['Nov 1, 2025', 'Oct 31, 2025', 'Oct 1, 2025'])
  await page.getByLabel('To', { exact: true }).fill('2025-10-31')
  await expect(dates).toHaveText(['Oct 31, 2025', 'Oct 1, 2025'])
})
