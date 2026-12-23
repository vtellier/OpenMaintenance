import { apiPost, expect, failedRequest, test } from '../fixtures'
import { createAccount, PASSWORD, uniqueUsername } from './instance'

/**
 * Bug: for an account in two or more spaces, the space switcher's bar printed
 * at the top of the equipment report (doc/gui/report.md, "Print layout"). The
 * bar shows under 1024 px, and a portrait A4 or Letter page is narrower than
 * that. The open instance has no switcher, so this runs against the sign-in
 * specs' instance (pnpm test:sign-in).
 * Issue: #305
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
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()

  const slug = (await apiPost(page, '/spaces', { name: 'Print One' })).slug
  await apiPost(page, '/spaces', { name: 'Print Two' })
  const eq = await apiPost(page, `/spaces/${slug}/equipments`, { name: 'Print Winch' })

  // About the width of a portrait page.
  await page.setViewportSize({ width: 700, height: 1000 })
  await page.goto(`/s/${slug}/equipments/${eq.id}/report`)
  await expect(page.locator('.spacebar-mobile').getByRole('button', { name: 'Print One' })).toBeVisible()

  await page.emulateMedia({ media: 'print' })

  await expect(page.getByRole('article', { name: 'Report document' })).toBeVisible()
  await expect(page.locator('.spacebar-mobile')).toBeHidden()
})
