import { expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { createAccountWithSpace, PASSWORD, setAccountLocale, uniqueUsername } from './instance'
import { API } from '../target'

/**
 * Flow, not a bug: the language chosen in Settings is kept in the account and
 * follows it (doc/localisation.md, "Where the choice is kept").
 * Issue: #397
 */

const savedLanguage = (page: Page) => page.evaluate(() => localStorage.getItem('openmaintenance:locale:language'))
const chosenOption = (page: Page) => page.locator('#language option:checked')
const accountLocale = async (page: Page) => {
  const { account } = await (await page.request.get(`${API}/session`)).json()
  return [account.language, account.region]
}

async function signIn(page: Page, username: string) {
  await page.goto('/sign-in')
  await page.locator('input[autocomplete="username"]').fill(username)
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD)
  await page.locator('button[type="submit"]').click()
  await expect(page.locator('.home-header__date')).toBeVisible()
}

test('a language chosen in Settings follows the account to a fresh browser', async ({ page, context, expectErrors }) => {
  const username = uniqueUsername('language-follows')
  await createAccountWithSpace(username)
  expectErrors(failedRequest('/api/session', 401))

  await signIn(page, username)
  await page.goto('/settings')
  await page.locator('#language').selectOption('es')
  await expect(page.getByRole('heading', { name: 'Apariencia' })).toBeVisible()
  await expect.poll(() => accountLocale(page)).toEqual(['es', null])

  await context.clearCookies()
  await page.evaluate(() => localStorage.clear())
  await page.goto('/sign-in')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')

  await signIn(page, username)
  await expect(page.locator('html')).toHaveAttribute('lang', 'es')
  await expect(page).toHaveTitle('Inicio | OpenMaintenance')
  await page.goto('/settings')
  await expect(chosenOption(page)).toHaveText('Español')
})

test('Automatic clears the language in the browser and the account, and keeps the region', async ({ page, expectErrors }) => {
  const username = uniqueUsername('language-automatic')
  await createAccountWithSpace(username)
  await setAccountLocale(username, 'fr', 'FR')
  expectErrors(failedRequest('/api/session', 401))

  await signIn(page, username)
  await page.goto('/settings')
  await expect(chosenOption(page)).toHaveText('Français')
  await page.locator('#language').selectOption('')

  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect.poll(() => accountLocale(page)).toEqual([null, 'FR'])
  expect(await savedLanguage(page)).toBeNull()
  await expect(page.getByText('Saved on this device only.')).toHaveCount(0)
})

test('with the account out of reach, the choice stays in the browser and the section says so', async ({ page, expectErrors }) => {
  const username = uniqueUsername('language-unreachable')
  await createAccountWithSpace(username)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/account/locale', 'net::ERR_FAILED'))

  await signIn(page, username)
  await page.goto('/settings')
  await page.route('**/api/account/locale', route => route.abort())
  await page.locator('#language').selectOption('fr')

  await expect(page.getByRole('status').filter({ hasText: 'Enregistré sur cet appareil uniquement.' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  expect(await savedLanguage(page)).toBe('fr')
  expect(await accountLocale(page)).toEqual([null, null])
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  expect(widths[0]).toBeLessThanOrEqual(widths[1])

  await page.unroute('**/api/account/locale')
  await page.locator('#language').selectOption('es')
  await expect.poll(() => accountLocale(page)).toEqual(['es', null])
  await expect(page.getByText(/Saved on this device only|Enregistré sur cet appareil|Guardado solo en este dispositivo/)).toHaveCount(0)
})

test('a language chosen before the session has answered is not undone by the account', async ({ page, expectErrors }) => {
  const username = uniqueUsername('language-early')
  await createAccountWithSpace(username)
  expectErrors(failedRequest('/api/session', 401))
  await signIn(page, username)
  await setAccountLocale(username, 'fr', null)

  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/session', async route => {
    const response = await route.fetch()
    await held
    await route.fulfill({ response })
  })
  await page.goto('/settings')
  await page.locator('#language').selectOption('es')
  release()

  await expect.poll(() => accountLocale(page)).toEqual(['es', null])
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'es')
  expect(await savedLanguage(page)).toBe('es')
})

test.describe('with a browser in French', () => {
  test.use({ locale: 'fr-FR' })

  test("Settings shows the account's language when it is what the browser already asks for", async ({ page, expectErrors }) => {
    const username = uniqueUsername('language-same')
    await createAccountWithSpace(username)
    expectErrors(failedRequest('/api/session', 401))
    await signIn(page, username)
    await setAccountLocale(username, 'fr', null)

    await page.goto('/settings')
    await expect(chosenOption(page)).toHaveText('Français')
  })
})
