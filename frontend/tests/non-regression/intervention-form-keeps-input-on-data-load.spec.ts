import { apiPost, expect, test } from '../fixtures'
import { holdNextGet, markHandled, releaseAndWait } from '../held-reload'

/**
 * Bug: the full intervention form was rebuilt, losing what the user typed,
 * when the page's data arrived while it was open (issue #73, PR #98 review).
 * Since #324 the History page no longer opens the form — its "+ Log work"
 * is a link to the Log work screen —, so the race is pinned on the equipment
 * page, where a delete's reload can still be in flight when another row's
 * Edit opens the form.
 * Fixed in: open
 */
test('what the user typed survives the page data arriving while the form is open', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Keep Input Engine' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Keep Input Service', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-10', comments: 'Keep Input first job' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03', comments: 'Keep Input second job' })
  const interventionsPath = '/api/spaces/my-space/interventions'
  await markHandled(page, interventionsPath)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const done = page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: 'Done before', level: 2 }) })
  const firstJob = done.locator('.history-item').filter({ hasText: 'Keep Input first job' })
  const secondJob = done.locator('.history-item').filter({ hasText: 'Keep Input second job' })
  await expect(firstJob).toBeVisible()
  await expect(secondJob).toBeVisible()

  // Delete the first job: the reload after it is held back, with the list as
  // the server held it then. The confirm is the shared one of the new look
  // (#324).
  const hold = await holdNextGet(page, `**${interventionsPath}`)
  await firstJob.getByRole('button', { name: 'Del' }).click()
  const confirm = page.getByRole('dialog', { name: 'Delete job' })
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(confirm).toHaveCount(0)
  await hold.answered

  // While that reload is in flight, open the second job's form and type.
  await secondJob.getByRole('button', { name: 'Edit' }).click()
  const comments = page.locator('.dialog').getByPlaceholder('Optional notes')
  await comments.fill('Typed before the data arrived')

  // The held reload lands without the first job: the form keeps what was typed.
  await releaseAndWait(page, hold.release)
  await expect(comments).toHaveValue('Typed before the data arrived')
})
