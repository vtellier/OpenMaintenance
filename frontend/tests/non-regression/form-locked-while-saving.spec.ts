import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Bug: a form could be edited and closed while it saved — text typed after
 * Save was lost, and "Leave without saving?" answered with Leave did not stop
 * the save. While a form saves, its fields are locked and Cancel, Escape and a
 * click outside do nothing (doc/gui/design.md, "Common parts": Form).
 * Issue: #345
 */

/** Holds the first request to `url` until `release` is called; `status` refuses it then. */
async function holdSave(page: Page, url: RegExp, method: string) {
  let release: (refused?: boolean) => void = () => {}
  const gate = new Promise<boolean | undefined>(resolve => { release = resolve })
  let held = false
  await page.route(url, async route => {
    if (held || route.request().method() !== method) return route.fallback()
    held = true
    if (await gate) return route.fulfill({ status: 400, json: { error: 'Refused for the test' } })
    return route.fallback()
  })
  return release
}

test('what is typed after Save is not taken, so nothing is lost', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FLS Past Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'FLS Past Service', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })
  const release = await holdSave(page, new RegExp(`/api/interventions/${inv.id}$`), 'PUT')

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit this job' })
  const comment = dialog.getByPlaceholder('Optional notes')
  await comment.fill('FLS before Save')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('button', { name: 'Saving...' })).toBeVisible()

  // Typing on: the field takes nothing while the save runs.
  await comment.focus()
  await page.keyboard.type(' and after')
  await expect(comment).toHaveValue('FLS before Save')

  release()
  await expect(dialog).toHaveCount(0)
  const saved = await (await page.request.get(`${API}/interventions/${inv.id}`)).json()
  expect(saved.comments).toBe('FLS before Save')
})

test('a form that saves cannot be closed, and is usable again after a refusal', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FLS Task Boat' })
  expectErrors(failedRequest('/api/spaces/my-space/tasks', 400))
  const release = await holdSave(page, /\/api\/spaces\/my-space\/tasks(\?|$)/, 'POST')

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New task in the program' })
  const name = dialog.getByLabel('Name *')
  await name.fill('FLS Task')
  await dialog.getByLabel('Every, in months').fill('6')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('button', { name: 'Saving...' })).toBeVisible()

  // Cancel, Escape and a click outside do nothing.
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(question).toHaveCount(0)
  await page.locator('.dialog-overlay').click({ position: { x: 4, y: 4 } })
  await expect(question).toHaveCount(0)
  await expect(dialog).toBeVisible()

  // Refused: everything is usable again, with what was typed.
  release(true)
  await expect(dialog.getByText('Failed to add task')).toBeVisible()
  await expect(name).toHaveValue('FLS Task')
  await name.fill('FLS Task renamed')
  await expect(name).toHaveValue('FLS Task renamed')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(question).toBeVisible()
})

test('a leave question open when a save starts closes', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FLS Question Boat' })
  const release = await holdSave(page, /\/api\/spaces\/my-space\/tasks(\?|$)/, 'POST')

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New task in the program' })
  await dialog.getByLabel('Name *').fill('FLS Question Task')
  await dialog.getByLabel('Every, in months').fill('6')
  await page.keyboard.press('Escape')
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()

  // The question covers Save: the click is sent to the button itself.
  await dialog.getByRole('button', { name: 'Save' }).dispatchEvent('click')
  await expect(dialog.getByRole('button', { name: 'Saving...' })).toBeVisible()
  await expect(question).toHaveCount(0)

  release()
  await expect(page).toHaveURL(/\/s\/my-space\/tasks\/\d+$/)
})

// Edit equipment is a page, not a dialog: it locks the same way, its photo's
// controls and its Cancel included.
test('Edit equipment takes nothing while it saves, so nothing is lost', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FLS Edit Boat' })
  const release = await holdSave(page, new RegExp(`/api/equipments/${eq.id}$`), 'PUT')

  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  const notes = page.getByPlaceholder('Optional notes')
  await notes.fill('FLS before Save')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Saving...')).toBeVisible()

  await expect(page.getByLabel('Add its photo')).toBeDisabled()
  await notes.focus()
  await page.keyboard.type(' and after')
  await expect(notes).toHaveValue('FLS before Save')
  // The mouse itself, as the link takes no click while the save runs.
  const cancel = await page.getByText('Cancel', { exact: true }).boundingBox()
  await page.mouse.click(cancel!.x + cancel!.width / 2, cancel!.y + cancel!.height / 2)
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}/edit$`))

  release()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))
  const saved = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(saved.description).toBe('FLS before Save')
})

// Something else on the page can ask before the new task's page opens, here a
// document uploading: staying must not leave the form locked on Saving...
test('a saved form closes even when the user then stays on the page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FLS Stay Boat' })
  let upload: () => void = () => {}
  const gate = new Promise<void>(resolve => { upload = resolve })
  await page.route(`**/api/equipments/${eq.id}/files`, async route => {
    if (route.request().method() === 'POST') await gate
    return route.fallback()
  })
  const askings: string[] = []
  page.on('dialog', dialog => {
    askings.push(dialog.type())
    void dialog.dismiss()
  })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByLabel('Add a document').setInputFiles({ name: 'fls-manual.txt', mimeType: 'text/plain', buffer: Buffer.from('manual') })
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New task in the program' })
  await dialog.getByLabel('Name *').fill('FLS Stay Task')
  await dialog.getByLabel('Every, in months').fill('6')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect.poll(() => askings).toEqual(['beforeunload'])
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))
  await expect(page.getByRole('link', { name: /FLS Stay Task/ })).toBeVisible()

  upload()
  await expect(page.getByText('fls-manual.txt')).toBeVisible()
})
