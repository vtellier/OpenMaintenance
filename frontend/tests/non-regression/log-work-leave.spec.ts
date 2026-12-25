import { apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'
import type { Dialog } from '@playwright/test'

/**
 * Flow, not a bug: leaving the Log work page with something filled in asks
 * first (doc/gui/interventions.md, "Saving": "Leaving with something filled
 * in asks first: \"Leave without saving?\""). A navigation link gets the
 * question; Back, reload and a closed tab get the browser's own asking,
 * which no page can replace. A save, a photo retry or an undo running counts
 * as filled in, and the result dialog open — the jobs saved — asks nothing.
 * Issue: #323
 */

/** The local today plus offset days, as a date field reads it. */
function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

/** The row of a task to tick on step 1, by its name. */
function taskRow(page: Page, name: string) {
  return page.locator('.log-work__task').filter({ hasText: name })
}

/** The navigation the viewport shows: the top bar, or the bottom tabs. */
function appNav(page: Page) {
  return page.locator('.navbar-desktop').or(page.locator('.navbar-mobile')).filter({ visible: true })
}

/** The Save button, whatever its count says. */
function saveButton(page: Page) {
  return page.getByRole('button', { name: /^Save \d+ jobs?$/ })
}

test('a navigation link asks Leave without saving? when something is filled in', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWL1 Boat', commissioned_at: day(0) })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWL1 Wash', months_interval: 12 })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWL1 Wash').getByRole('checkbox').check()

  // The question, and Keep editing stays with the tick.
  await appNav(page).getByRole('link', { name: 'History' }).click()
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await expect(page).toHaveURL(/\/s\/my-space\/log$/)
  await question.getByRole('button', { name: 'Keep editing' }).click()
  await expect(question).toHaveCount(0)
  await expect(taskRow(page, 'LWL1 Wash').getByRole('checkbox')).toBeChecked()

  // Asked again, Leave goes to the link's page.
  await appNav(page).getByRole('link', { name: 'History' }).click()
  await question.getByRole('button', { name: 'Leave' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/history$/)
})

test('leaving with nothing filled in asks nothing', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWL2 Boat', commissioned_at: day(0) })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWL2 Wash', months_interval: 12 })

  const dialogs: Dialog[] = []
  page.on('dialog', dialog => { dialogs.push(dialog); void dialog.dismiss() })

  await page.goto('/s/my-space/log')
  await page.reload()
  await expect(page).toHaveURL(/\/s\/my-space\/log$/)
  await appNav(page).getByRole('link', { name: 'History' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/history$/)
  expect(dialogs).toEqual([])
})

test('reload and Back get the browser\'s asking when something is filled in', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWL3 Boat', commissioned_at: day(0) })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWL3 Wash', months_interval: 12 })

  await page.goto('/s/my-space/')
  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWL3 Wash').getByRole('checkbox').check()

  const dialogs: Dialog[] = []
  page.on('dialog', dialog => { dialogs.push(dialog) })

  // Reload: the browser asks, and leaving for real drops the tick. The
  // navigation is not awaited before the dialog is handled: the renderer
  // waits behind the browser's own prompt.
  const reloading = page.reload().catch(() => {})
  await expect.poll(() => dialogs.length).toBe(1)
  expect(dialogs[0].type()).toBe('beforeunload')
  await dialogs[0].accept()
  await reloading
  await expect(page).toHaveURL(/\/s\/my-space\/log$/)
  await expect(taskRow(page, 'LWL3 Wash').getByRole('checkbox')).not.toBeChecked()

  // Back asks too, and leaving for real goes back.
  await taskRow(page, 'LWL3 Wash').getByRole('checkbox').check()
  const back = page.goBack().catch(() => {})
  await expect.poll(() => dialogs.length).toBe(2)
  expect(dialogs[1].type()).toBe('beforeunload')
  await dialogs[1].accept()
  await back
  await expect(page).toHaveURL(/\/s\/my-space\/$/)
})

test('the guard also covers a save running, and Done leaves freely once the jobs are saved', async ({ page }) => {
  const boat = await apiPost(page, '/spaces/my-space/equipments', { name: 'LWL4 Boat', commissioned_at: day(0) })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: boat.id, name: 'LWL4 Wash', months_interval: 12 })

  // A save held back, to try to leave while it runs.
  let releaseSave: () => void = () => {}
  const saveGate = new Promise<void>(resolve => { releaseSave = resolve })
  let holdSave = true
  await page.route(/\/api\/spaces\/my-space\/interventions\/batch$/, async route => {
    if (holdSave) {
      holdSave = false
      await saveGate
    }
    return route.fallback()
  })

  await page.goto('/s/my-space/log')
  await taskRow(page, 'LWL4 Wash').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await saveButton(page).click()

  // Leaving while the save runs asks first.
  await expect(page.getByRole('button', { name: 'Saving...' })).toBeVisible()
  await appNav(page).getByRole('link', { name: 'History' }).click()
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Keep editing' }).click()
  await expect(question).toHaveCount(0)

  // The save ends: the result shows, and Done leaves without asking.
  releaseSave()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/$/)
})
