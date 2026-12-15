import { expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { createAccount, PASSWORD, totpCode, uniqueUsername } from './instance'

/**
 * Flow, not a bug: the second factor's turn-on and its recovery codes
 * (doc/gui/settings.md, "Second factor page"). Runs against its own instance
 * (pnpm test:sign-in). The sign-in code step comes with the next slice.
 * Issue: #236
 */

async function signedIn(page: Page, username: string, password = PASSWORD) {
  // The sign-in page's own check of the session answers 401 before the form shows.
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()
}

/** The account's setup key, read from the setup answer a person scans. */
async function turnOnThroughThePage(page: Page, password = PASSWORD): Promise<string> {
  await page.goto('/settings/second-factor')
  await page.getByLabel('Current password').fill(password)
  const setup = page.waitForResponse(r => r.url().includes('/api/account/second-factor/setup'))
  await page.getByRole('button', { name: 'Continue' }).click()
  const { key } = await (await setup).json() as { key: string }
  return key
}

test('the Account line says Off and opens the page', async ({ page, expectErrors }) => {
  const username = uniqueUsername('factor-off')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)

  await page.goto('/settings')
  await expect(page.getByText('Second factor: Off')).toBeVisible()
  await page.getByRole('link', { name: 'Turn on second factor' }).click()
  await expect(page.getByRole('heading', { name: 'Second factor' })).toBeVisible()
  await expect(page.getByText(/authenticator app on your phone/)).toBeVisible()
})

test('turning it on shows the QR code and the key, then the ten codes once', async ({ page, expectErrors }) => {
  const username = uniqueUsername('factor-on')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/account/second-factor/confirm', 400))
  await signedIn(page, username)

  const key = await turnOnThroughThePage(page)

  // The scan step: the QR code image and the key beside it.
  await expect(page.getByAltText('QR code of the setup key')).toBeVisible()
  await expect(page.getByText(key.slice(0, 4) + ' ' + key.slice(4, 8), { exact: false })).toBeVisible()

  // A wrong code is refused and the field cleared; the code the app shows
  // turns it on. This account is fresh: its one wrong code is free.
  await page.getByLabel('Code').fill('000000')
  await page.getByRole('button', { name: 'Turn on', exact: true }).click()
  await expect(page.getByText(/Wrong code/)).toBeVisible()
  await expect(page.getByLabel('Code')).toHaveValue('')

  const codesResponse = page.waitForResponse(r => r.url().includes('/api/account/second-factor/confirm'))
  await page.getByLabel('Code').fill(totpCode(key))
  await page.getByRole('button', { name: 'Turn on', exact: true }).click()
  const { recovery_codes: codes } = await (await codesResponse).json() as { recovery_codes: string[] }

  // The codes step: both lines, the ten codes, once.
  await expect(page.getByText('The second factor is on.')).toBeVisible()
  await expect(page.getByText('Your other devices are signed out.')).toBeVisible()
  await expect(page.getByText('Save these recovery codes.')).toBeVisible()
  for (const code of codes) {
    await expect(page.getByText(code)).toBeVisible()
  }

  await page.getByRole('button', { name: 'I have saved them' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByText(`Second factor: On · 10 recovery codes left`)).toBeVisible()
})

test('the recovery-codes step offers Copy and Download', async ({ page, expectErrors }) => {
  const username = uniqueUsername('factor-copy')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)

  const key = await turnOnThroughThePage(page)
  await page.getByLabel('Code').fill(totpCode(key))
  await page.getByRole('button', { name: 'Turn on', exact: true }).click()
  await expect(page.getByText('The second factor is on.')).toBeVisible()

  await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('openmaintenance-recovery-codes.txt')
})

test('new recovery codes ask for the password and replace the old ones', async ({ page, expectErrors }) => {
  const username = uniqueUsername('factor-new')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)

  const key = await turnOnThroughThePage(page)
  const codesResponse = page.waitForResponse(r => r.url().includes('/api/account/second-factor/confirm'))
  await page.getByLabel('Code').fill(totpCode(key))
  await page.getByRole('button', { name: 'Turn on', exact: true }).click()
  const { recovery_codes: first } = await (await codesResponse).json() as { recovery_codes: string[] }
  await page.getByRole('button', { name: 'I have saved them' }).click()
  await expect(page).toHaveURL(/\/settings$/)

  // Make new ones: the password, then the codes with the replacement note.
  await page.goto('/settings/second-factor')
  await expect(page.getByText('10 recovery codes left.')).toBeVisible()
  await page.getByRole('button', { name: 'New recovery codes' }).click()
  await page.getByLabel('Current password').fill(PASSWORD)
  const newCodes = page.waitForResponse(r => r.url().includes('/api/account/second-factor/recovery-codes'))
  await page.getByRole('button', { name: 'Make new codes' }).click()
  const { recovery_codes: second } = await (await newCodes).json() as { recovery_codes: string[] }
  await expect(page.getByText('Your old recovery codes no longer work.')).toBeVisible()
  expect(second).not.toEqual(first)
  await page.getByRole('button', { name: 'I have saved them' }).click()
  await expect(page).toHaveURL(/\/settings$/)
})

test('a wrong current password is refused, and stays on the page', async ({ page, expectErrors }) => {
  const username = uniqueUsername('factor-wrong')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/account/second-factor/setup', 400))
  await signedIn(page, username)

  await page.goto('/settings/second-factor')
  await page.getByLabel('Current password').fill('not the password')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('The current password is wrong.')).toBeVisible()
  await expect(page).toHaveURL(/\/settings\/second-factor$/)
})
