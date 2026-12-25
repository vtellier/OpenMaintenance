import { API, expect, test } from '../fixtures'

/**
 * Bug: the Dashboard "Done" form (the quick log until #107) pre-filled the date with
 * new Date().toISOString(), which is the UTC date. Whenever the local date and
 * the UTC date differ, the form shows the wrong day (issue #71; the #51 fix
 * only reached Equipment detail and History).
 * Since #325 slice 1 the Dashboard's overdue tasks are Do next cards, whose
 * Log work opens the Log work screen; the date default is pinned there.
 * Fixed in: open
 */
test.use({ timezoneId: 'Asia/Tokyo' })

test('Dashboard Done defaults to the local date, not the UTC date', async ({ page }) => {
  const equipment = 'Dashboard Local Date Equipment'
  const task = 'Dashboard Local Date Task'
  const eqRes = await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: equipment, tracks_hours: false },
  })
  const eq = await eqRes.json()
  const taskRes = await page.request.post(`${API}/spaces/my-space/tasks`, {
    data: { equipment_id: eq.id, name: task, months_interval: 1 },
  })
  const t = await taskRes.json()
  // An old intervention makes the task overdue, so it shows on the Dashboard,
  // and old enough to hold one of Do next's three card slots (the run shares
  // one database and files run alphabetically).
  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { task_id: t.id, date: '2016-01-01' },
  })

  // 01:30 on 2026-06-22 in Tokyo (UTC+9) is still 2026-06-21 in UTC. The
  // instant is in the past, so the backend accepts the date on save.
  await page.clock.setFixedTime('2026-06-21T16:30:00.000Z')
  await page.goto('/')

  await page.locator('.do-next__grid .card').filter({ hasText: task })
    .getByRole('link', { name: 'Log work' }).click()
  await page.waitForURL(`/s/my-space/log?task=${t.id}`)
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-06-22')

  await page.getByRole('button', { name: 'Save 1 job' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 job logged')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  // Done returns Home, the page Log work was opened from being a card of Home.
  await page.waitForURL(/\/s\/my-space\/$/)

  await page.goto(`/s/my-space/equipments/${eq.id}/history`)
  await expect(page.locator('.history-item__date').filter({ hasText: '22 Jun' })).toHaveCount(1)
})
