import { expect, failedRequest, test } from '../fixtures'
import { createAccountWithSpace, PASSWORD, sessionCookie, uniqueUsername, setAccountLocale } from './instance'
import { API } from '../target'

/**
 * Flow, not a bug: Account/browser locale precedence (slice 3 of #390).
 * The account's choice wins over the browser's saved choice.
 * The account choice is copied to the browser when the session is read.
 * First paint uses the browser copy; if the account differs, the page switches once.
 * After signing out, the browser keeps its copy.
 * An account with no choice follows the browser.
 * No detected values are saved.
 * 
 * Issue: #390
 */

test('account locale follows the signed-in account (French) over browser saved English', async ({ page, expectErrors }) => {
  // Create an account with French locale
  const username = uniqueUsername('locale-fr')
  const slug = await createAccountWithSpace(username)
  await setAccountLocale(username, 'fr', 'FR')
  expectErrors(failedRequest('/api/session', 401))

  // Start with browser set to English (no saved choice, so defaults to English)
  // Clear any existing locale storage
  await page.goto('/sign-in')
  await page.evaluate(() => {
    localStorage.removeItem('openmaintenance:locale:language')
    localStorage.removeItem('openmaintenance:locale:region')
  })

  // Sign in
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  // Wait for the dashboard to load
  await expect(page.getByRole('heading', { name: 'Home', exact: true, level: 1 })).toBeVisible()

  // Check that the locale has switched to French
  // The html lang attribute should be 'fr'
  await expect(page.evaluate(() => document.documentElement.lang)).resolves.toBe('fr')

  // Check that the browser storage now has French
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:language'))).resolves.toBe('fr')
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:region'))).resolves.toBe('FR')
})

test('account locale with no choice follows the browser saved choice', async ({ page, expectErrors }) => {
  // Create an account with no locale choice (null)
  const username = uniqueUsername('locale-null')
  const slug = await createAccountWithSpace(username)
  // Don't set any locale - it should be null by default
  expectErrors(failedRequest('/api/session', 401))

  // Set browser to French
  await page.goto('/sign-in')
  await page.evaluate(() => {
    localStorage.setItem('openmaintenance:locale:language', 'fr')
    localStorage.setItem('openmaintenance:locale:region', 'FR')
  })

  // Sign in
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  // Wait for the dashboard to load
  await expect(page.getByRole('heading', { name: 'Home', exact: true, level: 1 })).toBeVisible()

  // Check that the locale stays as French (browser choice, since account has no choice)
  await expect(page.evaluate(() => document.documentElement.lang)).resolves.toBe('fr')

  // Check that the browser storage still has French (not overwritten by null)
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:language'))).resolves.toBe('fr')
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:region'))).resolves.toBe('FR')
})

test('browser locale preserved after signing out', async ({ page, expectErrors }) => {
  // Create an account with French locale
  const username = uniqueUsername('locale-signout')
  const slug = await createAccountWithSpace(username)
  await setAccountLocale(username, 'fr', 'FR')
  expectErrors(failedRequest('/api/session', 401))

  // Start fresh
  await page.goto('/sign-in')
  await page.evaluate(() => {
    localStorage.removeItem('openmaintenance:locale:language')
    localStorage.removeItem('openmaintenance:locale:region')
  })

  // Sign in
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  // Wait for the dashboard to load
  await expect(page.getByRole('heading', { name: 'Home', exact: true, level: 1 })).toBeVisible()

  // Check that the locale has switched to French
  await expect(page.evaluate(() => document.documentElement.lang)).resolves.toBe('fr')
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:language'))).resolves.toBe('fr')

  // Sign out: navigate to Settings first where the Sign out button is visible
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Déconnexion', exact: true }).click()

  // Wait for sign out to complete
  await expect(page).toHaveURL(/\/sign-in$/) 
  // The sign-in page should still be in French because browser storage was preserved
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:language'))).resolves.toBe('fr')
})

test('first paint uses browser English before account French switch (issue #390)', async ({ page, context, expectErrors }) => {
  const username = uniqueUsername('locale-first-paint')
  await createAccountWithSpace(username)
  await setAccountLocale(username, 'fr', 'FR')

  // Set browser to English, sign in normally
  await context.addInitScript(() => {
    localStorage.setItem('openmaintenance:locale:language', 'en')
    localStorage.setItem('openmaintenance:locale:region', 'US')
  })
  expectErrors(failedRequest('/api/session', 401))
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Home', exact: true, level: 1 })).toBeVisible()

  // Reset browser locale to English while keeping session
  await page.evaluate(() => {
    localStorage.setItem('openmaintenance:locale:language', 'en')
    localStorage.setItem('openmaintenance:locale:region', 'US')
  })

  // Navigate to /settings - first paint must be English
  const nav = page.goto('/settings')

  // First paint must use browser English before session-based switch
  // With old code: session fetch blocks before paint, so first paint is French (wrong)
  // With fixed code: first paint is English, then switches to French (correct)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')

  // Wait for navigation to complete and switch to French
  await nav
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
})

