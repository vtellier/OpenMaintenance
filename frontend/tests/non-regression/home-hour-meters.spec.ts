import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { scopeLists, type StaleReading } from '../home-helpers'

/**
 * Flow, not a bug: the reminder of Home's Hour meters block and its one form
 * for all the meters (doc/gui/dashboard.md, "Hour meters") — the line at the
 * top of the section with Read it / Read them, a secondary button, Update
 * beside the title when nothing is due, the Read the hour meters form (one
 * field per meter prefilled with the current reading, each reading saved on
 * its own, a refused one kept open with its reason, an emptied field not
 * saved), and the message with "N more overdue." when the new readings made
 * tasks overdue. Issue: #355, slice 3. Replaces the #325 slice-2 spec of
 * this file, whose reminder block the rows of #355 slice 2 replaced.
 *
 * The run shares one database, wiped once per run, so the lists the page
 * loads are scoped to each test's own equipments, and each test deletes its
 * equipments when done: what it leaves would otherwise fold another spec's
 * row away behind See N more, or hold one of Do next's three card slots. A
 * reading is shown older than it is by rewriting hours_updated_at in the
 * list answer, as long as it is the stored one: a reading saved through the
 * form passes through.
 */

/** A reading shown `days` old, as long as it is still the stored one. */
function staleReading(eq: { id: number; hours_updated_at: string }, days: number): StaleReading {
  return { id: eq.id, updatedAt: eq.hours_updated_at, shownAs: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString() }
}

/** Deletes the test's equipments, tasks and interventions with them. */
async function deleteEquipments(page: Page, ids: number[]) {
  for (const id of ids) {
    const res = await page.request.delete(`${API}/equipments/${id}`)
    expect(res.ok(), `DELETE /equipments/${id}: ${await res.text()}`).toBeTruthy()
  }
}

test('the reminder line counts the meters due, and Read them opens one form for all of them, the rows not unfolded included', async ({ page }) => {
  // Five meters due: one with no reading yet, then the oldest readings. Only
  // the engine has a task with hours left, so only its row shows a bar.
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Rem Engine', tracks_hours: true, hours: 40 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'HM Rem Oil', hours_interval: 100 })
  const tender = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Rem Tender', tracks_hours: true })
  const winch = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Rem Winch', tracks_hours: true, hours: 10 })
  const pump = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Rem Pump', tracks_hours: true, hours: 5 })
  const anchor = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Rem Anchor', tracks_hours: true, hours: 7 })
  await scopeLists(page, [engine.id, tender.id, winch.id, pump.id, anchor.id], [
    staleReading(engine, 12), staleReading(winch, 30), staleReading(pump, 20), staleReading(anchor, 10),
  ])

  await page.goto('/')
  const block = page.locator('.hour-meters')
  const reminder = block.locator('.hour-meters__reminder')
  // One of them shows hours left (the engine's bar): the second sentence stays.
  await expect(reminder).toContainText('5 are due for a reading. If they have run since, fewer hours are left than shown.')
  // The first three rows show, the rest folded: the form still holds all five.
  await expect(block.locator('.hour-meters__row')).toHaveCount(3)
  await expect(block.getByRole('button', { name: 'See 2 more' })).toBeVisible()

  // The button system's fully round shape, not the old square .btn (doc/gui/design.md, "Common parts").
  const readThem = reminder.getByRole('button', { name: 'Read them' })
  expect(await readThem.evaluate(el => getComputedStyle(el).borderRadius)).toBe('999px')
  await readThem.click()

  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await expect(dialog).toContainText('Leave the number as it is when it has not run since.')
  // Every meter due, the folded ones included: no reading yet first, then the oldest reading.
  expect(await dialog.locator('.form-field__label').allTextContents()).toEqual([
    'HM Rem Tender, no reading yet',
    'HM Rem Winch, read 30 days ago',
    'HM Rem Pump, read 20 days ago',
    'HM Rem Engine, read 12 days ago',
    'HM Rem Anchor, read 10 days ago',
  ])
  // Prefilled with the current reading, never the total hours; empty where there is none yet.
  const engineField = dialog.getByLabel('HM Rem Engine, read 12 days ago')
  await expect(engineField).toHaveValue('40')
  await expect(engineField).toHaveAttribute('min', '40')
  await expect(dialog.getByLabel('HM Rem Tender, no reading yet')).toHaveValue('')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)

  await deleteEquipments(page, [engine.id, tender.id, winch.id, pump.id, anchor.id])
})

