import { apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'
import type { Dialog } from '@playwright/test'

/**
 * Bug: the browser's Back, a reload and a link inside a form left a form with
 * changes without asking. Closing a form with changes asks first
 * (doc/gui/design.md, "Common parts": Form): a link gets "Leave without
 * saving?", Back and reload get the browser's own asking. A form with no
 * change, and a successful save, ask nothing.
 * Issue: #346
 */

/** The browser's own askings, each answered by staying on the page. */
function browserAskings(page: Page) {
  const dialogs: Dialog[] = []
  page.on('dialog', dialog => { dialogs.push(dialog); void dialog.dismiss() })
  return dialogs
}

async function openNewTaskForm(page: Page) {
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  return page.getByRole('dialog', { name: 'New task in the program' })
}

test('Back and reload ask first when a form has changes', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FLG Back Boat' })
  const dialogs = browserAskings(page)

  await page.goto('/s/my-space/equipments')
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const form = await openNewTaskForm(page)
  await form.getByLabel('Name *').fill('FLG Back Task')

  await page.evaluate(() => { history.back() })
  await expect.poll(() => dialogs.length).toBe(1)
  expect(dialogs[0].type()).toBe('beforeunload')
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))
  await expect(form.getByLabel('Name *')).toHaveValue('FLG Back Task')

  await page.evaluate(() => { location.reload() })
  await expect.poll(() => dialogs.length).toBe(2)
  expect(dialogs[1].type()).toBe('beforeunload')
  await expect(form.getByLabel('Name *')).toHaveValue('FLG Back Task')
})

test('a link inside a form with changes asks Leave without saving?', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FLG Link Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'FLG Link Task', months_interval: 12 })
  const dialogs = browserAskings(page)

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Give a date' }).click()
  const form = page.getByRole('dialog', { name: 'FLG Link Task' })
  const lastDone = form.getByLabel('Last done', { exact: true })
  await lastDone.fill('2026-04-24')
  const link = form.getByRole('link', { name: 'Give the date the equipment entered service instead' })
  await link.click()

  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/tasks/${task.id}$`))
  // Escape answers Keep editing, and asks nothing more.
  await page.keyboard.press('Escape')
  await expect(question).toHaveCount(0)
  await expect(lastDone).toHaveValue('2026-04-24')

  // Asked again, Leave goes to the link's page, without a second asking.
  await link.click()
  await question.getByRole('button', { name: 'Leave' }).click()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}/edit#`))
  expect(dialogs).toEqual([])
})

test('a form with no change, a closed form and a successful save ask nothing', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FLG Quiet Boat' })
  const dialogs = browserAskings(page)

  // No change: a reload asks nothing.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  let form = await openNewTaskForm(page)
  await expect(form).toBeVisible()
  await page.reload()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Changes left behind with Leave: the closed form guards nothing.
  form = await openNewTaskForm(page)
  await form.getByLabel('Name *').fill('FLG Dropped Task')
  await form.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('alertdialog', { name: 'Leave without saving?' }).getByRole('button', { name: 'Leave' }).click()
  await page.reload()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))

  // A new task's save opens its page.
  form = await openNewTaskForm(page)
  await form.getByLabel('Name *').fill('FLG Saved Task')
  await form.getByLabel('Every, in months').fill('6')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/tasks\/\d+$/)
  await expect(page.getByRole('heading', { name: 'FLG Saved Task', level: 1 })).toBeVisible()

  // So does a new equipment's.
  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const add = page.getByRole('dialog', { name: 'Add equipment' })
  await add.getByPlaceholder('e.g. Main Engine').fill('FLG Saved Boat')
  await add.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/equipments\/\d+$/)
  await expect(page.getByRole('heading', { name: 'FLG Saved Boat', level: 1 })).toBeVisible()

  expect(dialogs).toEqual([])
})
