import { API, apiPost, expect, failedRequest, test } from '../fixtures'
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

/** The computed color of a CSS token, read through a probe element. */
async function tokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate(t => {
    const probe = document.createElement('span')
    probe.style.color = `var(${t})`
    document.body.appendChild(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  }, token)
}

/** The computed background color of a CSS token, read through a probe element. */
async function tokenBackground(page: Page, token: string): Promise<string> {
  return page.evaluate(t => {
    const probe = document.createElement('span')
    probe.style.backgroundColor = `var(${t})`
    document.body.appendChild(probe)
    const color = getComputedStyle(probe).backgroundColor
    probe.remove()
    return color
  }, token)
}

/** The computed background color of the task page's set-aside note. */
async function noteBackground(page: Page): Promise<string> {
  return page.locator('.set-aside-note').evaluate(el => getComputedStyle(el).backgroundColor)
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

  // The note's background is its reason's color, as Home's tiles
  // (doc/gui/tasks.md, "Task page"): sky for a professional.
  const note = page.locator('.set-aside-note')
  await expect(note).toBeVisible()
  expect(await noteBackground(page)).toBe(await tokenBackground(page, '--sky'))
  // Its buttons sit on the page color, visible on the note
  // (doc/gui/design.md, "Common parts").
  for (const name of ['Bring back', 'Change']) {
    const button = page.getByRole('main').getByRole('button', { name })
    expect(await button.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(await tokenBackground(page, '--bg'))
  }

  // The message says what happened, with Undo. The task page carries two
  // status regions, the photo grid's and the page's own: the bubble is
  // rendered only by the region that has a text.
  const message = page.locator('.message')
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
  // The note takes its reason's color: leaf for the right moment.
  expect(await noteBackground(page)).toBe(await tokenBackground(page, '--leaf'))

  await page.getByRole('main').getByRole('button', { name: 'Bring back' }).click()

  // At once, without a reload.
  await expect(page).toHaveURL(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByText("Can't do yet: needs the right moment")).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: 'Set aside' })).toBeVisible()
  const message = page.locator('.message')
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
  // The note takes its reason's color: peach for a part.
  expect(await noteBackground(page)).toBe(await tokenBackground(page, '--peach'))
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
  // Something else takes mint.
  expect(await noteBackground(page)).toBe(await tokenBackground(page, '--mint'))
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

test('at 360 px the reasons sit one per line, within the screen, without a browser-default border', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const { task } = await makeTask(page, 'SA Narrow Boat', 'SA Narrow Task')
  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Set aside' }).click()

  const dialog = page.getByRole('dialog')
  const reasons = dialog.locator('fieldset').filter({ hasText: 'What does it need first?' })
  const labels = reasons.locator('label')
  await expect(labels).toHaveCount(4)

  // One choice per line: each label starts below the one before it.
  const boxes = await labels.evaluateAll(els =>
    els.map(el => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, right: r.right }
    }),
  )
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i].y, `choice ${i + 1} sits below choice ${i}`).toBeGreaterThan(boxes[i - 1].y)
  }
  // Nothing is cut off (doc/gui/design.md, "Layout": from 360 px wide, nothing scrolls sideways).
  for (const box of boxes) expect(box.x >= 0 && box.right <= 360).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true)
  // No browser-default border around the choices.
  expect(await reasons.evaluate(el => getComputedStyle(el).borderTopWidth)).toBe('0px')
})

test('Escape closes the Set aside form, and asks first when something changed', async ({ page }) => {
  const { task } = await makeTask(page, 'SA Escape Boat', 'SA Escape Task')
  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('main').getByRole('button', { name: 'Set aside' }).click()

  const dialog = page.getByRole('dialog', { name: 'Set aside' })
  // Nothing changed: Escape closes it.
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // Changed: Escape asks first, and Leave discards the changes.
  await page.getByRole('main').getByRole('button', { name: 'Set aside' }).click()
  await dialog.getByLabel('Who or what').fill('Rigger')
  await page.keyboard.press('Escape')

  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Leave' }).click()
  await expect(dialog).toHaveCount(0)

  // Nothing was saved.
  await expect(page.getByRole('main').getByRole('button', { name: 'Set aside' })).toBeVisible()
  await expect(page.getByText("Can't do yet")).toHaveCount(0)
})

