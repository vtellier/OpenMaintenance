import { expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { createAccount, PASSWORD, uniqueUsername } from './instance'

/**
 * Flow, not a bug: Settings → Account and the Change password page
 * (doc/gui/settings.md). Runs against its own instance (pnpm test:sign-in).
 * The instance counts failed sign-ins and failed current passwords per client
 * address for the whole suite, so only one spec here types a wrong password
 * for real.
 * Issue: #45
 */

async function signedIn(page: Page, username: string, password = PASSWORD) {
  // The sign-in page's own check of the session answers 401 before the form shows.
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()
}

test('Account names the signed-in account, and marks an admin', async ({ page, expectErrors }) => {
  const admin = uniqueUsername('admin')
  const member = uniqueUsername('member')
  await createAccount(admin, { admin: true })
  await createAccount(member)
  expectErrors(failedRequest('/api/session', 401))

  await signedIn(page, admin)
  await page.goto('/settings')
  await expect(page.getByText(`Signed in as ${admin} · admin`)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Change password' })).toBeVisible()
  await expect(page.getByText('Anyone who can reach this app can use it.')).toHaveCount(0)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/sign-in$/)

  await signedIn(page, member)
  await page.goto('/settings')
  await expect(page.getByText(`Signed in as ${member}`, { exact: true })).toBeVisible()
})

test('Sign out ends the session at once, with no confirmation', async ({ page, expectErrors }) => {
  const username = uniqueUsername('signout')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/sign-in$/)

  // The session is gone: any page now goes back to the sign-in page.
  expectErrors(failedRequest(/^\/api\//, 401))
  await page.goto('/history')
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fhistory$/)
})

test('Change password: success goes back to Settings and signs the other devices out', async ({ page, browser, expectErrors }) => {
  const username = uniqueUsername('change')
  await createAccount(username)
  const newPassword = 'a brand new passphrase'
  expectErrors(failedRequest(/^\/api\//, 401))
  await signedIn(page, username)

  // A second device, signed in with the same account.
  const otherContext = await browser.newContext()
  const other = await otherContext.newPage()
  await signedIn(other, username)

  await page.goto('/settings')
  await page.getByRole('link', { name: 'Change password' }).click()
  await expect(page).toHaveURL(/\/settings\/password$/)
  await expect(page.getByLabel('Current password')).toHaveAttribute('autocomplete', 'current-password')
  await expect(page.getByLabel('New password')).toHaveAttribute('autocomplete', 'new-password')
  await expect(page.getByLabel('Repeat')).toHaveAttribute('autocomplete', 'new-password')
  await expect(page.getByText('At least 12 characters.')).toBeVisible()

  await page.getByLabel('Current password').fill(PASSWORD)
  await page.getByLabel('New password').fill(newPassword)
  await page.getByLabel('Repeat').fill(newPassword)
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(page).toHaveURL(/\/settings(\?.*)?$/)
  await expect(page.getByText('Password changed. Your other devices are signed out.')).toBeVisible()
  // This session stays.
  await expect(page.getByText(`Signed in as ${username}`)).toBeVisible()
  // The message is for this visit only.
  await page.reload()
  await expect(page.getByText(`Signed in as ${username}`)).toBeVisible()
  await expect(page.getByText('Password changed.')).toHaveCount(0)

  // The other device is signed out: its next API call goes to the sign-in page.
  await other.goto('/history')
  await expect(other).toHaveURL(/\/sign-in\?next=%2Fhistory$/)
  await otherContext.close()

  // The new password signs in.
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/sign-in$/)
  await signedIn(page, username, newPassword)
})

test('Change password: a wrong current password is said and cleared, a rule shows its reason', async ({ page, expectErrors }) => {
  const username = uniqueUsername('changebad')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/account/password', 400))
  await signedIn(page, username)
  await page.goto('/settings/password')

  await page.getByLabel('Current password').fill('definitely not it')
  await page.getByLabel('New password').fill('a brand new passphrase')
  await page.getByLabel('Repeat').fill('a brand new passphrase')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('The current password is wrong.')).toBeVisible()
  await expect(page.getByLabel('Current password')).toHaveValue('')
  await expect(page).toHaveURL(/\/settings\/password$/)

  // The server checks the rules after the current password: the username is refused.
  await page.getByLabel('Current password').fill(PASSWORD)
  await page.getByLabel('New password').fill(username.toUpperCase().padEnd(12, 'X'))
  await page.getByLabel('Repeat').fill(username.toUpperCase().padEnd(12, 'X'))
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.flash--error')).toBeVisible()
  await expect(page.getByText('The current password is wrong.')).toHaveCount(0)
})

test('Change password: the browser checks the two new fields first', async ({ page, expectErrors }) => {
  const username = uniqueUsername('changecheck')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)
  await page.goto('/settings/password')

  await page.getByLabel('Current password').fill(PASSWORD)
  await page.getByLabel('New password').fill('a brand new passphrase')
  await page.getByLabel('Repeat').fill('another passphrase')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('The two passwords do not match.')).toBeVisible()
})

test('Change password: Back returns to Settings', async ({ page, expectErrors }) => {
  const username = uniqueUsername('changeback')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)
  await page.goto('/settings/password')
  await page.getByRole('link', { name: '← Back' }).click()
  await expect(page).toHaveURL(/\/settings$/)
})

test('Change password without a session opens the sign-in page, which returns to it', async ({ page, expectErrors }) => {
  const username = uniqueUsername('changeout')
  await createAccount(username)
  expectErrors(failedRequest(/^\/api\//, 401))

  await page.goto('/settings/password')
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings%2Fpassword$/)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/settings\/password$/)
  await expect(page.getByLabel('Current password')).toBeVisible()
})