test('one account choice does not leak to another', async ({ page, expectErrors }) => {
  // Create two accounts with different locales
  const usernameFr = uniqueUsername('locale-leak-fr')
  const usernameEn = uniqueUsername('locale-leak-en')
  await createAccountWithSpace(usernameFr)
  await createAccountWithSpace(usernameEn)
  await setAccountLocale(usernameFr, 'fr', 'FR')
  await setAccountLocale(usernameEn, 'en', 'US')
  expectErrors(failedRequest('/api/session', 401))

  // Start fresh
  await page.goto('/sign-in')
  await page.evaluate(() => {
    localStorage.removeItem('openmaintenance:locale:language')
    localStorage.removeItem('openmaintenance:locale:region')
  })

  // Sign in as French account
  await page.getByLabel('Username').fill(usernameFr)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Home', exact: true, level: 1 })).toBeVisible()
  await expect(page.evaluate(() => document.documentElement.lang)).resolves.toBe('fr')
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:language'))).resolves.toBe('fr')

  // Sign out: navigate to Settings first where the Sign out button is visible
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Déconnexion', exact: true }).click()
  await expect(page).toHaveURL(/\/sign-in$/) 

  // Sign in as English account
  await page.getByLabel("Nom d'utilisateur").fill(usernameEn)
  await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Connexion', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Home', exact: true, level: 1 })).toBeVisible()

  // Should switch to English (account choice wins over browser's French)
  await expect(page.evaluate(() => document.documentElement.lang)).resolves.toBe('en')
  // Browser storage should now have English
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:language'))).resolves.toBe('en')
})

test("an account's region that is not its language's usual one writes dates and hours at once", async ({ page, expectErrors }) => {
  const username = uniqueUsername('locale-en-fr')
  const slug = await createAccountWithSpace(username)
  await setAccountLocale(username, 'en', 'FR')
  const created = await fetch(`${API}/spaces/${slug}/equipments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: await sessionCookie(username) },
    body: JSON.stringify({ name: 'Volvo', tracks_hours: true, hours: 12500 }),
  })
  expect(created.status).toBe(201)
  expectErrors(failedRequest('/api/session', 401))

  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Home', exact: true, level: 1 })).toBeVisible()

  await expect.poll(() => page.evaluate(() => localStorage.getItem('openmaintenance:locale:region'))).toBe('FR')
  await expect(page.locator('.home-header__date')).toHaveText(/^[A-Z][a-z]+day,? \d{1,2} [A-Z][a-z]+$/)
  await expect(page.locator('.hour-meters__reading')).toHaveText(/^12\u202f500\u00a0h/)
})

test('an account that chose only its region leaves the language unsaved', async ({ page, expectErrors }) => {
  const username = uniqueUsername('locale-region-only')
  await createAccountWithSpace(username)
  await setAccountLocale(username, null, 'FR')
  expectErrors(failedRequest('/api/session', 401))

  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect.poll(() => page.evaluate(() => localStorage.getItem('openmaintenance:locale:region'))).toBe('FR')
  await expect(page.locator('.home-header__date')).toHaveText(/^[A-Z][a-z]+day,? \d{1,2} [A-Z][a-z]+$/)
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:language'))).resolves.toBeNull()
})

test('an account that chose only its language keeps the browser region and leaves it unsaved', async ({ page, expectErrors }) => {
  const username = uniqueUsername('locale-language-only')
  const slug = await createAccountWithSpace(username)
  await setAccountLocale(username, 'fr', null)
  const created = await fetch(`${API}/spaces/${slug}/equipments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: await sessionCookie(username) },
    body: JSON.stringify({ name: 'Volvo', tracks_hours: true, hours: 12500 }),
  })
  expect(created.status).toBe(201)
  expectErrors(failedRequest('/api/session', 401))

  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page.locator('.hour-meters__reading')).toHaveText(/^12,500\u00a0h/)
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:language'))).resolves.toBe('fr')
  await expect(page.evaluate(() => localStorage.getItem('openmaintenance:locale:region'))).resolves.toBeNull()
})
