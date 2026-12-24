import { expect, failedRequest, test } from '../fixtures'
import { createAccount, createAccountWithSpace, PASSWORD, uniqueUsername } from './instance'

/**
 * Flow, not a bug: the 401 redirect and the sign-in page (doc/gui/sign-in.md,
 * "Sign-in page"). The 429, 403 and no-answer outcomes are in
 * sign-in-failures.spec.ts. Runs against its own instance (pnpm test:sign-in).
 * The instance counts failed sign-ins per client address for every spec, so
 * only one spec of this suite types a wrong password for real.
 * Issue: #45
 */

test('an API call that answers 401 loads the sign-in page, and signing in returns to the page', async ({ page, expectErrors }) => {
  const username = uniqueUsername('redirect')
  await createAccountWithSpace(username)
  expectErrors(failedRequest(/^\/api\//, 401))

  await page.goto('/equipments?filter=all')
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fequipments%3Ffilter%3Dall$/)
  // No navbar or tab bar on the sign-in page.
  await expect(page.getByRole('link', { name: 'Home' })).toHaveCount(0)

  await page.getByLabel('Username').fill(username.toUpperCase())
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  // The old address moves under the space, its query string kept.
  await expect(page).toHaveURL(/\/s\/[^/]+\/equipments\?filter=all$/)
  await expect(page.getByRole('heading', { name: 'Equipment', exact: true })).toBeVisible()
})

test('wrong credentials say so, clear the password and stay on the page', async ({ page, expectErrors }) => {
  const username = uniqueUsername('wrong')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))

  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill('not the right password')
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page.getByText('Wrong username or password.')).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
  await expect(page).toHaveURL(/\/sign-in$/)
  await expect(page.getByLabel('Username')).toHaveValue(username)
})

test('Enter submits, and the password can be shown and hidden', async ({ page, expectErrors }) => {
  const username = uniqueUsername('enter')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))

  await page.goto('/sign-in')
  await expect(page.getByLabel('Username')).toHaveAttribute('autocomplete', 'username')
  const password = page.getByLabel('Password', { exact: true })
  await expect(password).toHaveAttribute('autocomplete', 'current-password')
  await expect(password).toHaveAttribute('type', 'password')

  await password.fill(PASSWORD)
  await page.getByRole('button', { name: 'Show password' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Hide password' }).click()
  await expect(password).toHaveAttribute('type', 'password')

  await page.getByLabel('Username').fill(username)
  await password.press('Enter')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('a next on another site is ignored: the browser lands on the Dashboard', async ({ page, expectErrors }) => {
  const username = uniqueUsername('unsafe')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))

  await page.goto('/sign-in?next=%2F%2Fevil.example%2Fphish')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('the sign-in page of a signed-in browser goes straight to next', async ({ page, expectErrors }) => {
  const username = uniqueUsername('already')
  await createAccountWithSpace(username)
  expectErrors(failedRequest('/api/session', 401))

  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  // The account's space is named Home: its name is the h1 of its Home.
  await expect(page.getByRole('heading', { name: 'Home', exact: true, level: 1 })).toBeVisible()

  await page.goto('/sign-in?next=%2Fhistory')
  await expect(page).toHaveURL(/\/history$/)
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible()
})

test('the sign-in page says to ask the operator for a forgotten password', async ({ page, expectErrors }) => {
  await createAccount(uniqueUsername('forgot'))
  expectErrors(failedRequest('/api/session', 401))

  await page.goto('/sign-in')
  await expect(page.getByText('Forgot your password? Ask the person who runs this OpenMaintenance.')).toBeVisible()
  await expect(page.getByRole('link', { name: /forgot/i })).toHaveCount(0)
})
