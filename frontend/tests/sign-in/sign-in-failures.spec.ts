import { expect, failedRequest, test } from '../fixtures'
import { createAccount, uniqueUsername } from './instance'

/**
 * Flow, not a bug: what the sign-in page says when the server refuses it
 * (doc/gui/sign-in.md, "Outcomes"). The refusals are stubbed: the instance
 * counts real failed sign-ins per client address across the whole suite, and
 * the backend rules behind them are pinned in the Go tests.
 * Issue: #45
 */

async function signInWith(page: import('../fixtures').Page, username: string) {
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill('some password here')
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test('too many attempts says how long to wait, rounded up to whole minutes', async ({ page, expectErrors }) => {
  const username = uniqueUsername('toomany')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/session', 429))
  await page.route('**/api/session', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 429, headers: { 'Retry-After': '61' }, json: { error: 'too many attempts' } })
    : route.fallback())

  await signInWith(page, username)
  await expect(page.getByText('Too many attempts. Try again in 2 minutes.')).toBeVisible()
  // The typed password stays: only a wrong password clears it.
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('some password here')
})

test('plain HTTP from a public address says to use HTTPS', async ({ page, expectErrors }) => {
  const username = uniqueUsername('plainhttp')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/session', 403))
  await page.route('**/api/session', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 403, json: { error: 'Use HTTPS to sign in: your password would cross the network unencrypted.' } })
    : route.fallback())

  await signInWith(page, username)
  await expect(page.getByText('Use HTTPS to sign in: your password would cross the network unencrypted.')).toBeVisible()
})

test('a server that does not answer is reported', async ({ page, expectErrors }) => {
  const username = uniqueUsername('noanswer')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/session', 'net::ERR_FAILED'))
  await page.route('**/api/session', route => route.request().method() === 'POST' ? route.abort('failed') : route.fallback())

  await signInWith(page, username)
  await expect(page.getByText('⚠ Could not reach the OpenMaintenance server.')).toBeVisible()
})

test('Sign in is disabled and reads "Signing in…" while the request runs', async ({ page, expectErrors }) => {
  const username = uniqueUsername('slow')
  await createAccount(username)
  // The 401 is the stubbed answer to the sign-in, and the page's own check of the session.
  expectErrors(failedRequest('/api/session', 401))
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/session', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    await held
    return route.fulfill({ status: 401, json: { error: 'Wrong username or password' } })
  })

  await signInWith(page, username)
  await expect(page.getByRole('button', { name: 'Signing in…' })).toBeDisabled()
  release()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled()
})
