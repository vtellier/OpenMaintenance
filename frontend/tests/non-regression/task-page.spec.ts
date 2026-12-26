import { API, apiPost, expect, failedRequest, test } from '../fixtures'

/**
 * Flow, not a bug: the task page (doc/gui/tasks.md, "Task page";
 * doc/gui/dashboard.md, "Timing text"; doc/gui/navigation.md, "Pages below a
 * section" and "Addresses that name another space"). The page a task opens to
 * be read: its name and timing, what to do, photos, the facts, the
 * equipment's documents and its logged jobs, Back, Edit, and ⋯ with Delete;
 * a task gone, and a task address that names another space.
 * Issue: #321
 */

test('a task page shows its timing, what to do, the facts and its logged jobs, and Back leads to the equipment', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Read Boat', tracks_hours: true, hours: 500 })
  const task = await apiPost(page, '/spaces/my-space/tasks', {
    equipment_id: eq.id,
    name: 'TP Engine oil',
    description: 'Drain the oil warm.\nSee https://example.com/manual for the procedure.',
    hours_interval: 100,
  })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-12-01', hours_at: 100, comments: 'Oil changed' })

  await page.goto(`/s/my-space/tasks/${task.id}`)

  // The name, then the timing in its long form: 500 h now, due at 200 h.
  await expect(page.getByRole('heading', { name: 'TP Engine oil', level: 1 })).toBeVisible()
  await expect(page.getByText('300 h over. It was due at 200 h.')).toBeVisible()

  // What to do, with its line breaks and its web addresses as links.
  await expect(page.getByRole('heading', { name: 'What to do' })).toBeVisible()
  await expect(page.getByText('Drain the oil warm.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'https://example.com/manual' })).toHaveAttribute('href', 'https://example.com/manual')

  // The facts: the maintenance program and the next hours, each only when known.
  await expect(page.locator('.facts__row').filter({ hasText: 'Maintenance program' })).toContainText('Every 100 h')
  await expect(page.locator('.facts__row').filter({ hasText: 'Next by hours' })).toContainText('200 h')
  await expect(page.locator('.facts__row').filter({ hasText: 'Next by date' })).toHaveCount(0)

  // Done once: the logged job, with its date, its reading and its comment.
  await expect(page.getByRole('heading', { name: 'Done once' })).toBeVisible()
  await expect(page.locator('.list-row').filter({ hasText: 'Oil changed' })).toContainText('1 Dec')
  await expect(page.locator('.list-row').filter({ hasText: 'Oil changed' })).toContainText('100 h')

  // Log work stays on the page (the navigation has its own, out of main), and
  // opens the Log work screen with this task ticked.
  await expect(page.getByRole('main').getByRole('link', { name: 'Log work' }))
    .toHaveAttribute('href', `/s/my-space/log?task=${task.id}`)

  // Opened from outside the app, Back leads to the equipment.
  const back = page.getByRole('link', { name: 'TP Read Boat' })
  await expect(back).toHaveAttribute('href', `/s/my-space/equipments/${eq.id}`)
  await back.click()
  await expect(page).toHaveURL(`/s/my-space/equipments/${eq.id}`)
})

test('an incomplete task says what it lacks, and an expiry task its interval text', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Incomplete Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Life raft', kind: 'expiry' })

  await page.goto(`/s/my-space/tasks/${task.id}`)

  await expect(page.getByText("It may have expired: the app doesn't know its expiry date.")).toBeVisible()
  await expect(page.locator('.facts__row').filter({ hasText: 'Maintenance program' })).toContainText('Replace before its expiry date')
  // No expiry date is known, so no "Expires on" fact.
  await expect(page.locator('.facts__row').filter({ hasText: 'Expires on' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Never logged' })).toBeVisible()
  await expect(page.getByText('No description yet.')).toBeVisible()
})

test('a task of an out-of-service equipment says it is no longer due, and Log work stays', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name: 'TP Old Boat', commissioned_at: '2020-01-01', decommissioned_at: '2026-01-01',
  })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Hull check', months_interval: 12 })

  await page.goto(`/s/my-space/tasks/${task.id}`)

  await expect(page.getByText('TP Old Boat is out of service: this task is no longer due.')).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: 'Log work' }))
    .toHaveAttribute('href', `/s/my-space/log?task=${task.id}`)
  // Never due: no timing text, no next date.
  await expect(page.locator('.facts__row').filter({ hasText: 'Next by date' })).toHaveCount(0)
})