test('a task of an out-of-service equipment has no Set aside, and Log work stays', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'SA Old Boat', decommissioned_at: day(-1) })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'SA Hull check', months_interval: 12 })

  await page.goto(`/s/my-space/tasks/${task.id}`)

  await expect(page.getByRole('main').getByRole('button', { name: 'Set aside' })).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('link', { name: 'Log work' }))
    .toHaveAttribute('href', `/s/my-space/log?task=${task.id}`)
})

// ── The Can't do yet page ──

test('the Can\'t do yet page lists the set-aside tasks by reason, and a row opens the task page', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'SA Page Boat', tracks_hours: true, hours: 500 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'SA Page Engine oil', hours_interval: 100 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: day(-10), hours_at: 100, comments: 'Oil changed' })
  await setAsideViaApi(page, task.id, { reason: 'professional', note: 'Rigger', until: day(60) })
  const other = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'SA Page Windlass', months_interval: 12 })
  await setAsideViaApi(page, other.id, { reason: 'part' })

  await page.goto('/s/my-space/set-aside')

  await expect(page.getByRole('heading', { name: "Can't do yet", level: 1 })).toBeVisible()
  await expect(page.getByText(/Each of these needs something first\./)).toBeVisible()

  // One section per reason that has tasks.
  await expect(page.getByRole('heading', { name: 'Needs a professional' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Needs a part' })).toBeVisible()

  // The row: the name, a link to the task page, then the equipment, who or
  // what, the return date and the timing text, and Bring back.
  const row = page.locator('.list-row').filter({ hasText: 'SA Page Engine oil' })
  await expect(row.getByRole('link', { name: 'SA Page Engine oil' })).toHaveAttribute('href', `/s/my-space/tasks/${task.id}`)
  await expect(row).toContainText('SA Page Boat')
  await expect(row).toContainText('Rigger')
  await expect(row).toContainText(/back on \d{1,2} [A-Z][a-z]{2}/)
  // 500 h now, due at 200 h.
  await expect(row).toContainText('300 h over')
  await expect(row.getByRole('button', { name: 'Bring back' })).toBeVisible()

  // No who or what: the reason says what the task needs.
  const otherRow = page.locator('.list-row').filter({ hasText: 'SA Page Windlass' })
  await expect(otherRow).toContainText('A part')

  // The row opens the task page.
  await row.getByRole('link', { name: 'SA Page Engine oil' }).click()
  await expect(page).toHaveURL(`/s/my-space/tasks/${task.id}`)
})

test('a row\'s whole text block links to the task in plain text color, and the intro is muted', async ({ page }) => {
  const { task } = await makeTask(page, 'SA Link Boat', 'SA Link Task')
  await setAsideViaApi(page, task.id, { reason: 'professional', note: 'Rigger', until: day(60) })

  await page.goto('/s/my-space/set-aside')

  // The intro is muted.
  const intro = page.getByText(/Each of these needs something first\./)
  await expect(intro).toBeVisible()
  expect(await intro.evaluate(el => getComputedStyle(el).color)).toBe(await tokenColor(page, '--muted'))

  // The whole text block is one link: the name and the lines under it.
  const row = page.locator('.list-row').filter({ hasText: 'SA Link Task' })
  const link = row.getByRole('link')
  await expect(link).toHaveAttribute('href', `/s/my-space/tasks/${task.id}`)
  await expect(link).toContainText('SA Link Task')
  await expect(link).toContainText('SA Link Boat')
  await expect(link).toContainText('Rigger')
  await expect(link).toContainText(/back on \d{1,2} [A-Z][a-z]{2}/)

  // Plain text color, not the browser's link blue, and no underline.
  const rowColor = await row.evaluate(el => getComputedStyle(el).color)
  expect(await link.evaluate(el => getComputedStyle(el).color)).toBe(rowColor)
  expect(await link.evaluate(el => getComputedStyle(el).textDecorationLine)).toBe('none')
})

test('Bring back on a row acts at once, and Undo puts the row back', async ({ page }) => {
  const { task } = await makeTask(page, 'SA Row Boat', 'SA Row Task')
  await setAsideViaApi(page, task.id, { reason: 'moment', note: 'Spring haul-out', until: day(90) })

  await page.goto('/s/my-space/set-aside')
  const row = page.locator('.list-row').filter({ hasText: 'SA Row Task' })
  await expect(row).toBeVisible()

  await row.getByRole('button', { name: 'Bring back' }).click()

  // At once, without a reload.
  await expect(page).toHaveURL('/s/my-space/set-aside')
  await expect(page.locator('.list-row').filter({ hasText: 'SA Row Task' })).toHaveCount(0)
  const message = page.getByRole('status').filter({ hasText: 'Back with your other tasks.' })
  await expect(message).toContainText('Back with your other tasks.')

  // Undo sends the four values back as they were.
  await message.getByRole('button', { name: 'Undo' }).click()
  const back = page.locator('.list-row').filter({ hasText: 'SA Row Task' })
  await expect(back).toBeVisible()
  await expect(back).toContainText('Spring haul-out')
  await expect(back).toContainText(/back on \d{1,2} [A-Z][a-z]{2}/)
})

test('the Can\'t do yet page\'s Back leads Home', async ({ page }) => {
  await page.goto('/s/my-space/set-aside')

  const back = page.getByRole('main').getByRole('link', { name: 'Home' })
  await expect(back).toHaveAttribute('href', '/s/my-space/')
  await back.click()
  await expect(page).toHaveURL('/s/my-space/')
})

test('with no task set aside, the Can\'t do yet page says so', async ({ page }) => {
  // The run shares one database, wiped once, so earlier tests have left tasks
  // set aside: the lists the page loads are answered empty instead.
  await page.route(/\/api\/spaces\/[^/]+\/(tasks|equipments)(\?.*)?$/, route => {
    if (route.request().method() !== 'GET') return route.fallback()
    return route.fulfill({ json: [] })
  })

  await page.goto('/s/my-space/set-aside')

  await expect(page.getByRole('heading', { name: "Can't do yet", level: 1 })).toBeVisible()
  await expect(page.getByText('Nothing is set aside.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Needs a professional' })).toHaveCount(0)
})

test('a failed load of the Can\'t do yet page says so, and Try again recovers', async ({ page, expectErrors }) => {
  const { task } = await makeTask(page, 'SA Retry Boat', 'SA Retry Task')
  await setAsideViaApi(page, task.id, { reason: 'part' })

  // The first read of the tasks fails; the retry reads the real backend.
  expectErrors(failedRequest('/api/spaces/my-space/tasks', 500))
  let fail = true
  await page.route(/\/api\/spaces\/[^/]+\/tasks(\?.*)?$/, route => {
    if (fail && route.request().method() === 'GET') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) })
    }
    return route.continue()
  })

  await page.goto('/s/my-space/set-aside')
  await expect(page.getByText('Could not load the tasks set aside. Try again.')).toBeVisible()

  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()

  // The page recovers: the set-aside task shows, and the failure is gone.
  await expect(page.getByRole('heading', { name: "Can't do yet", level: 1 })).toBeVisible()
  await expect(page.locator('.list-row').filter({ hasText: 'SA Retry Task' })).toBeVisible()
  await expect(page.getByText('Could not load the tasks set aside. Try again.')).toHaveCount(0)
})
