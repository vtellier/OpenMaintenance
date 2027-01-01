import { expect, failedRequest, test } from '../fixtures'
import { API } from '../target'
import type { Page } from '../fixtures'
import { addAccount, choosePassword, createAccount, PASSWORD, uniqueUsername } from './instance'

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
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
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

/** An admin who is signed in, on Settings, with the accounts loaded. */
async function adminOnSettings(page: Page) {
  const admin = uniqueUsername('admin')
  await createAccount(admin, { admin: true })
  await signedIn(page, admin)
  await page.goto('/settings')
  await expect(accountRow(page, admin)).toBeVisible()
  return admin
}

function accountRow(page: Page, username: string) {
  return page.locator('.account-row').filter({ hasText: username })
}

test('Accounts lists every account: the own one marked, the others with their last visit and password state', async ({ page, expectErrors }) => {
  const member = uniqueUsername('pending')
  const admin = uniqueUsername('boss')
  await createAccount(admin, { admin: true })
  addAccount(member) // no password chosen yet, never signed in
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, admin)
  await page.goto('/settings')

  const own = accountRow(page, admin)
  await expect(own).toContainText(`${admin} · admin (you)`)
  await expect(own).toContainText('Last seen today')
  // The short date format of the new look ("24 Dec"), not YYYY-MM-DD.
  await expect(own).toContainText(/Created [A-Z][a-z]{2} \d{1,2}(, \d{4})?/)
  await expect(own.getByRole('button')).toHaveCount(0)

  const other = accountRow(page, member)
  await expect(other).toContainText('Password not chosen yet')
  await expect(other).toContainText('Never')
  await expect(other).not.toContainText('admin')
  await expect(other.getByRole('button', { name: `Actions for ${member}` })).toBeVisible()
})