test('Edit opens the task form, and saving shows the new name', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Edit Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Impeller', months_interval: 12 })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Edit task' })).toBeVisible()
  await dialog.getByPlaceholder('e.g. Oil change').fill('TP Impeller and seals')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(page.getByRole('heading', { name: 'TP Impeller and seals', level: 1 })).toBeVisible()
  await expect(dialog).toHaveCount(0)
})

test('⋯ holds Edit and Delete task; Delete removes the task and the equipment page says so', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Delete Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Anode', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-11-01' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-12-01' })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('button', { name: 'More actions for TP Anode' }).click()

  const menu = page.getByRole('menu')
  await expect(menu.getByRole('menuitem', { name: 'Edit' })).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Delete task' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText("Delete this task? Its 2 logged jobs and all photos go with it. This can't be undone.")
  await dialog.getByRole('button', { name: 'Delete' }).click()

  // The equipment page opens, saying the task is deleted, and the task is gone from its program.
  await expect(page).toHaveURL(`/s/my-space/equipments/${eq.id}#task-deleted`)
  await expect(page.locator('.flash--success')).toContainText('Task deleted.')
  // The program's rows are ListRows since #322: no .task-row is left to check.
  const program = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Maintenance program', level: 2 }) })
  await expect(program).not.toContainText('TP Anode')
})

test('a task that is gone says Not here any more, with Go to Home', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/tasks/999999', 404))
  await page.goto('/s/my-space/tasks/999999')

  await expect(page.getByRole('heading', { name: 'Not here any more' })).toBeVisible()
  await page.getByRole('link', { name: 'Go to Home' }).click()
  await expect(page).toHaveURL('/s/my-space/')
})

test('a task address of a space the account is not in says Space not found', async ({ page, expectErrors }) => {
  // An id no task can have: the address names a space the account is not in,
  // whatever task ids the specs that ran before created.
  expectErrors(failedRequest('/api/tasks/999999', 404))
  await page.goto('/s/no-such-space/tasks/999999')
  await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
})

test('a task address with an old slug moves to the task\'s space, replacing the address', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Slug Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Belt', months_interval: 6 })

  await page.goto(`/s/some-old-slug/tasks/${task.id}`)
  await expect(page).toHaveURL(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByRole('heading', { name: 'TP Belt', level: 1 })).toBeVisible()
})

test('a failed load says so, and Try again recovers', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Retry Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Retry Task', months_interval: 12 })

  // The first read of the task fails; the retry reads the real backend.
  expectErrors(failedRequest(`/api/tasks/${task.id}`, 500))
  let fail = true
  await page.route(`**/api/tasks/${task.id}*`, route => {
    if (fail && route.request().method() === 'GET') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) })
    }
    return route.continue()
  })

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await expect(page.getByText('Could not load the task. Try again.')).toBeVisible()

  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()

  // The page recovers: the task shows, and the failure is gone.
  await expect(page.getByRole('heading', { name: 'TP Retry Task', level: 1 })).toBeVisible()
  await expect(page.getByText('Could not load the task. Try again.')).toHaveCount(0)
})

