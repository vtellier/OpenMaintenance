import { apiPost, expect, test } from '../fixtures'

/**
 * Review of #324: the edit form of the past-work page is the shared form of
 * the new look (doc/gui/design.md, "Common parts" — a dialog on a computer, a
 * full-screen sheet on a phone, Save always in view; closing it with changes
 * asks "Leave without saving?"; a dialog takes the focus, closes with Escape
 * and gives it back), not the old modal that a click outside closed silently
 * dropping typed changes, that Escape left open, and that stayed a centered
 * box at 360 px. Issue: #324
 */

async function seedJob(page: import('../fixtures').Page, label: string) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: `${label} Boat` })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: `${label} Service`, months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-04-24' })
  return { eq, task, inv }
}

test('the edit form asks before leaving with changes, and Escape closes a clean form', async ({ page }) => {
  const { inv } = await seedJob(page, 'Past Work Dialog')

  await page.goto(`/s/my-space/history/${inv.id}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const form = page.locator('.dialog--sheet')
  await expect(form.getByRole('heading', { name: 'Edit this job' })).toBeVisible()
  // The dialog takes the focus.
  await expect(form).toBeFocused()

  // A click outside with typed changes asks first, and Keep editing keeps them.
  await form.getByPlaceholder('Optional notes').fill('Past Work Dialog note')
  await page.locator('.dialog-overlay').first().click({ position: { x: 4, y: 4 } })
  await expect(page.getByRole('alertdialog', { name: 'Leave without saving?' })).toBeVisible()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expect(form.getByPlaceholder('Optional notes')).toHaveValue('Past Work Dialog note')

  // Escape asks too while there are changes; Leave drops them and closes.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('alertdialog', { name: 'Leave without saving?' })).toBeVisible()
  await page.getByRole('button', { name: 'Leave' }).click()
  await expect(page.locator('.dialog--sheet')).toHaveCount(0)

  // A clean form closes with Escape at once.
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.locator('.dialog--sheet')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.dialog--sheet')).toHaveCount(0)
})

test.describe('on a 360 px wide phone', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test('the edit form is a full-screen sheet with Save in view', async ({ page }) => {
    const { inv } = await seedJob(page, 'Past Work Dialog Phone')

    await page.goto(`/s/my-space/history/${inv.id}`)
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    const sheet = page.locator('.dialog--sheet')
    await expect(sheet).toBeVisible()
    const box = await sheet.boundingBox()
    expect(box?.x).toBe(0)
    expect(box?.y).toBe(0)
    expect(box?.width).toBe(360)
    expect(box?.height).toBe(740)
    await expect(sheet.getByRole('button', { name: 'Save' })).toBeInViewport()
  })
})
