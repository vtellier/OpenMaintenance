import { expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { createAccount, PASSWORD, uniqueUsername } from './instance'

/**
 * Flow, not a bug: Settings → Instance, for admins only: Accounts, Invites,
 * Backup, and the update status of About (doc/gui/settings.md, "Instance";
 * doc/accounts.md, "Admins"). Runs against its own instance (pnpm test:sign-in).
 * The open instance's side (Backup and the update status, no Accounts) is in
 * tests/non-regression/account-open-instance.spec.ts.
 * Issue: #226
 */

async function signedIn(page: Page, username: string) {
  // The sign-in page's own check of the session answers 401 before the form shows.
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
}

test('an account that is not an admin sees no Instance section and no update status', async ({ page, expectErrors }) => {
  const member = uniqueUsername('member')
  // The first account of an instance is an admin whatever the flags say.
  await createAccount(uniqueUsername('admin'), { admin: true })
  await createAccount(member)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, member)

  await page.goto('/settings')
  await expect(page.getByText(`Signed in as ${member}`, { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'About' })).toBeVisible()
  await expect(page.getByText('MIT License')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Instance' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Backup' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Accounts' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Invites' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Check for updates' })).toHaveCount(0)
})

test('an admin sees the Instance section, with Backup, and the update check in About', async ({ page, expectErrors }) => {
  const admin = uniqueUsername('admin')
  await createAccount(admin, { admin: true })
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, admin)

  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Instance' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Invites' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Backup' })).toBeVisible()
  await expect(page.getByText('Status:')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Check for updates' })).toBeVisible()
})