test('one meter due reads in the singular, drops the second sentence without hours left shown, and saving leaves the line', async ({ page }) => {
  // No task: the row has no bar, so no hours left are shown.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Solo Engine', tracks_hours: true, hours: 100 })
  await scopeLists(page, [eq.id], [staleReading(eq, 10)])

  await page.goto('/')
  const block = page.locator('.hour-meters')
  const reminder = block.locator('.hour-meters__reminder')
  await expect(reminder).toContainText('HM Solo Engine is due for a reading.')
  await expect(reminder).not.toContainText('If it has run since')

  await reminder.getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await expect(dialog.getByLabel('HM Solo Engine, read 10 days ago')).toHaveValue('100')
  // Saving the same number confirms it: the reminder goes away for a week.
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  // The block stays with its rows; the line goes away and Update takes its place.
  await expect(block.locator('.hour-meters__reminder')).toHaveCount(0)
  await expect(block.getByRole('button', { name: 'Update' })).toBeVisible()
  await expect(block.locator('.hour-meters__row')).toHaveCount(1)

  const after = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(after.hours).toBe(100)
  expect(new Date(after.hours_updated_at).getTime()).toBeGreaterThan(new Date(eq.hours_updated_at).getTime())

  await deleteEquipments(page, [eq.id])
})

test('nothing due: no reminder line, and Update beside the title opens the form for every equipment of the section', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Upd Engine', tracks_hours: true, hours: 40 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'HM Upd Oil', hours_interval: 100 })
  const pump = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Upd Pump', tracks_hours: true, hours: 90 })
  await scopeLists(page, [engine.id, pump.id])

  await page.goto('/')
  const block = page.locator('.hour-meters')
  await expect(block.getByRole('heading', { name: 'Hour meters' })).toBeVisible()
  await expect(block.locator('.hour-meters__reminder')).toHaveCount(0)

  await block.getByRole('button', { name: 'Update' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  // Every equipment of the section, in the rows' order: the fewest hours left first.
  expect(await dialog.locator('.form-field__label').allTextContents()).toEqual([
    'HM Upd Engine, read today',
    'HM Upd Pump, read today',
  ])
  await expect(dialog.getByLabel('HM Upd Engine, read today')).toHaveValue('40')
  await dialog.getByLabel('HM Upd Pump, read today').fill('95')
  // Save confirms every field that holds a number, changed or not.
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meters updated.')).toBeVisible()

  const afterEngine = await (await page.request.get(`${API}/equipments/${engine.id}`)).json()
  const afterPump = await (await page.request.get(`${API}/equipments/${pump.id}`)).json()
  expect(afterPump.hours).toBe(95)
  expect(new Date(afterEngine.hours_updated_at).getTime()).toBeGreaterThan(new Date(engine.hours_updated_at).getTime())
  expect(new Date(afterPump.hours_updated_at).getTime()).toBeGreaterThan(new Date(pump.hours_updated_at).getTime())

  await deleteEquipments(page, [engine.id, pump.id])
})

test('a meter due for a reading shows the reminder line and no Update beside the title', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Due Engine', tracks_hours: true, hours: 100 })
  await scopeLists(page, [eq.id], [staleReading(eq, 12)])

  await page.goto('/')
  const block = page.locator('.hour-meters')
  await expect(block.locator('.hour-meters__reminder')).toContainText('HM Due Engine is due for a reading.')
  await expect(block.getByRole('button', { name: 'Read it' })).toBeVisible()
  // Update belongs to the nothing-due state only: while a reading is due, it is absent.
  await expect(block.getByRole('button', { name: 'Update' })).toHaveCount(0)

  await deleteEquipments(page, [eq.id])
})

test('the message says how many more tasks are overdue when the new readings made them overdue', async ({ page }) => {
  // 60, 80 and 160 h left: raising the reading to 150 h makes the first two overdue.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Over Engine', tracks_hours: true, hours: 40 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'HM Over Oil', hours_interval: 100 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'HM Over Filter', hours_interval: 120 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'HM Over Belts', hours_interval: 200 })
  await scopeLists(page, [eq.id], [staleReading(eq, 12)])

  await page.goto('/')
  await page.locator('.hour-meters__reminder').getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await dialog.getByLabel('HM Over Engine, read 12 days ago').fill('150')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)

  // They are now in Do next, higher on the page.
  await expect(page.getByText('Hour meter updated. 2 more overdue.')).toBeVisible()
  const doNext = page.locator('.do-next')
  await expect(doNext).toContainText('HM Over Oil')
  await expect(doNext).toContainText('HM Over Filter')
  await expect(doNext).not.toContainText('HM Over Belts')
  // The row counts them too, under the bar of the task still to come.
  const row = page.locator('.hour-meters__row').filter({ hasText: 'HM Over Engine' })
  await expect(row).toContainText('2 overdue by hours, in Do next')
  await expect(row).toContainText('HM Over Belts')

  await deleteEquipments(page, [eq.id])
})

