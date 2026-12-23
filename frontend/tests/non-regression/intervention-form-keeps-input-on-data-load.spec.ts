import { expect, test } from '../fixtures'

/**
 * Bug: the full intervention form was rebuilt, losing what the user typed,
 * when the page's data arrived while it was open, e.g. a slow first load
 * of the History page (issue #73, PR #98 review).
 * Fixed in: open
 */
test('what the user typed survives the page data arriving while the form is open', async ({ page }) => {
  // Hold the History page's task list back until the form is open and filled.
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let requests = 0
  await page.route('**/api/spaces/my-space/tasks*', async route => {
    requests++
    await held
    await route.continue()
  })

  await page.goto('/s/my-space/history')
  await page.getByRole('button', { name: '+ Log intervention' }).click()
  const comments = page.locator('.modal').getByPlaceholder('Optional notes')
  await comments.fill('Typed before the data arrived')

  expect(requests, 'the task list was held back').toBeGreaterThan(0)
  release()
  await expect(page.getByText('Loading...')).toHaveCount(0)

  await expect(comments).toHaveValue('Typed before the data arrived')
})
