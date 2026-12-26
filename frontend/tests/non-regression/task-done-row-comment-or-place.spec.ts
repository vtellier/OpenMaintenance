import { API, apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: the line under the date of a Done N times row on the task
 * page (doc/gui/tasks.md, "Task page") — the comment, else the place, else
 * "No comment". Only here: the past-work page keeps "No comment.", as it
 * shows the place among its facts, and Done before and History do not
 * change. Issue: #361, answer 5.
 *
 * The run shares one database, wiped once per run, and the test deletes its
 * equipment when done: what it creates stays in the shared database
 * otherwise, and its task holds one of Do next's three card slots for the
 * files that run after this one once due.
 */

test('a Done N times row shows the comment, else the place, else No comment', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'DR Place Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'DR Place Oil', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03', comments: 'DR Oil changed', location: 'DR Marina' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-15', location: 'DR Marina' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2025-12-10' })

  await page.goto(`/s/my-space/tasks/${task.id}`)

  // The comment when there is one, even with a place.
  await expect(page.locator('.done-row').filter({ hasText: '3 Feb' }).locator('.list-row__subtitle')).toHaveText('DR Oil changed')
  // The place when there is no comment.
  await expect(page.locator('.done-row').filter({ hasText: '15 Jan' }).locator('.list-row__subtitle')).toHaveText('DR Marina')
  // "No comment" when there is neither.
  await expect(page.locator('.done-row').filter({ hasText: '10 Dec' }).locator('.list-row__subtitle')).toHaveText('No comment')

  const res = await page.request.delete(`${API}/equipments/${eq.id}`)
  expect(res.ok(), `DELETE /equipments/${eq.id}: ${await res.text()}`).toBeTruthy()
})
