import { expect, test } from '../fixtures'

/**
 * Flow, not a bug: an open instance has one space that cannot be shared or
 * added to, so it shows no space switcher and no Spaces section in Settings
 * (doc/gui/navigation.md, "The space switcher"; doc/gui/settings.md,
 * "Spaces"; doc/gui/spaces.md, "Space page"). The specs that need accounts are in tests/sign-in/spaces-ways-in.spec.ts.
 * Issue: #234
 */

test('an open instance shows no space switcher and no Spaces section', async ({ page }) => {
  await page.goto('/s/my-space/')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
  await expect(page.locator('.space-switcher')).toHaveCount(0)

  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Account' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Spaces' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '+ New space' })).toHaveCount(0)
})

test('an open instance has no space page and no delete page: both show Not Found', async ({ page }) => {
  for (const path of ['/s/my-space/space', '/s/my-space/space/delete']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: `Nothing lives at ${path}` })).toBeVisible()
  }
})
