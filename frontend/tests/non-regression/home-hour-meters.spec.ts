import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: Home's Hour meters block and its one form for all the
 * meters (doc/gui/dashboard.md, "Hour meters") — the equipments due for a
 * reading, oldest first, a no-reading one before them unless the block above
 * covers it, and the Read the hour meters form, each reading saved on its own.
 * Issue: #325, slice 2.
 *
 * The run shares one database, wiped once per run, so the lists the page
 * loads are scoped to each test's own equipments. A reading is shown older
 * than it is by rewriting hours_updated_at in the list answer, as long as it
 * is the stored one: a reading saved through the form passes through.
 */

interface StaleReading {
  id: number
  /** The stored hours_updated_at, which the rewrite replaces while it is still the stored one. */
  updatedAt: string
  shownAs: string
}

/**
 * Answers the equipment and task lists with only the given equipments' own
 * data, read through to the real API, optionally showing some readings older
 * than they are.
 */
async function scopeLists(page: Page, equipmentIds: number[], stale: StaleReading[] = []) {
  await page.route(/\/api\/spaces\/[^/]+\/(equipments|tasks)(\?.*)?$/, async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    const list = await response.json()
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/equipments')) {
      const scoped = list.filter((e: { id: number }) => equipmentIds.includes(e.id))
      for (const e of scoped) {
        const s = stale.find(x => x.id === e.id)
        if (s != null && e.hours_updated_at === s.updatedAt) e.hours_updated_at = s.shownAs
      }
      return route.fulfill({ response, json: scoped })
    }
    return route.fulfill({ response, json: list.filter((t: { equipment_id: number }) => equipmentIds.includes(t.equipment_id)) })
  })
}

/** A reading shown `days` old, as long as it is still the stored one. */
function staleReading(eq: { id: number; hours_updated_at: string }, days: number): StaleReading {
  return { id: eq.id, updatedAt: eq.hours_updated_at, shownAs: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString() }
}

test('the block names the meters due for a reading, a no-reading one first, and opens one form for all', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Block Engine', tracks_hours: true, hours: 100 })
  const tender = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Block Tender', tracks_hours: true })
  await scopeLists(page, [engine.id, tender.id], [staleReading(engine, 12)])

  await page.goto('/')
  const block = page.locator('.hour-meters')
  await expect(block.getByRole('heading', { name: '2 hour meters are due for a reading' })).toBeVisible()
  // The no-reading one before the stale one, each with the age of its reading.
  await expect(block).toContainText('HM Block Tender no reading yet, HM Block Engine 12 days ago. Work counted in hours depends on it.')
  // No task may be overdue: that block is left out.
  await expect(page.locator('.may-be-overdue')).toHaveCount(0)

  // The button system's fully round shape, not the old square .btn (doc/gui/design.md, "Common parts").
  expect(await block.getByRole('button', { name: 'Read them' }).evaluate(el => getComputedStyle(el).borderRadius)).toBe('999px')

  await block.getByRole('button', { name: 'Read them' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await expect(dialog).toContainText('Leave the number as it is when it has not run since.')
  // One field per meter, prefilled with the current reading, empty where there is none yet.
  const engineField = dialog.getByLabel('HM Block Engine, read 12 days ago')
  await expect(engineField).toHaveValue('100')
  await expect(engineField).toHaveAttribute('min', '100')
  await expect(dialog.getByLabel('HM Block Tender, no reading yet')).toHaveValue('')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
})

test('one meter reads in the singular, and saving the same reading leaves the block at once', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Solo Engine', tracks_hours: true, hours: 200 })
  await scopeLists(page, [eq.id], [staleReading(eq, 10)])

  await page.goto('/')
  const block = page.locator('.hour-meters')
  await expect(block.getByRole('heading', { name: "HM Solo Engine's hour meter is due for a reading" })).toBeVisible()
  await expect(block).toContainText('HM Solo Engine 10 days ago. Work counted in hours depends on it.')
  await block.getByRole('button', { name: 'Read it' }).click()

  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await expect(dialog.getByLabel('HM Solo Engine, read 10 days ago')).toHaveValue('200')
  // Saving the same number confirms it: the reminder goes away for a week.
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  await expect(page.locator('.hour-meters')).toHaveCount(0)

  const after = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(after.hours).toBe(200)
  expect(new Date(after.hours_updated_at).getTime()).toBeGreaterThan(new Date(eq.hours_updated_at).getTime())
})