test('the timing sits 6 px under the title, bold unless the task is OK, and the main action fills the row', async ({ page }) => {
  // Overdue by hours: 500 h now, due at 200 h.
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Layout Boat', tracks_hours: true, hours: 500 })
  const late = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Layout oil', hours_interval: 100 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: late.id, date: '2026-12-01', hours_at: 100 })
  // OK: done today, due in 12 months.
  const ok = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Layout belts', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: ok.id, date: new Date().toISOString().slice(0, 10) })

  await page.goto(`/s/my-space/tasks/${late.id}`)

  // 6 px between the title and the timing, no browser-default margins.
  const title = page.getByRole('heading', { name: 'TP Layout oil', level: 1 })
  const timing = page.getByText('300 h over. It was due at 200 h.')
  await expect(title).toBeVisible()
  await expect(timing).toBeVisible()
  const titleBox = await title.boundingBox()
  const timingBox = await timing.boundingBox()
  expect(titleBox).not.toBeNull()
  expect(timingBox).not.toBeNull()
  expect(Math.round(timingBox!.y - (titleBox!.y + titleBox!.height))).toBe(6)

  // Bold when the task is not OK (the prototype's late timing).
  expect(await timing.evaluate(el => getComputedStyle(el).fontWeight)).toBe('600')

  // The main action fills the row: Log work, a link since #323, and Set aside
  // exactly fill it.
  const actions = page.locator('.task-actions')
  const mainLink = actions.getByRole('link', { name: 'Log work' })
  const asideButton = actions.getByRole('button', { name: 'Set aside' })
  await expect(mainLink).toBeVisible()
  await expect(asideButton).toBeVisible()
  const rowBox = await actions.boundingBox()
  const mainBox = await mainLink.boundingBox()
  const asideBox = await asideButton.boundingBox()
  const gap = parseFloat(await actions.evaluate(el => getComputedStyle(el).columnGap))
  expect(rowBox).not.toBeNull()
  expect(mainBox).not.toBeNull()
  expect(asideBox).not.toBeNull()
  expect(Math.abs(mainBox!.width + gap + asideBox!.width - rowBox!.width)).toBeLessThanOrEqual(1)

  // An OK task's timing keeps the normal weight (the prototype's muted one).
  await page.goto(`/s/my-space/tasks/${ok.id}`)
  const okTiming = page.getByText(/Next on /)
  await expect(okTiming).toBeVisible()
  expect(await okTiming.evaluate(el => getComputedStyle(el).fontWeight)).toBe('400')
})

test('Back returns to the in-app page the task was opened from, and names it', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Back Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Back oil', months_interval: 12 })
  // Set the task aside, so the Can't do yet page lists it.
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const setAside = await page.request.put(`${API}/tasks/${task.id}/set-aside?today=${today}`, { data: { reason: 'professional' } })
  expect(setAside.ok(), await setAside.text()).toBeTruthy()

  // Open the task from its row on the Can't do yet page, in the app.
  await page.goto('/s/my-space/set-aside')
  await page.locator('.list-row').filter({ hasText: 'TP Back oil' }).getByRole('link').click()
  await expect(page).toHaveURL(`/s/my-space/tasks/${task.id}`)

  // Back names the page it leads to, not the equipment, and returns there
  // (doc/gui/navigation.md, "Pages below a section").
  const back = page.getByRole('link', { name: "Can't do yet" })
  await expect(back).toHaveAttribute('href', '/s/my-space/set-aside')
  await back.click()
  await expect(page).toHaveURL('/s/my-space/set-aside')
})

test('an equipment with an hour-meter replacement says "total" in the task page\'s hours', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Total Boat', tracks_hours: true, hours: 500 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Total oil', hours_interval: 100 })
  // The hour meter was replaced: the old counter's last reading 1,434 h, the new one starts at 0 h.
  const replacement = await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { equipment_id: eq.id, exceptional_label: 'Hour-meter replaced', date: '2014-05-27', hours_at: 1434, meter_start: 0 },
  })
  expect(replacement.status()).toBe(201)
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-12-01', hours_at: 100 })

  await page.goto(`/s/my-space/tasks/${task.id}`)

  // The timing and the facts say the hours are total
  // (doc/gui/dashboard.md, "Timing text"; doc/gui/tasks.md, "Task page").
  await expect(page.locator('.task-timing')).toContainText('total')
  await expect(page.locator('.facts__row').filter({ hasText: 'Next by hours' })).toContainText('total')
})

