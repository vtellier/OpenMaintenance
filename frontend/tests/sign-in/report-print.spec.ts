import { apiPost, expect, failedRequest, test } from '../fixtures'
import { createAccount, PASSWORD, uniqueUsername } from './instance'

/**
 * Bug: for an account in two or more spaces, the space switcher printed
 * at the top of the equipment report (doc/gui/report.md, "Print layout").
 * In the new look a phone width shows the switcher only as the title of
 * Home's header, and the print stylesheet hides the navigation and the
 * header (doc/gui/navigation.md, "The space switcher"). The open instance
 * has no switcher, so this runs against the sign-in specs' instance
 * (pnpm test:sign-in).
 * Issue: #305, #319
 */

// The first account an instance gets owns the open instance's space: make one
// that does not matter before any spec runs, so this spec also passes alone.
test.beforeAll(async () => {
  await createAccount(uniqueUsername('seed'))
})

test('the report prints without the space switcher for an account in two spaces', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const username = uniqueUsername('print')
  await createAccount(username)
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

  const slug = (await apiPost(page, '/spaces', { name: 'Print One' })).slug
  await apiPost(page, '/spaces', { name: 'Print Two' })
  const eq = await apiPost(page, `/spaces/${slug}/equipments`, { name: 'Print Winch' })

  // About the width of a portrait page.
  await page.setViewportSize({ width: 700, height: 1000 })

  // At a phone width the switcher is the title of Home's header.
  await page.goto(`/s/${slug}/`)
  await expect(page.locator('.home-header').getByRole('button', { name: 'Print One' })).toBeVisible()

  // The other pages do not show it, the report included.
  await page.goto(`/s/${slug}/equipments/${eq.id}/report`)
  await expect(page.getByRole('button', { name: 'Print One' })).toHaveCount(0)

  await page.emulateMedia({ media: 'print' })

  await expect(page.getByRole('article', { name: 'Report document' })).toBeVisible()
  // Nothing of the navigation or Home's header prints, the switcher included.
  await expect(page.locator('.navbar-desktop')).toBeHidden()
  await expect(page.locator('.navbar-mobile')).toBeHidden()
  await expect(page.locator('.home-header')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Print One' })).toHaveCount(0)
})