test('a no-reading equipment whose task needs the reading is covered by the block above, not this one', async ({ page }) => {
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Covered Engine', tracks_hours: true })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: engine.id, name: 'HM Covered Impeller', hours_interval: 100 })
  const tender = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Free Tender', tracks_hours: true })
  await scopeLists(page, [engine.id, tender.id])

  await page.goto('/')
  // The task that needs the reading is in the Tasks that may be overdue block.
  const above = page.locator('.may-be-overdue')
  await expect(above.getByRole('link', { name: 'HM Covered Impeller' })).toBeVisible()
  await expect(above.getByRole('button', { name: 'Give the reading' })).toBeVisible()
  // This block holds only the equipment no task needs the reading for.
  const block = page.locator('.hour-meters')
  await expect(block.getByRole('heading', { name: "HM Free Tender's hour meter is due for a reading" })).toBeVisible()
  await expect(block).toContainText('HM Free Tender no reading yet. Work counted in hours depends on it.')
  await expect(block).not.toContainText('HM Covered Engine')

  // Its form leaves the no-reading field empty, and it may stay empty.
  await block.getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  const field = dialog.getByLabel('HM Free Tender, no reading yet')
  await expect(field).toHaveValue('')
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await field.fill('40')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  await expect(page.locator('.hour-meters')).toHaveCount(0)
  expect((await (await page.request.get(`${API}/equipments/${tender.id}`)).json()).hours).toBe(40)
})

test('one form saves every meter on its own: a refused reading keeps the form open with its reason, the others are saved', async ({ page, expectErrors }) => {
  const alpha = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Multi Alpha', tracks_hours: true, hours: 100 })
  const beta = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Multi Beta', tracks_hours: true, hours: 50 })
  await scopeLists(page, [alpha.id, beta.id], [staleReading(alpha, 12), staleReading(beta, 12)])

  await page.goto('/')
  const block = page.locator('.hour-meters')
  await expect(block.getByRole('heading', { name: '2 hour meters are due for a reading' })).toBeVisible()
  await block.getByRole('button', { name: 'Read them' }).click()

  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  const alphaField = dialog.getByLabel('HM Multi Alpha, read 12 days ago')
  const betaField = dialog.getByLabel('HM Multi Beta, read 12 days ago')
  await expect(alphaField).toHaveValue('100')
  await expect(betaField).toHaveValue('50')

  // Alpha's reading moves on elsewhere while the form is open: the prefilled
  // 100 is now lower than the current reading, and the server refuses it.
  await page.request.put(`${API}/equipments/${alpha.id}/hours`, { data: { hours: 200 } })
  expectErrors(failedRequest(`/api/equipments/${alpha.id}/hours`, 400))
  await betaField.fill('60')
  await dialog.getByRole('button', { name: 'Save' }).click()

  // The refused reading keeps the form open with the server's reason beside
  // its field; the other is saved, and its field cleared.
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.form-field').filter({ hasText: 'HM Multi Alpha' }).locator('.flash--error'))
    .toHaveText('hours cannot be lower than the current reading (200 h)')
  await expect(alphaField).toHaveValue('100')
  await expect(betaField).toHaveValue('')
  await expect(page.getByText('Hour meter updated.')).toHaveCount(0)

  // Giving Alpha a valid reading saves it too: the message counts both.
  await alphaField.fill('210')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meters updated.')).toBeVisible()
  await expect(page.locator('.hour-meters')).toHaveCount(0)
  expect((await (await page.request.get(`${API}/equipments/${alpha.id}`)).json()).hours).toBe(210)
  expect((await (await page.request.get(`${API}/equipments/${beta.id}`)).json()).hours).toBe(60)
})