test('the task page lists its equipment\'s documents', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Docs Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Docs oil', months_interval: 12 })
  const upload = await page.request.post(`${API}/equipments/${eq.id}/files`, {
    multipart: { file: { name: 'tp-docs-manual.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 manual') } },
  })
  expect(upload.ok(), await upload.text()).toBeTruthy()

  await page.goto(`/s/my-space/tasks/${task.id}`)

  // The manual is what one looks for next (doc/gui/tasks.md, "Task page").
  await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible()
  const row = page.locator('.doc-row').filter({ hasText: 'tp-docs-manual.pdf' })
  await expect(row).toBeVisible()
  // The common list row (doc/gui/photos.md, "Documents"; #357): the name, its
  // type, size and date, and Open on the right for what opens.
  await expect(row.locator('.doc-row__meta')).toContainText('PDF ·')
  await expect(row.getByText('Open', { exact: true })).toBeVisible()
  // The row's ⋯ holds Download on the task page too, and no Delete off the
  // equipment page (doc/gui/photos.md, "Documents"; #357).
  await row.getByRole('button', { name: 'More actions for tp-docs-manual.pdf' }).click()
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0)
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Download' }).click()
  expect((await download).suggestedFilename()).toBe('tp-docs-manual.pdf')
})

test('the facts tiles keep their texts on one line from 1024 px up, and the grid below (#361)', async ({ page }) => {
  // Three tiles — the maintenance program, the next date and the next hours
  // — so the row is narrow and the texts wrap today (#361, answer 6:
  // doc/gui/tasks.md, "Task page", "Facts").
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'TP Tiles Boat', tracks_hours: true, hours: 500 })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'TP Tiles oil', months_interval: 12, hours_interval: 100 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-12-01', hours_at: 100 })

  await page.setViewportSize({ width: 1360, height: 900 })
  await page.goto(`/s/my-space/tasks/${task.id}`)

  const tiles = page.locator('.task-side .facts__row')
  await expect(tiles).toHaveCount(3)
  await expect(tiles.filter({ hasText: 'Maintenance program' })).toContainText('Every 100 h or 12 months')

  // Each tile's label and value on one line: one line box per child node.
  // From 1024 px up each tile takes the width of its text and shares what is
  // left, wrapping to a second row when there is no room; today the grid's
  // equal columns wrap the texts for no reason.
  for (const width of [1360, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    for (const tile of await tiles.all()) {
      const lines = await tile.evaluate(el => {
        const counts: number[] = []
        for (const node of el.childNodes) {
          const range = document.createRange()
          range.selectNodeContents(node)
          counts.push(range.getClientRects().length)
        }
        return counts
      })
      expect(lines.filter(n => n > 1), `tile "${(await tile.textContent())?.trim()}" at ${width} px`).toEqual([])
    }
  }

  // Below 1024 px nothing changes: the grid's equal columns, on one row.
  await page.setViewportSize({ width: 1000, height: 900 })
  const boxes = await Promise.all((await tiles.all()).map(tile => tile.boundingBox()))
  for (const box of boxes) expect(box).not.toBeNull()
  const widths = boxes.map(box => Math.round(box!.width))
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1)
  expect(Math.max(...boxes.map(box => Math.round(box!.y))) - Math.min(...boxes.map(box => Math.round(box!.y)))).toBeLessThanOrEqual(1)

  const res = await page.request.delete(`${API}/equipments/${eq.id}`)
  expect(res.ok(), `DELETE /equipments/${eq.id}: ${await res.text()}`).toBeTruthy()
})
