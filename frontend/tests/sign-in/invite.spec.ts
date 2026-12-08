import { expect, failedRequest, test } from '../fixtures'
import type { Browser, Page } from '../fixtures'
import { createAccount, PASSWORD, uniqueUsername } from './instance'

/**
 * Flow, not a bug: the invite page (doc/gui/sign-in.md, "Invite page"; the
 * set-password page it mirrors is in set-password.spec.ts). An admin creates an
 * invite in Settings, and a second browser uses it. Runs against its own
 * instance (pnpm test:sign-in).
 * Issue: #226
 */

/**
 * An admin in a browser of its own (not the test's page, which plays the person
 * invited) creates an invite in Settings → Instance, through the UI: the link it shows.
 */
async function adminCreatesInvite(browser: Browser): Promise<string> {
  const admin = uniqueUsername('admin')
  await createAccount(admin, { admin: true })
  const adminContext = await browser.newContext()
  try {
    const adminPage = await adminContext.newPage()
    await adminPage.goto('/sign-in')
    await adminPage.getByLabel('Username').fill(admin)
    await adminPage.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await adminPage.getByRole('button', { name: 'Sign in' }).click()
    await expect(adminPage.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()
    await adminPage.goto('/settings')
    await adminPage.getByRole('button', { name: 'Create invite' }).click()
    return await adminPage.getByRole('dialog').getByLabel('Link').inputValue()
  } finally {
    await adminContext.close()
  }
}

/** The Username, Password and Repeat fields filled, nothing sent yet. */
async function fillForm(page: Page, username: string, password = PASSWORD, repeat = password) {
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Repeat').fill(repeat)
}

test('an invite lets the person pick a username and password, signs the browser in, and is used up', async ({ page, browser, expectErrors }) => {
  const link = await adminCreatesInvite(browser)
  const token = link.split('#')[1]
  const requestUrls: string[] = []
  page.on('request', request => requestUrls.push(request.url()))
  // The page asks whether this browser is already signed in: it is not.
  expectErrors(failedRequest('/api/session', 401))

  await page.goto(link)
  await expect(page.getByText('You are invited to this OpenMaintenance.')).toBeVisible()
  // No navbar or tab bar on this page.
  await expect(page.getByRole('link', { name: 'Dashboard' })).toHaveCount(0)
  await expect(page.getByLabel('Username')).toHaveAttribute('autocomplete', 'username')
  await expect(page.getByLabel('Username')).toHaveAttribute('autocapitalize', 'off')
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('autocomplete', 'new-password')
  await expect(page.getByLabel('Repeat')).toHaveAttribute('autocomplete', 'new-password')
  await expect(page.getByText('3 to 32 characters: a–z, 0–9, . _ -')).toBeVisible()
  await expect(page.getByText('At least 12 characters.')).toBeVisible()

  // Capitals are accepted; the account is stored in lower case.
  const username = uniqueUsername('Newcomer')
  await fillForm(page, username)
  await page.getByRole('button', { name: 'Create account' }).click()

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()
  // The browser is signed in, as a member.
  await page.goto('/settings')
  await expect(page.getByText(`Signed in as ${username.toLowerCase()}`, { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Instance' })).toHaveCount(0)
  // The token stayed after the #: it was in no request line (set-password has the same rule).
  expect(requestUrls.filter(url => url.includes(token))).toEqual([])

  // The invite was used once: it is gone, whoever opens it (here, a browser that is signed in).
  expectErrors(failedRequest('/api/invite/lookup', 404))
  await page.goto(link)
  await expect(page.getByText(`This invite has expired or was already used. Ask the person who sent it for a new one.`)).toBeVisible()
  await expect(page.getByLabel('Username')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0)
})

test('a username that is taken stays on the page, under the username, and the link stays valid', async ({ page, browser, expectErrors }) => {
  const taken = uniqueUsername('taken')
  await createAccount(taken)
  const link = await adminCreatesInvite(browser)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/invite', 400))
  await page.goto(link)

  // Whatever the case: usernames are unique in any case.
  await fillForm(page, taken.toUpperCase())
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('This username is taken.')).toBeVisible()
  await expect(page).toHaveURL(/\/invite#/)
  await expect(page.getByLabel('Username')).toHaveValue(taken.toUpperCase())

  const username = uniqueUsername('free')
  await page.getByLabel('Username').fill(username)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()
})

test('a password the server refuses shows its reason under the fields, and the link stays valid', async ({ page, browser, expectErrors }) => {
  const link = await adminCreatesInvite(browser)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/invite', 400))
  await page.goto(link)

  // The account's own username, whatever the case, is refused by the server.
  const username = uniqueUsername('rule') + '-account'
  await fillForm(page, username, username.toUpperCase())
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.locator('.flash--error')).toBeVisible()
  await expect(page).toHaveURL(/\/invite#/)

  await fillForm(page, username)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()
})

test('the browser checks the username and the two passwords before sending anything', async ({ page, browser, expectErrors }) => {
  const link = await adminCreatesInvite(browser)
  expectErrors(failedRequest('/api/session', 401))
  await page.goto(link)
  const create = page.getByRole('button', { name: 'Create account' })

  await fillForm(page, 'bad name!')
  await create.click()
  await expect(page.getByText('A username has 3 to 32 characters: a–z, 0–9, . _ -')).toBeVisible()

  await fillForm(page, 'ab')
  await create.click()
  await expect(page.getByText('A username has 3 to 32 characters: a–z, 0–9, . _ -')).toBeVisible()

  await fillForm(page, uniqueUsername('check'), PASSWORD, PASSWORD + '!')
  await create.click()
  await expect(page.getByText('The two passwords do not match.')).toBeVisible()

  await fillForm(page, uniqueUsername('check'), 'short', 'short')
  await create.click()
  await expect(page.getByText('The password must be at least 12 characters.')).toBeVisible()
  await expect(page).toHaveURL(/\/invite#/)
})

test('an unknown invite shows only the expired message, with no form', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/invite/lookup', 404))
  await page.goto('/invite#not-a-real-token')
  await expect(page.getByText('This invite has expired or was already used. Ask the person who sent it for a new one.')).toBeVisible()
  await expect(page.getByLabel('Username')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0)
})

test('a page opened without a token shows the expired message', async ({ page }) => {
  await page.goto('/invite')
  await expect(page.getByText('This invite has expired or was already used.')).toBeVisible()
  await expect(page.getByLabel('Username')).toHaveCount(0)
})

test('a browser that is signed in offers to sign out before the invite is used', async ({ page, browser, expectErrors }) => {
  const member = uniqueUsername('already')
  await createAccount(member)
  const link = await adminCreatesInvite(browser)
  expectErrors(failedRequest('/api/session', 401))
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(member)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()

  await page.goto(link)
  await expect(page.getByText(`You are signed in as ${member}. Sign out to use this invite.`)).toBeVisible()
  await expect(page.getByLabel('Username')).toHaveCount(0)

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Username')).toBeVisible()
  await expect(page).toHaveURL(/\/invite#/)
  await expect(page.getByText('You are signed in as')).toHaveCount(0)
})