test('an emptied field is not saved, and its equipment stays in the block', async ({ page }) => {
  const alpha = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Keep Alpha', tracks_hours: true, hours: 100 })
  const beta = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Keep Beta', tracks_hours: true, hours: 50 })
  await scopeLists(page, [alpha.id, beta.id], [staleReading(alpha, 12), staleReading(beta, 12)])

  await page.goto('/')
  const block = page.locator('.hour-meters')
  await block.getByRole('button', { name: 'Read them' }).click()

  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await dialog.getByLabel('HM Keep Beta, read 12 days ago').fill('')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()

  // Alpha's confirmed reading leaves the block; Beta's emptied field saved
  // nothing, so its equipment stays.
  await expect(block.getByRole('heading', { name: "HM Keep Beta's hour meter is due for a reading" })).toBeVisible()
  await expect(block).not.toContainText('HM Keep Alpha')
  const after = await (await page.request.get(`${API}/equipments/${beta.id}`)).json()
  expect(after.hours).toBe(50)
  expect(after.hours_updated_at).toBe(beta.hours_updated_at)
})

test('Escape after typing asks Leave without saving?, and Leave closes without saving', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Escape Engine', tracks_hours: true, hours: 100 })
  await scopeLists(page, [eq.id], [staleReading(eq, 12)])

  await page.goto('/')
  await page.locator('.hour-meters').getByRole('button', { name: 'Read it' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await dialog.getByLabel('HM Escape Engine, read 12 days ago').fill('150')

  // Escape asks first, as the app's other forms do (doc/gui/design.md,
  // "Common parts").
  await page.keyboard.press('Escape')
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Leave' }).click()
  await expect(dialog).toHaveCount(0)

  // Nothing was saved: the reading is untouched and the meter stays in the block.
  const after = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(after.hours).toBe(100)
  await expect(page.locator('.hour-meters')).toContainText('HM Escape Engine')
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
  const block = page.locator('.hour-meters')
  await expect(block.getByRole('heading', { name: '2 hour meters are due for a reading' })).toBeVisible()
  await block.getByRole('button', { name: 'Read them' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  await dialog.getByLabel('HM Cancel Beta, read 12 days ago').fill('60')
  await dialog.getByRole('button', { name: 'Save' }).click()

  // The refused reading keeps the form open with its reason; the other is saved.
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.form-field').filter({ hasText: 'HM Cancel Alpha' }).locator('.flash--error'))
    .toHaveText('hours cannot be lower than the current reading (200 h)')

  // Cancel closes the form, says what was saved, and reloads Home: the saved
  // reading left the block, the refused one keeps its equipment there.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Hour meter updated.')).toBeVisible()
  await expect(block.getByRole('heading', { name: "HM Cancel Alpha's hour meter is due for a reading" })).toBeVisible()
  await expect(block).not.toContainText('HM Cancel Beta')
  expect((await (await page.request.get(`${API}/equipments/${beta.id}`)).json()).hours).toBe(60)
  expect((await (await page.request.get(`${API}/equipments/${alpha.id}`)).json()).hours).toBe(100)
})

test('a second Save clears the previous refusal while the save runs, not when it answers', async ({ page, expectErrors }) => {
  const alpha = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Clear Alpha', tracks_hours: true, hours: 100 })
  const beta = await apiPost(page, '/spaces/my-space/equipments', { name: 'HM Clear Beta', tracks_hours: true, hours: 50 })
  await scopeLists(page, [alpha.id, beta.id], [staleReading(alpha, 12), staleReading(beta, 12)])

  await page.goto('/')
  await page.locator('.hour-meters').getByRole('button', { name: 'Read them' }).click()
  const dialog = page.getByRole('dialog', { name: 'Read the hour meters' })
  const alphaField = dialog.getByLabel('HM Clear Alpha, read 12 days ago')

  // Alpha's reading moves on elsewhere while the form is open: the prefilled
  // 100 is now lower than the current reading, and the server refuses it.
  await page.request.put(`${API}/equipments/${alpha.id}/hours`, { data: { hours: 200 } })
  expectErrors(failedRequest(`/api/equipments/${alpha.id}/hours`, 400))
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
  // Both meters are read now: the block is left out, on the reloaded data.
  await expect(page.locator('.hour-meters')).toHaveCount(0)
})
