import { apiPost, expect, test } from '../fixtures'
import { holdNextGet, markHandled, releaseAndWait } from '../held-reload'

/**
 * Bug: the full intervention form was rebuilt, losing what the user typed,
 * when the page's data arrived while it was open (issue #73, PR #98 review).
 * Since #324 the History page no longer opens the form — its "+ Log work"
 * is a link to the Log work screen —, since #323 logging moves to the Log
 * work screen and since #356 slice 3 a job is edited and deleted on its
 * past-work page, the equipment page no longer opens the form for a job
 * either: the race is pinned here with the one form the page still opens,
 * "Hour meter replaced" in its ⋯ menu, while the reload that follows
 * "Add its photo" is in flight.
 * Fixed in: open
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('what the user typed survives the page data arriving while the form is open', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Keep Input Engine', tracks_hours: true, hours: 100 })
  const interventionsPath = '/api/spaces/my-space/interventions'
  await markHandled(page, interventionsPath)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByRole('heading', { name: 'Keep Input Engine', level: 1 })).toBeVisible()

  // Add its photo: saved at once, then the page reloads. That reload's
  // interventions answer is held back.
  const hold = await holdNextGet(page, `**${interventionsPath}`)
  await page.getByLabel('Add its photo', { exact: true }).setInputFiles({ name: 'keep-input.png', mimeType: 'image/png', buffer: PNG })
  await hold.answered

  // While that reload is in flight, open the replacement form and type.
  await page.getByRole('button', { name: 'More actions for Keep Input Engine' }).click()
  await page.getByRole('menuitem', { name: 'Hour meter replaced' }).click()
  const notes = page.locator('.dialog').getByPlaceholder('Optional notes')
  await notes.fill('Typed before the data arrived')

  // The held reload lands: the form keeps what was typed.
  await releaseAndWait(page, hold.release)
  await expect(notes).toHaveValue('Typed before the data arrived')
})
