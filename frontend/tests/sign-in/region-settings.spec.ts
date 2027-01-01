import { expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { createAccountWithSpace, PASSWORD, setAccountLocale, uniqueUsername } from './instance'
import { API } from '../target'

/**
 * Flow, not a bug: the region chosen in Settings is kept in the account and
 * follows it (doc/localisation.md, "Where the choice is kept").
 * Issue: #397
 */

const savedChoice = (page: Page) => page.evaluate(() => [
  localStorage.getItem('openmaintenance:locale:language'),
  localStorage.getItem('openmaintenance:locale:region'),
])
const chosenOption = (page: Page) => page.locator('#region option:checked')
const example = (page: Page) => page.locator('#region-example')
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

test('a region chosen in Settings follows the account to a fresh browser', async ({ page, context, expectErrors }) => {
  const username = uniqueUsername('region-follows')
  await createAccountWithSpace(username)
  expectErrors(failedRequest('/api/session', 401))

  await signIn(page, username)
  await page.goto('/settings')
  await page.locator('#region').selectOption('GB')
  await expect(example(page)).toHaveText('24 Apr 2027 · 12,500\u00a0h')
  await expect.poll(() => accountLocale(page)).toEqual([null, 'GB'])

  await context.clearCookies()
  await page.evaluate(() => localStorage.clear())
  await signIn(page, username)
  await expect.poll(() => savedChoice(page)).toEqual([null, 'GB'])
  await expect(page.locator('.home-header__date')).toHaveText(/^[A-Z][a-z]+day,? \d{1,2} [A-Z][a-z]+$/)
  await page.goto('/settings')
  await expect(chosenOption(page)).toHaveText('United Kingdom')
})

test('Automatic clears the region in the browser and the account, and keeps the language', async ({ page, expectErrors }) => {
  const username = uniqueUsername('region-automatic')
  await createAccountWithSpace(username)
  await setAccountLocale(username, 'fr', 'FR')
  expectErrors(failedRequest('/api/session', 401))

  await signIn(page, username)
  await page.goto('/settings')
  await expect(chosenOption(page)).toHaveText('France')
  await page.locator('#region').selectOption('')

  await expect(chosenOption(page)).toHaveText('Automatique (États-Unis)')
  await expect.poll(() => accountLocale(page)).toEqual(['fr', null])
  expect(await savedChoice(page)).toEqual(['fr', null])
})

test('with the account out of reach, the region stays in the browser and the section says so', async ({ page, expectErrors }) => {
  const username = uniqueUsername('region-unreachable')
  await createAccountWithSpace(username)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/account/locale', 'net::ERR_FAILED'))

  await signIn(page, username)
  await page.goto('/settings')
  await page.route('**/api/account/locale', route => route.abort())
  await page.locator('#region').selectOption('GB')

  const unsaved = page.getByRole('status').filter({ hasText: /Saved on this device only|Enregistré sur cet appareil uniquement/ })
  await expect(unsaved).toBeVisible()
  await expect(example(page)).toHaveText('24 Apr 2027 · 12,500\u00a0h')
  expect(await savedChoice(page)).toEqual([null, 'GB'])
  expect(await accountLocale(page)).toEqual([null, null])

  await page.unroute('**/api/account/locale')
  await page.locator('#language').selectOption('fr')
  await expect.poll(() => accountLocale(page)).toEqual(['fr', null])
  await expect(unsaved).toBeVisible()

  await page.locator('#region').selectOption('CH')
  await expect.poll(() => accountLocale(page)).toEqual(['fr', 'CH'])
  await expect(unsaved).toHaveCount(0)
})

test('a region chosen before the session has answered is not undone by the account', async ({ page, expectErrors }) => {
  const username = uniqueUsername('region-early')
  await createAccountWithSpace(username)
  expectErrors(failedRequest('/api/session', 401))
  await signIn(page, username)
  await setAccountLocale(username, null, 'FR')

  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/session', async route => {
    const response = await route.fetch()
    await held
    await route.fulfill({ response })
  })
  await page.goto('/settings')
  await page.locator('#region').selectOption('GB')
  release()

  await expect.poll(() => accountLocale(page)).toEqual([null, 'GB'])
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(chosenOption(page)).toHaveText('United Kingdom')
  expect(await savedChoice(page)).toEqual([null, 'GB'])
})