test('Make admin asks first, Remove admin applies at once', async ({ page, expectErrors }) => {
  const member = uniqueUsername('promote')
  await createAccount(member)
  expectErrors(failedRequest('/api/session', 401))
  await adminOnSettings(page)
  const row = accountRow(page, member)

  // Cancelling leaves the account as it was.
  await row.getByRole('button', { name: `Actions for ${member}` }).click()
  await expect(page.getByRole('button', { name: 'Remove admin' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Make admin' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(`Make ${member} an admin? An admin manages every account, invites people and sees the backups.`)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row).not.toContainText('admin')

  await row.getByRole('button', { name: `Actions for ${member}` }).click()
  await page.getByRole('button', { name: 'Make admin' }).click()
  await dialog.getByRole('button', { name: 'Make admin' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row).toContainText(`${member} · admin`)

  // No confirmation to take it back.
  await row.getByRole('button', { name: `Actions for ${member}` }).click()
  await page.getByRole('button', { name: 'Remove admin' }).click()
  await expect(row).not.toContainText('admin')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('Reset password asks first, then gives a link to send, valid 24 hours, once', async ({ page, context, expectErrors }) => {
  const member = uniqueUsername('forgot')
  await createAccount(member)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  expectErrors(failedRequest('/api/session', 401))
  await adminOnSettings(page)
  const row = accountRow(page, member)

  await row.getByRole('button', { name: `Actions for ${member}` }).click()
  await page.getByRole('button', { name: 'Reset password' }).click()
  const confirm = page.getByRole('dialog')
  await expect(confirm).toContainText(`This signs ${member} out everywhere, and the current password stops working. You will get a link to send to ${member}.`)
  await confirm.getByRole('button', { name: 'Reset password' }).click()

  const dialog = page.getByRole('dialog')
  const link = dialog.getByLabel('Link')
  await expect(link).toHaveValue(/\/set-password#[A-Za-z0-9_-]+$/)
  const value = await link.inputValue()
  expect(value.startsWith(new URL(page.url()).origin + '/set-password#')).toBe(true)
  await expect(dialog).toContainText('Valid for 24 hours, once.')

  await dialog.getByRole('button', { name: 'Copy' }).click()
  await expect(dialog.getByRole('status')).toHaveText('Copied.')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(value)

  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row).toContainText('Password not chosen yet')

  // The link is a working set-password link.
  await choosePassword(value.split('#')[1], 'a brand new passphrase')
})

test('Remove asks first, in the danger style, and the account leaves the list', async ({ page, expectErrors }) => {
  const member = uniqueUsername('leaver')
  await createAccount(member)
  expectErrors(failedRequest('/api/session', 401))
  await adminOnSettings(page)
  const row = accountRow(page, member)

  await row.getByRole('button', { name: `Actions for ${member}` }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(`Remove ${member}? The account is signed out everywhere and can no longer sign in. The data stays.`)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(row).toBeVisible()

  await row.getByRole('button', { name: `Actions for ${member}` }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  const remove = dialog.getByRole('button', { name: 'Remove', exact: true })
  await expect(remove).toHaveClass(/button--danger/)
  await remove.click()
  await expect(dialog).toHaveCount(0)
  await expect(row).toHaveCount(0)
})

test('the last admin message is shown under the list, and the row stays as it was', async ({ page, expectErrors }) => {
  const other = uniqueUsername('coadmin')
  await createAccount(other, { admin: true })
  expectErrors(failedRequest('/api/session', 401), failedRequest(`/api/accounts/${other}/admin`, 409))
  await adminOnSettings(page)
  await page.route(`**/api/accounts/${other}/admin`, route => route.fulfill({
    status: 409,
    json: { error: 'The instance needs at least one admin.' },
  }))

  const row = accountRow(page, other)
  await row.getByRole('button', { name: `Actions for ${other}` }).click()
  await page.getByRole('button', { name: 'Remove admin' }).click()
  await expect(page.getByRole('alert')).toHaveText('The instance needs at least one admin.')
  await expect(row).toContainText(`${other} · admin`)
})

/** Whether the server still takes the invite behind this link. */
async function inviteIsValid(link: string): Promise<boolean> {
  const res = await fetch(`${API}/invite/lookup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: link.split('#')[1] }),
  })
  return res.status === 200
}

test('Create invite shows its link once, and the pending list can cancel it without asking', async ({ page, context, expectErrors }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  expectErrors(failedRequest('/api/session', 401))
  const admin = await adminOnSettings(page)
  const invites = page.locator('.invite-row').filter({ hasText: `by ${admin}` })
  await expect(invites).toHaveCount(0)

  await page.getByRole('button', { name: 'Create invite' }).click()
  const dialog = page.getByRole('dialog')
  const link = dialog.getByLabel('Link')
  await expect(link).toHaveValue(/\/invite#[A-Za-z0-9_-]+$/)
  const value = await link.inputValue()
  expect(value.startsWith(new URL(page.url()).origin + '/invite#')).toBe(true)
  await expect(dialog).toContainText('Valid for 7 days, once. Anyone with this link can create an account.')
  await dialog.getByRole('button', { name: 'Copy' }).click()
  await expect(dialog.getByRole('status')).toHaveText('Copied.')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(value)
  expect(await inviteIsValid(value)).toBe(true)

  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  // The token is not shown again: the list has the invite, not its link.
  await expect(invites).toHaveCount(1)
  await expect(invites).toContainText('expires in 7 days')
  await expect(invites).toContainText(/created [A-Z][a-z]{2} \d{1,2}(, \d{4})?/)
  // exact: getByLabel matches substrings of every aria-label, and the accounts
  // list holds "Actions for <name>" buttons, so an account name containing
  // "link" (the second-factor suite's factor-link, for one) would match.
  await expect(page.getByLabel('Link', { exact: true })).toHaveCount(0)

  await invites.getByRole('button', { name: 'Cancel' }).click()
  await expect(invites).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await inviteIsValid(value)).toBe(false)
})

test('Invites says when none is pending, and names a creator that was removed', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const admin = uniqueUsername('lister')
  await createAccount(admin, { admin: true })
  await page.route('**/api/invites', route => {
    if (route.request().method() !== 'GET') return route.fallback()
    return route.fulfill({ json: [] })
  })
  await signedIn(page, admin)
  await page.goto('/settings')
  await expect(page.getByText('No pending invites.')).toBeVisible()

  await page.unroute('**/api/invites')
  await page.route('**/api/invites', route => {
    if (route.request().method() !== 'GET') return route.fallback()
    return route.fulfill({ json: [{ id: 9001, created_by: null, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 3 * 86_400_000 - 1000).toISOString() }] })
  })
  await page.reload()
  const row = page.locator('.invite-row')
  await expect(row).toContainText('by a removed account')
  await expect(row).toContainText('expires in 3 days')
})

test('the Instance section fits the screen, even with the longest username and an open menu and dialog', async ({ page, expectErrors }) => {
  // 32 characters with no break opportunity, the longest a username can be.
  const longName = ('x' + Date.now().toString(36) + 'averyveryverylongusername').padEnd(32, 'z').slice(0, 32)
  await createAccount(longName)
  expectErrors(failedRequest('/api/session', 401))
  await adminOnSettings(page)
  const row = accountRow(page, longName)
  await expect(row).toBeVisible()

  const width = page.viewportSize()!.width
  const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth)
  await expect.poll(pageWidth, { message: 'the list is no wider than the screen' }).toBeLessThanOrEqual(width)

  // A button's word is never cut in two to make room for the text beside it
  // (#327): at 360 px a pending invite's Cancel stays on one line.
  await page.setViewportSize({ width: 360, height: 780 })
  await page.getByRole('button', { name: 'Create invite' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  const cancel = await page.getByRole('button', { name: 'Cancel', exact: true }).first().boundingBox()
  expect(cancel!.height).toBeLessThanOrEqual(48)
  await page.setViewportSize({ width, height: 780 })

  await row.getByRole('button', { name: `Actions for ${longName}` }).click()
  await expect(page.getByRole('button', { name: 'Reset password' })).toBeVisible()
  await expect.poll(pageWidth, { message: 'the menu is no wider than the screen' }).toBeLessThanOrEqual(width)
  const menu = await page.getByRole('button', { name: 'Reset password' }).boundingBox()
  expect(menu!.x).toBeGreaterThanOrEqual(0)
  expect(menu!.x + menu!.width).toBeLessThanOrEqual(width)

  await page.getByRole('button', { name: 'Reset password' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Reset password' }).click()
  await expect(page.getByRole('dialog').getByLabel('Link')).toBeVisible()
  await expect.poll(pageWidth, { message: 'the link dialog is no wider than the screen' }).toBeLessThanOrEqual(width)
  const dialog = await page.getByRole('dialog').locator('.link-field').boundingBox()
  expect(dialog!.x + dialog!.width).toBeLessThanOrEqual(width)
})