test('a no-reading equipment whose task needs the reading is covered by the block above, not the reminder', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Covered Engine', tracks_hours: true })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'HM Covered Impeller', hours_interval: 100 })
  const tender = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Free Tender', tracks_hours: true })
  await scopeLists(page, [engine.id, tender.id])

  await page.goto('/')
  // The task that needs the reading is in the Tasks that may be overdue block.
  const above = page.locator('.may-be-overdue')
  await expect(above.getByRole('link', { name: 'HM Covered Impeller' })).toBeVisible()
  await expect(above.getByRole('button', { name: 'Give the reading' })).toBeVisible()
  // The reminder holds only the equipment no task needs the reading for.
  const reminder = page.locator('.hour-meters__reminder')
  await expect(reminder).toContainText('HM Free Tender is due for a reading.')
  await expect(reminder).not.toContainText('HM Covered Engine')

  // Its form leaves the no-reading field empty, and it may stay empty.
  await reminder.getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  expect(await dialog.locator('.form-field__label').allTextContents()).toEqual(['HM Free Tender, no reading yet'])
  const field = dialog.getByLabel('HM Free Tender, no reading yet')
  await expect(field).toHaveValue('')
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await field.fill('40')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  await expect(page.locator('.hour-meters__reminder')).toHaveCount(0)
  expect((await (await page.request.get(`${API}/equipments/${tender.id}`)).json()).hours).toBe(40)

  await deleteEquipments(page, [engine.id, tender.id])
})

test('one form saves every meter on its own: a refused reading keeps the form open with its reason, the others are saved', async ({ page, expectErrors }) => {
  const alpha = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Multi Alpha', tracks_hours: true, hours: 100 })
  const beta = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Multi Beta', tracks_hours: true, hours: 50 })
  await scopeLists(page, [alpha.id, beta.id], [staleReading(alpha, 12), staleReading(beta, 12)])

  await page.goto('/')
  await page.locator('.hour-meters__reminder').getByRole('button', { name: 'Read them' }).click()

  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  const alphaField = dialog.getByLabel('HM Multi Alpha, read 12 days ago')
  const betaField = dialog.getByLabel('HM Multi Beta, read 12 days ago')
  await expect(alphaField).toHaveValue('100')
  await expect(betaField).toHaveValue('50')

  // Alpha's reading moves on elsewhere while the form is open: the 150 typed
  // is now lower than the current reading, and the server refuses it. A typed
  // reading is saved as typed; one left as prefilled is read again first
  // (reading-changed-elsewhere.spec.ts).
  await page.request.put(`${API}/equipments/${alpha.id}/hours`, { data: { hours: 200 } })
  expectErrors(failedRequest(`/api/equipments/${alpha.id}/hours`, 400))
  await alphaField.fill('150')
  await betaField.fill('60')
  await dialog.getByRole('button', { name: 'Save' }).click()

  // The refused reading keeps the form open with the server's reason beside
  // its field; the other is saved, and its field cleared.
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.form-field').filter({ hasText: 'HM Multi Alpha' }).locator('.flash--error'))
    .toHaveText('hours cannot be lower than the current reading (200 h)')
  await expect(alphaField).toHaveValue('150')
  await expect(betaField).toHaveValue('')
  await expect(page.getByText('Hour meter updated.')).toHaveCount(0)

  // Giving Alpha a valid reading saves it too: the message counts both.
  await alphaField.fill('210')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meters updated.')).toBeVisible()
  await expect(page.locator('.hour-meters__reminder')).toHaveCount(0)
  expect((await (await page.request.get(`${API}/equipments/${alpha.id}`)).json()).hours).toBe(210)
  expect((await (await page.request.get(`${API}/equipments/${beta.id}`)).json()).hours).toBe(60)

  await deleteEquipments(page, [alpha.id, beta.id])
})

test('an emptied field is not saved, and its equipment stays due', async ({ page }) => {
  const alpha = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Keep Alpha', tracks_hours: true, hours: 100 })
  const beta = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Keep Beta', tracks_hours: true, hours: 50 })
  await scopeLists(page, [alpha.id, beta.id], [staleReading(alpha, 12), staleReading(beta, 12)])

  await page.goto('/')
  await page.locator('.hour-meters__reminder').getByRole('button', { name: 'Read them' }).click()

  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await dialog.getByLabel('HM Keep Beta, read 12 days ago').fill('')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()

  // Alpha's confirmed reading leaves the reminder; Beta's emptied field saved
  // nothing, so its equipment stays due.
  const reminder = page.locator('.hour-meters__reminder')
  await expect(reminder).toContainText('HM Keep Beta is due for a reading.')
  await expect(reminder).not.toContainText('HM Keep Alpha')
  const after = await (await page.request.get(`${API}/equipments/${beta.id}`)).json()
  expect(after.hours).toBe(50)
  expect(after.hours_updated_at).toBe(beta.hours_updated_at)

  await deleteEquipments(page, [alpha.id, beta.id])
})

