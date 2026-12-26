import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import type { Dialog } from '@playwright/test'
import { PNG, day, saveButton, taskRow } from '../log-work-helpers'

/**
 * Bug: photos the user picked were dropped, with no question, when the page
 * was left before they were stored: from Log work's result with photos that
 * could not be added, during an upload of a photo or a document, and by Save
 * on Edit equipment while its photo uploaded. Leaving now asks first, and Save
 * waits for the photo (doc/gui/photos.md, "Leaving before a photo is stored";
 * doc/gui/interventions.md, "The result").
 * Issue: #344
 */

/** The browser's own askings, each answered by staying on the page. */
function browserAskings(page: Page) {
  const dialogs: Dialog[] = []
  page.on('dialog', dialog => { dialogs.push(dialog); void dialog.dismiss() })
  return dialogs
}

/** Holds the uploads to `url` until the returned function is called. */
async function holdUploads(page: Page, url: RegExp) {
  let release: () => void = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(url, async route => {
    if (route.request().method() === 'GET') return route.fallback()
    await gate
    return route.fallback()
  })
  return () => release()
}

const question = (page: Page) => page.getByRole('alertdialog', { name: 'Leave without saving?' })

const png = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG })

async function aTask(page: Page, prefix: string) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: `${prefix} Boat`, commissioned_at: day(0) })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${prefix} Task`, months_interval: 12 })
  return { eq, task }
}

test('Done and Escape on a result with photos missing ask first', async ({ page, expectErrors }) => {
  await aTask(page, 'PNS1')
  const dialogs = browserAskings(page)
  expectErrors(failedRequest(/^\/api\/interventions\/\d+\/files$/, 500))
  await page.route(/\/api\/interventions\/\d+\/files$/, route =>
    route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { error: 'disk full' } }) : route.fallback())

  await page.goto('/s/my-space/log')
  await taskRow(page, 'PNS1 Task').getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue with 1 job' }).click()
  await page.getByLabel('Add photos').setInputFiles([png('pns1-a.png'), png('pns1-b.png')])
  await saveButton(page).click()
  const result = page.getByRole('dialog', { name: '1 job logged' })
  await expect(result.getByText('2 photos could not be added')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(question(page)).toBeVisible()
  // The question takes the keys: Tab stays on its buttons.
  await page.keyboard.press('Tab')
  await expect(question(page).getByRole('button', { name: 'Leave' })).toBeFocused()
  // Escape answers Keep editing: the result stays, with its photos.
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveCount(0)
  await expect(result.getByText('2 photos could not be added')).toBeVisible()
  await expect(page).toHaveURL(/\/s\/my-space\/log$/)

  // A reload gets the browser's own asking.
  await page.evaluate(() => { location.reload() })
  await expect.poll(() => dialogs.length).toBe(1)
  expect(dialogs[0].type()).toBe('beforeunload')

  // Done asks too; Leave goes, without a second asking.
  await result.getByRole('button', { name: 'Done' }).click()
  await question(page).getByRole('button', { name: 'Leave' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/$/)
  expect(dialogs).toHaveLength(1)
})

test('leaving the past-work page while photos upload asks first', async ({ page }) => {
  const { task } = await aTask(page, 'PNS2')
  const job = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: day(0) })
  const dialogs = browserAskings(page)
  const release = await holdUploads(page, /\/api\/interventions\/\d+\/files$/)

  await page.goto(`/s/my-space/history/${job.id}`)
  await page.getByLabel('Add a photo').setInputFiles([1, 2, 3, 4].map(n => png(`pns2-${n}.png`)))
  await expect(page.getByText('Adding 1 of 4...')).toBeVisible()

  await page.getByRole('navigation').getByRole('link', { name: 'History' }).click()
  await expect(question(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/history/${job.id}$`))

  await page.evaluate(() => { location.reload() })
  await expect.poll(() => dialogs.length).toBe(1)
  expect(dialogs[0].type()).toBe('beforeunload')

  // Once they are stored, leaving asks nothing.
  release()
  await expect(page.locator('.photo-grid img')).toHaveCount(4)
  await page.getByRole('navigation').getByRole('link', { name: 'History' }).click()
  await expect(page).toHaveURL(/\/s\/my-space\/history$/)
  expect(dialogs).toHaveLength(1)
})

test('leaving a task page while its photo uploads asks first', async ({ page }) => {
  const { task } = await aTask(page, 'PNS3')
  const release = await holdUploads(page, /\/api\/tasks\/\d+\/files$/)

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByLabel('Add a photo').setInputFiles(png('pns3.png'))
  await expect(page.getByText('Adding...')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'PNS3 Boat' }).first().click()

  await expect(question(page)).toBeVisible()
  await question(page).getByRole('button', { name: 'Keep editing' }).click()
  await expect(page).toHaveURL(new RegExp(`/tasks/${task.id}$`))
  release()
  await expect(page.locator('.photo-grid img')).toHaveCount(1)
  const files = await (await page.request.get(`${API}/tasks/${task.id}/files`)).json()
  expect(files).toHaveLength(1)
})

