import { expect, test } from '../fixtures'

/**
 * Flow, not a bug: on an open instance (no account) Settings shows the note
 * that says how to turn sign-in on, the sign-in page goes straight to `next`,
 * and Change password and Second factor go back to Settings
 * (doc/gui/settings.md, "Account" and "Second factor page"; doc/gui/sign-in.md,
 * "Not needed"). The signed-in side runs against its own
 * instance: tests/sign-in/.
 * Issue: #45 (the Instance section: #226; the Second factor page: #306; AI agents: #371)
 */

test('Settings tells an open instance how to require sign-in', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Account' })).toBeVisible()
  await expect(page.getByText('Anyone who can reach this app can use it.')).toBeVisible()
  await expect(page.getByText('openmaintenance account add <name> --admin')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Change password' })).toHaveCount(0)
})

test('the sign-in page of an open instance goes straight to next', async ({ page }) => {
  await page.goto('/sign-in?next=%2Fhistory')
  await expect(page).toHaveURL(/\/history$/)
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible()
})

test('the sign-in page of an open instance refuses a next on another site', async ({ page }) => {
  await page.goto('/sign-in?next=%2F%2Fevil.example')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'My space' })).toBeVisible()
})

test('Change password goes back to Settings on an open instance', async ({ page }) => {
  await page.goto('/settings/password')
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
})

test('the Second factor page goes back to Settings on an open instance', async ({ page }) => {
  await page.goto('/settings/second-factor')
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
})

test('on an open instance the Instance section holds only Backup, and About keeps the update check', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Instance' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Backup' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Check for updates' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Accounts' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Invites' })).toHaveCount(0)
})

test('Settings tells an open instance that AI agents need an account, and their page goes back', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByText('AI agents, such as Claude or Mistral, need an account to connect.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'AI agents' })).toHaveCount(0)

  await page.goto('/settings/agents')
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
})