test('Escape after typing asks Leave without saving?, and Leave closes without saving', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Escape Engine', tracks_hours: true, hours: 100 })
  await scopeLists(page, [eq.id], [staleReading(eq, 12)])

  await page.goto('/')
  await page.locator('.hour-meters__reminder').getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await dialog.getByLabel('HM Escape Engine, read 12 days ago').fill('150')

  // Escape asks first, as the app's other forms do (doc/gui/design.md, "Common parts").
  await page.keyboard.press('Escape')
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Leave' }).click()
  await expect(dialog).toHaveCount(0)

  // Nothing was saved: the reading is untouched and the meter stays due.
  const after = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(after.hours).toBe(100)
  await expect(page.locator('.hour-meters__reminder')).toContainText('HM Escape Engine')

  await deleteEquipments(page, [eq.id])
})

test('Cancel after a partly refused save says what was saved and reloads Home', async ({ page, expectErrors }) => {
  const alpha = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Cancel Alpha', tracks_hours: true, hours: 100 })
  const beta = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Cancel Beta', tracks_hours: true, hours: 50 })
  await scopeLists(page, [alpha.id, beta.id], [staleReading(alpha, 12), staleReading(beta, 12)])

  // Alpha's reading is refused by the server; Beta's goes through.
  expectErrors(failedRequest(`/api/equipments/${alpha.id}/hours`, 400))
  await page.route(`**/api/equipments/${alpha.id}/hours`, route =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'hours cannot be lower than the current reading (200 h)' }) })
      : route.continue())

  await page.goto('/')
  await page.locator('.hour-meters__reminder').getByRole('button', { name: 'Read them' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await dialog.getByLabel('HM Cancel Beta, read 12 days ago').fill('60')
  await dialog.getByRole('button', { name: 'Save' }).click()

  // The refused reading keeps the form open with its reason; the other is saved.
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.form-field').filter({ hasText: 'HM Cancel Alpha' }).locator('.flash--error'))
    .toHaveText('hours cannot be lower than the current reading (200 h)')

  // The refused reading is not saved: closing asks first (#347). Leave closes
  // the form, says what was saved, and reloads Home: the saved reading left
  // the reminder, the refused one keeps its equipment there.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('alertdialog', { name: 'Leave without saving?' }).getByRole('button', { name: 'Leave' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  const reminder = page.locator('.hour-meters__reminder')
  await expect(reminder).toContainText('HM Cancel Alpha is due for a reading.')
  await expect(reminder).not.toContainText('HM Cancel Beta')
  expect((await (await page.request.get(`${API}/equipments/${beta.id}`)).json()).hours).toBe(60)
  expect((await (await page.request.get(`${API}/equipments/${alpha.id}`)).json()).hours).toBe(100)

  await deleteEquipments(page, [alpha.id, beta.id])
})

test('a second Save clears the previous refusal while the save runs, not when it answers', async ({ page, expectErrors }) => {
  const alpha = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Clear Alpha', tracks_hours: true, hours: 100 })
  const beta = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Clear Beta', tracks_hours: true, hours: 50 })
  await scopeLists(page, [alpha.id, beta.id], [staleReading(alpha, 12), staleReading(beta, 12)])

  await page.goto('/')
  await page.locator('.hour-meters__reminder').getByRole('button', { name: 'Read them' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  const alphaField = dialog.getByLabel('HM Clear Alpha, read 12 days ago')

  // Alpha's reading moves on elsewhere while the form is open: the 150 typed
  // is now lower than the current reading, and the server refuses it.
  await page.request.put(`${API}/equipments/${alpha.id}/hours`, { data: { hours: 200 } })
  expectErrors(failedRequest(`/api/equipments/${alpha.id}/hours`, 400))
  await alphaField.fill('150')
  await dialog.getByLabel('HM Clear Beta, read 12 days ago').fill('60')
  await dialog.getByRole('button', { name: 'Save' }).click()
  const reason = dialog.locator('.form-field').filter({ hasText: 'HM Clear Alpha' }).locator('.flash--error')
  await expect(reason).toHaveText('hours cannot be lower than the current reading (200 h)')

  // The next save is held at the server: the previous refusal clears when
  // Save is clicked, not when the answer arrives.
  let release: () => void = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(`**/api/equipments/${alpha.id}/hours`, async route => {
    if (route.request().method() === 'PUT') await gate
    return route.continue()
  })
  await alphaField.fill('210')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(reason).toHaveCount(0)
  release()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meters updated.')).toBeVisible()
  // Both meters are read now: the line goes away, on the reloaded data.
  await expect(page.locator('.hour-meters__reminder')).toHaveCount(0)
  await expect(page.locator('.hour-meters').getByRole('button', { name: 'Update' })).toBeVisible()

  await deleteEquipments(page, [alpha.id, beta.id])
})