test('Edit equipment waits for its photo: Save is disabled and leaving asks', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'PNS4 Boat' })
  const release = await holdUploads(page, /\/api\/equipments\/\d+\/photo$/)

  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  await page.getByLabel('Add its photo').setInputFiles(png('pns4.png'))
  await expect(page.getByText('Adding...')).toBeVisible()

  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await page.getByRole('link', { name: 'Cancel' }).click()
  await expect(question(page)).toBeVisible()
  await question(page).getByRole('button', { name: 'Keep editing' }).click()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}/edit$`))

  release()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))
  await expect(page.locator('.equipment-picture img')).toBeVisible()
})

test('leaving the equipment page while its photo uploads asks first', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'PNS5 Boat' })
  const release = await holdUploads(page, /\/api\/equipments\/\d+\/photo$/)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByLabel('Add its photo').setInputFiles(png('pns5.png'))
  await expect(page.getByText('Adding...')).toBeVisible()
  await page.getByRole('link', { name: 'Edit', exact: true }).click()

  await expect(question(page)).toBeVisible()
  await question(page).getByRole('button', { name: 'Keep editing' }).click()
  release()
  await expect(page.locator('.equipment-picture img')).toBeVisible()
})

test('leaving the equipment page while a photo added under its grid uploads asks first (#365)', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'PNS8 Boat' })
  const release = await holdUploads(page, /\/api\/equipments\/\d+\/photos$/)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByLabel('Add a photo').setInputFiles(png('pns8.png'))
  await expect(page.getByText('Adding...')).toBeVisible()
  await page.getByRole('link', { name: 'Edit', exact: true }).click()

  await expect(question(page)).toBeVisible()
  await question(page).getByRole('button', { name: 'Keep editing' }).click()
  release()
  await expect(page.locator('.photo-grid img')).toBeVisible()
})

test('leaving while the chooser\'s new main photo uploads asks first (#365)', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'PNS9 Boat' })
  const up = await page.request.post(`${API}/equipments/${eq.id}/photos`, { multipart: { file: png('pns9-own.png') } })
  expect(up.ok(), await up.text()).toBeTruthy()
  const stop = await page.request.delete(`${API}/equipments/${eq.id}/photo`)
  expect(stop.ok(), await stop.text()).toBeTruthy()
  const release = await holdUploads(page, /\/api\/equipments\/\d+\/photo$/)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'Add its photo' }).click()
  await page.getByLabel('Upload a new one').setInputFiles(png('pns9.png'))
  await expect(page.getByText('Adding...')).toBeVisible()
  const askings = browserAskings(page)
  await page.evaluate(() => { window.location.reload() })
  await expect.poll(() => askings.map(d => d.type())).toEqual(['beforeunload'])

  release()
  await expect(page.locator('.equipment-picture').getByRole('img')).toBeVisible()
})

// The question is asked over the photo viewer too, whose photos link to
// their pages.
test('leaving the equipment page while a document uploads asks first', async ({ page }) => {
  const { eq, task } = await aTask(page, 'PNS6')
  const uploaded = await page.request.post(`${API}/tasks/${task.id}/files`, { multipart: { file: png('pns6.png') } })
  expect(uploaded.status()).toBe(201)
  const release = await holdUploads(page, /\/api\/equipments\/\d+\/files$/)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByLabel('Add a document').setInputFiles({ name: 'pns6-manual.txt', mimeType: 'text/plain', buffer: Buffer.from('manual') })
  await expect(page.getByText(/^Adding( \d+%)?\.\.\.$/)).toBeVisible()

  await page.locator('.photo-grid img').click()
  await page.locator('.photo-viewer').getByRole('link', { name: 'PNS6 Task' }).click()
  await question(page).getByRole('button', { name: 'Keep editing' }).click()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))

  release()
  await expect(page.getByText('pns6-manual.txt')).toBeVisible()
})

test('the question over the photo viewer takes the keys', async ({ page }) => {
  const { eq, task } = await aTask(page, 'PNS7')
  for (const name of ['pns7-a.png', 'pns7-b.png']) {
    const uploaded = await page.request.post(`${API}/tasks/${task.id}/files`, { multipart: { file: png(name) } })
    expect(uploaded.status()).toBe(201)
  }
  const release = await holdUploads(page, /\/api\/equipments\/\d+\/files$/)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByLabel('Add a document').setInputFiles({ name: 'pns7-manual.txt', mimeType: 'text/plain', buffer: Buffer.from('manual') })
  await page.locator('.photo-grid img').first().click()
  const viewer = page.locator('.photo-viewer')
  await expect(viewer.getByText('1 of 2')).toBeVisible()
  await viewer.getByRole('link', { name: 'PNS7 Task' }).click()
  await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused()

  // Tab goes round the question, and the arrows leave the photo behind alone.
  await page.keyboard.press('Tab')
  await expect(question(page).getByRole('button', { name: 'Leave' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(viewer.getByText('1 of 2')).toBeVisible()

  // Escape answers the question alone: the viewer stays, and takes the keys back.
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveCount(0)
  await expect(viewer).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(viewer.getByText('2 of 2')).toBeVisible()
  release()
})
