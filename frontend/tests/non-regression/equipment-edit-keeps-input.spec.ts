import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import type { Dialog } from '@playwright/test'

/**
 * Bug: Edit equipment lost what was typed. After a failed save, clearing the
 * name replaced every field with the error; and Cancel, a link, Back and
 * reload left the changed page without asking (doc/gui/equipments.md, "Flow:
 * Add or edit an equipment").
 * Issue: #348
 */

async function openEdit(page: Page, name: string) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name })
  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  await expect(page.getByPlaceholder('e.g. Main Engine')).toHaveValue(name)
  return eq
}

const question = (page: Page) => page.getByRole('alertdialog', { name: 'Leave without saving?' })

test('after a failed save, clearing the name keeps the form and what was typed', async ({ page, expectErrors }) => {
  const eq = await openEdit(page, 'EK Retype Boat')
  expectErrors(failedRequest(`/api/equipments/${eq.id}`, 500))
  await page.route(`**/api/equipments/${eq.id}`, route =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Failed to save equipment' }) })
      : route.continue())

  const notes = page.getByPlaceholder('Optional notes')
  await notes.fill('Kept notes')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Failed to save equipment')).toBeVisible()

  const name = page.getByPlaceholder('e.g. Main Engine')
  await name.fill('')
  await expect(notes).toHaveValue('Kept notes')
  await name.fill('EK Retyped Boat')
  await expect(name).toHaveValue('EK Retyped Boat')
})

test('Cancel and a link of a changed form ask Leave without saving?', async ({ page }) => {
  const dialogs: Dialog[] = []
  page.on('dialog', dialog => { dialogs.push(dialog); void dialog.dismiss() })
  const eq = await openEdit(page, 'EK Link Boat')
  const notes = page.getByPlaceholder('Optional notes')
  await notes.fill('Not saved yet')

  await page.getByRole('link', { name: 'Cancel' }).click()
  await expect(question(page)).toBeVisible()
  // Escape answers Keep editing.
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}/edit$`))
  await expect(notes).toHaveValue('Not saved yet')

  await page.getByRole('link', { name: 'History' }).click()
  await question(page).getByRole('button', { name: 'Leave' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/history$/)
  expect(dialogs).toEqual([])
})

test('Back and reload of a changed form ask first', async ({ page }) => {
  const dialogs: Dialog[] = []
  page.on('dialog', dialog => { dialogs.push(dialog); void dialog.dismiss() })
  await page.goto('/s/my-space/equipments')
  const eq = await openEdit(page, 'EK Back Boat')
  const notes = page.getByPlaceholder('Optional notes')
  await notes.fill('Not saved yet')

  await page.evaluate(() => { history.back() })
  await expect.poll(() => dialogs.length).toBe(1)
  expect(dialogs[0].type()).toBe('beforeunload')
  await page.evaluate(() => { location.reload() })
  await expect.poll(() => dialogs.length).toBe(2)
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}/edit$`))
  await expect(notes).toHaveValue('Not saved yet')
})

test('an unchanged form and a successful save ask nothing', async ({ page }) => {
  const dialogs: Dialog[] = []
  page.on('dialog', dialog => { dialogs.push(dialog); void dialog.dismiss() })
  const eq = await openEdit(page, 'EK Quiet Boat')
  const notes = page.getByPlaceholder('Optional notes')

  // Typed and taken back: nothing changed.
  await notes.fill('Gone')
  await notes.fill('')
  await page.getByRole('link', { name: 'Cancel' }).click()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))

  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  await notes.fill('Saved notes')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))
  await expect(page.getByRole('heading', { name: 'EK Quiet Boat', level: 1 })).toBeVisible()
  expect(dialogs).toEqual([])
  const saved = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(saved.description).toBe('Saved notes')
})
