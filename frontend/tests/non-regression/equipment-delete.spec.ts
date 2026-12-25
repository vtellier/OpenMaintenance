import { API, apiPost, BACKEND_URL, expect, test } from '../fixtures'

/**
 * Flow, not a bug: deleting an equipment from its page's ⋯ menu
 * (doc/gui/equipments.md, "Flow: Delete an equipment").
 * Issues: #150, #322
 */

test('Delete asks first, then removes the equipment with its tasks, history and files, and keeps its group', async ({ page }) => {
  const group = await apiPost(page, '/spaces/my-space/groups', { name: 'Delete Eq Tenders' })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Delete Eq Dinghy', group_id: group.id })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Delete Eq Hull check', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-01-15' })
  const upload = await page.request.post(`${API}/equipments/${eq.id}/files`, {
    multipart: { file: { name: 'dinghy-manual.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 manual') } },
  })
  expect(upload.ok(), await upload.text()).toBeTruthy()
  const file = await upload.json()
  expect((await page.request.get(`${BACKEND_URL}${file.url}`)).ok()).toBeTruthy()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'More actions for Delete Eq Dinghy' }).click()
  await page.getByRole('menuitem', { name: 'Delete equipment' }).click()

  await page.waitForURL(`/s/my-space/equipments/${eq.id}/delete`)
  await expect(page.getByRole('heading', { name: 'Delete equipment' })).toBeVisible()
  const warning = page.locator('.confirm-text')
  await expect(warning).toContainText('Delete Delete Eq Dinghy?')
  await expect(warning).toContainText('Its 1 task, all its past work, its photos and its documents go with it.')
  await expect(warning).toContainText('To keep its history, set it out of service instead.')

  await page.getByRole('button', { name: 'Delete', exact: true }).click()

  // Back on the list: the card is gone, its group stays, now empty.
  await page.waitForURL('/s/my-space/equipments')
  await expect(page.locator('.equipment-group').filter({ hasText: 'Delete Eq Tenders' }))
    .toContainText('No equipment in this group.')
  await expect(page.locator('.card').filter({ hasText: 'Delete Eq Dinghy' })).toHaveCount(0)

  expect((await page.request.get(`${API}/equipments/${eq.id}`)).status()).toBe(404)
  const tasks: { id: number }[] = await (await page.request.get(`${API}/spaces/my-space/tasks`)).json()
  expect(tasks.map(t => t.id)).not.toContain(task.id)
  const interventions: { task_id?: number | null }[] = await (await page.request.get(`${API}/spaces/my-space/interventions`)).json()
  expect(interventions.map(i => i.task_id)).not.toContain(task.id)
  expect((await page.request.get(`${BACKEND_URL}${file.url}`)).status()).toBe(404)
})

test('Keep it on the delete page keeps the equipment', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Delete Eq Kept Canoe' })

  await page.goto(`/s/my-space/equipments/${eq.id}/delete`)
  await expect(page.getByRole('heading', { name: 'Delete equipment' })).toBeVisible()
  await page.getByRole('link', { name: 'Keep it' }).click()

  await page.waitForURL(`/s/my-space/equipments/${eq.id}`)
  await expect(page.getByRole('heading', { name: 'Delete Eq Kept Canoe', level: 1 })).toBeVisible()
  expect((await page.request.get(`${API}/equipments/${eq.id}`)).ok()).toBeTruthy()
})

test('Set it out of service opens the edit form at the out-of-service date, and saves nothing', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Delete Eq Out Of Service' })

  await page.goto(`/s/my-space/equipments/${eq.id}/delete`)
  await page.getByRole('link', { name: 'Set it out of service' }).click()

  await page.waitForURL(/\/s\/my-space\/equipments\/\d+\/edit/)
  expect(page.url()).toContain('#decommissioned-at')
  await expect(page.getByLabel('Out of service since')).toBeFocused()
  expect((await (await page.request.get(`${API}/equipments/${eq.id}`)).json()).decommissioned_at).toBeNull()
})

// The confirmation must name what goes too (its tasks, its past work, its
// photos and its documents), since the delete removes them.
// Issue: https://github.com/vtellier/OpenMaintenance/issues/169
test('the delete confirmation warns that what is attached is deleted too', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Delete Eq Attachments Warning' })

  await page.goto(`/s/my-space/equipments/${eq.id}/delete`)
  const warning = page.locator('.confirm-text')
  await expect(warning).toContainText('Delete Eq Attachments Warning')
  await expect(warning).toContainText(/\bdocuments\b/i)
  await expect(warning).toContainText(/\bphotos\b/i)
  await expect(warning).toContainText('can\'t be undone')
})

// Review of #322: Keep it is the safe choice, so it takes the focus when the
// page opens (doc/gui/design.md, "Common parts": Keep it focused).
test('Keep it is focused when the delete page opens', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Delete Eq Focused Kayak' })

  await page.goto(`/s/my-space/equipments/${eq.id}/delete`)
  await expect(page.getByRole('heading', { name: 'Delete equipment' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Keep it' })).toBeFocused()
})

// Review of #322: at 360 px the three actions wrapped badly, past the page
// margin (doc/gui/design.md, "Layout": from 360 px wide, nothing scrolls
// sideways).
test.describe('on a 360 px wide phone', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test("the delete page's three actions stack inside the page margins", async ({ page }) => {
    const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Delete Eq Narrow Dinghy' })

    await page.goto(`/s/my-space/equipments/${eq.id}/delete`)
    const heading = page.getByRole('heading', { name: 'Delete equipment' })
    await expect(heading).toBeVisible()
    const margin = (await heading.boundingBox())!.x

    let previousBottom = 0
    for (const control of [
      page.getByRole('button', { name: 'Delete', exact: true }),
      page.getByRole('link', { name: 'Set it out of service' }),
      page.getByRole('link', { name: 'Keep it' }),
    ]) {
      const box = (await control.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(margin)
      expect(box.x + box.width).toBeLessThanOrEqual(360 - margin)
      // Each on its own row, in order, none overlapping the previous.
      expect(box.y).toBeGreaterThanOrEqual(previousBottom - 1)
      previousBottom = box.y + box.height
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true)
  })
})
