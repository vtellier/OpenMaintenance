import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: Set aside on the task page — the form, the note with
 * Bring back and Change, and Undo (doc/gui/tasks.md, "Set aside" and "Task
 * page"; doc/data-model.md, "Set aside"). The Can't do yet page is below.
 * Issue: #321
 */

/** The local today plus offset days, as the app's today parameter reads it. */
function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

/** An equipment with one monthly task, in service. */
async function makeTask(page: Page, equipmentName: string, taskName: string) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: equipmentName })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: taskName, months_interval: 12 })
  return { eq, task }
}

/** Sets a task aside through the API, as the form would. */
async function setAsideViaApi(page: Page, taskId: number, input: Record<string, unknown>) {
  const res = await page.request.put(`${API}/tasks/${taskId}/set-aside?today=${day(0)}`, { data: input })
  expect(res.ok(), `PUT set-aside: ${await res.text()}`).toBeTruthy()
}

test('Set aside on the task page shows the note, and Undo takes it back', async ({ page }) => {
  const { task } = await makeTask(page, 'SA Form Boat', 'SA Life raft service')
  await page.goto(`/s/my-space/tasks/${task.id}`)

  await page.getByRole('main').getByRole('button', { name: 'Set aside' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Set aside' })).toBeVisible()
  await expect(dialog).toContainText('SA Life raft service leaves “Do next” and moves to “Can\'t do yet”.')
  await expect(dialog.getByText('What does it need first?')).toBeVisible()
  await expect(dialog.getByRole('radio', { name: 'A professional' })).toBeChecked()
  await expect(dialog.getByRole('radio', { name: 'A part' })).toBeVisible()
  await expect(dialog.getByRole('radio', { name: 'The right moment' })).toBeVisible()
  await expect(dialog.getByRole('radio', { name: 'Something else' })).toBeVisible()
  await dialog.getByLabel('Who or what').fill('Rigger')
  await dialog.getByLabel('Bring it back on').fill(day(60))
  await expect(dialog).toContainText('Without a date, it stays there until you bring it back.')
  await dialog.getByRole('button', { name: 'Save' }).click()

  // The note, without a reload: the address has not moved, and Set aside is gone.
  await expect(page).toHaveURL(`/s/my-space/tasks/${task.id}`)
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText("Can't do yet: needs a professional")).toBeVisible()
  await expect(page.getByText(/^Rigger, back on \d{1,2} [A-Z][a-z]{2}/)).toBeVisible()
  await expect(page.getByRole('main').getByRole('button', { name: 'Set aside' })).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: 'Bring back' })).toBeVisible()
  await expect(page.getByRole('main').getByRole('button', { name: 'Change' })).toBeVisible()

  // The message says what happened, with Undo.
  const message = page.getByRole('status')
  await expect(message).toContainText('Set aside.')
  await message.getByRole('button', { name: 'Undo' }).click()

  await expect(page.getByText("Can't do yet: needs a professional")).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: 'Set aside' })).toBeVisible()
})

test('Bring back on the note acts at once, and Undo puts the set-aside back', async ({ page }) => {
  const { task } = await makeTask(page, 'SA Back Boat', 'SA Antifouling')
  await setAsideViaApi(page, task.id, { reason: 'moment', note: 'Spring haul-out', until: day(90) })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByText("Can't do yet: needs the right moment")).toBeVisible()
  await expect(page.getByText(/^Spring haul-out, back on \d{1,2} [A-Z][a-z]{2}/)).toBeVisible()

  await page.getByRole('main').getByRole('button', { name: 'Bring back' }).click()

  // At once, without a reload.
  await expect(page).toHaveURL(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByText("Can't do yet: needs the right moment")).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: 'Set aside' })).toBeVisible()
  const message = page.getByRole('status')
  await expect(message).toContainText('Back with your other tasks.')

  // Undo sends the four values back as they were.
  await message.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText("Can't do yet: needs the right moment")).toBeVisible()
  await expect(page.getByText(/^Spring haul-out, back on \d{1,2} [A-Z][a-z]{2}/)).toBeVisible()
})

test('Change opens the form prefilled, and saving moves the note', async ({ page }) => {
  const { task } = await makeTask(page, 'SA Change Boat', 'SA Windlass service')
  await setAsideViaApi(page, task.id, { reason: 'part', note: 'Foot switch', until: day(30) })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Change' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Set aside' })).toBeVisible()
  await expect(dialog.getByRole('radio', { name: 'A part' })).toBeChecked()
  await expect(dialog.getByLabel('Who or what')).toHaveValue('Foot switch')
  await expect(dialog.getByLabel('Bring it back on')).toHaveValue(day(30))

  await dialog.getByRole('radio', { name: 'Something else' }).check()
  await dialog.getByLabel('Who or what').fill('Ordered, arriving Friday')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByText("Can't do yet: needs something else")).toBeVisible()
  await expect(page.getByText(/^Ordered, arriving Friday, back on \d{1,2} [A-Z][a-z]{2}/)).toBeVisible()
})

test('Something else needs who or what before the form saves', async ({ page }) => {
  const { task } = await makeTask(page, 'SA Other Boat', 'SA Gas inspection')
  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Set aside' }).click()

  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: 'Something else' }).check()
  await expect(dialog.getByText('Say what the task needs')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()

  await dialog.getByLabel('Who or what').fill('Gas engineer')
  await expect(dialog.getByText('Say what the task needs')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled()
})

test('a task of an out-of-service equipment has no Set aside, and Log work stays', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'SA Old Boat', decommissioned_at: day(-1) })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'SA Hull check', months_interval: 12 })

  await page.goto(`/s/my-space/tasks/${task.id}`)

  await expect(page.getByRole('main').getByRole('button', { name: 'Set aside' })).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: 'Log work' })).toBeVisible()
})
