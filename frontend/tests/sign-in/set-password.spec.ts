import { expect, failedRequest, test } from '../fixtures'
import { addAccount, PASSWORD, resetPassword, uniqueUsername } from './instance'

/**
 * Flow, not a bug: the set-password page (doc/gui/sign-in.md, "Set-password
 * page"). Runs against its own instance (pnpm test:sign-in).
 * Issue: #45
 */

test('a link lets the person choose a password, and signs the browser in', async ({ page, expectErrors }) => {
  const username = uniqueUsername('choose')
  const token = addAccount(username)

  await page.goto(`/set-password#${token}`)
  await expect(page.getByText(`Choose a password for ${username}`)).toBeVisible()
  // No navbar or tab bar on this page.
  await expect(page.getByRole('link', { name: 'Dashboard' })).toHaveCount(0)
  await expect(page.getByLabel('New password')).toHaveAttribute('autocomplete', 'new-password')
  await expect(page.getByLabel('Repeat')).toHaveAttribute('autocomplete', 'new-password')
  await expect(page.getByText('At least 12 characters.')).toBeVisible()

  await page.getByLabel('New password').fill(PASSWORD)
  await page.getByLabel('Repeat').fill(PASSWORD)
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()

  // The browser is signed in: the API answers, with no redirect.
  await page.goto('/settings')
  await expect(page.getByText(`Signed in as ${username}`)).toBeVisible()

  // The link was used once: it is gone.
  expectErrors(failedRequest('/api/set-password/lookup', 404))
  await page.goto(`/set-password#${token}`)
  await expect(page.getByText('This link has expired or was already used.')).toBeVisible()
})

test('the browser checks the two fields before sending anything', async ({ page }) => {
  const token = addAccount(uniqueUsername('browsercheck'))
  await page.goto(`/set-password#${token}`)

  await page.getByLabel('New password').fill(PASSWORD)
  await page.getByLabel('Repeat').fill(PASSWORD + '!')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('The two passwords do not match.')).toBeVisible()

  await page.getByLabel('New password').fill('short')
  await page.getByLabel('Repeat').fill('short')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('The password must be at least 12 characters.')).toBeVisible()
  await expect(page).toHaveURL(/\/set-password#/)
})

test("a rule the server checks shows its reason, and the link stays valid", async ({ page, expectErrors }) => {
  const username = uniqueUsername('serverrule') + '-account'
  const token = addAccount(username)
  expectErrors(failedRequest('/api/set-password', 400))
  await page.goto(`/set-password#${token}`)

  // The account's own username, whatever the case, is refused by the server.
  await page.getByLabel('New password').fill(username.toUpperCase())
  await page.getByLabel('Repeat').fill(username.toUpperCase())
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.flash--error')).toBeVisible()
  await expect(page).toHaveURL(/\/set-password#/)

  await page.getByLabel('New password').fill(PASSWORD)
  await page.getByLabel('Repeat').fill(PASSWORD)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('an unknown link shows only the expired message, with no form', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/set-password/lookup', 404))
  await page.goto('/set-password#not-a-real-token')
  await expect(page.getByText('This link has expired or was already used. Ask the person who runs this OpenMaintenance for a new one.')).toBeVisible()
  await expect(page.getByLabel('New password')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
})

test('a page opened without a token shows the expired message', async ({ page }) => {
  await page.goto('/set-password')
  await expect(page.getByText('This link has expired or was already used.')).toBeVisible()
  await expect(page.getByLabel('New password')).toHaveCount(0)
})

test('a new link cancels the previous one', async ({ page, expectErrors }) => {
  const username = uniqueUsername('cancelled')
  const first = addAccount(username)
  resetPassword(username)
  expectErrors(failedRequest('/api/set-password/lookup', 404))
  await page.goto(`/set-password#${first}`)
  await expect(page.getByText('This link has expired or was already used.')).toBeVisible()
})
