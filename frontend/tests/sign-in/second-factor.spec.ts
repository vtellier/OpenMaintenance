import { expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { createAccount, PASSWORD, resetPassword, totpCode, uniqueUsername } from './instance'

/**
 * Flow, not a bug: the second factor's turn-on, its recovery codes and the
 * sign-in code step (doc/gui/settings.md, doc/gui/sign-in.md). Runs against
 * its own instance (pnpm test:sign-in).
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

/** Turns the factor on through the page and resolves the recovery codes. */
async function turnOnForCodes(page: Page): Promise<{ key: string, codes: string[] }> {
  const key = await turnOnThroughThePage(page)
  const codesResponse = page.waitForResponse(r => r.url().includes('/api/account/second-factor/confirm'))
  await page.getByLabel('Code').fill(totpCode(key))
  await page.getByRole('button', { name: 'Turn on', exact: true }).click()
  const { recovery_codes: codes } = await (await codesResponse).json() as { recovery_codes: string[] }
  await page.getByRole('button', { name: 'I have saved them' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  // The Settings page's loads must land before the caller ends the session
  // from the server: a request answered by a dead session would send the
  // page to the sign-in page (the app's own 401 rule).
  await page.waitForLoadState('networkidle')
  return { key, codes }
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
  await expect(page.getByLabel('Current password')).toHaveValue('')
  await expect(page).toHaveURL(/\/settings\/second-factor$/)
})

test('signing in asks the code, and the right code opens the app', async ({ page, expectErrors }) => {
  const username = uniqueUsername('factor-signin')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)
  const { key } = await turnOnForCodes(page)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/sign-in$/)

  // The password step now opens the code step.
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByLabel('Code')).toBeVisible()
  await expect(page.getByText('Lost your phone? Enter one of your recovery codes instead.')).toBeVisible()

  // A wrong code stays on the code step, and clears the field (this fresh
  // account's one wrong code is free).
  expectErrors(failedRequest('/api/session/second-factor', 400))
  await page.getByLabel('Code').fill('000000')
  await page.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('alert')).toHaveText('Wrong code. If you just used a code, wait for the next one.')
  await expect(page.getByLabel('Code')).toHaveValue('')

  // The code the app shows opens the app: the step after the confirm's, since
  // the once-only rule spent that one (the window accepts it).
  await page.getByLabel('Code').fill(totpCode(key, Date.now() + 30_000))
  await page.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()
})

test('a recovery code signs in once, typed in the code field', async ({ page, expectErrors }) => {
  const username = uniqueUsername('factor-recovery')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)
  const { codes } = await turnOnForCodes(page)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/sign-in$/)

  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByLabel('Code')).toBeVisible()
  await page.getByLabel('Code').fill(codes[0])
  await page.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()
})

test('a set-password link no longer signs in: the code step follows', async ({ page, expectErrors }) => {
  const username = uniqueUsername('factor-link')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)
  await turnOnForCodes(page)

  // The operator resets the password; the link is opened in the browser.
  const token = resetPassword(username)
  await page.goto('/set-password#' + token)
  await expect(page.getByText(`Choose a password for ${username}`)).toBeVisible()
  await page.getByLabel('New password', { exact: true }).fill('a fresh passphrase 42')
  await page.getByLabel('Repeat').fill('a fresh passphrase 42')
  await page.getByRole('button', { name: 'Save' }).click()

  // The password is saved, but the browser is not signed in: the page says so
  // and its Sign in opens the sign-in page with the username filled in.
  await expect(page.getByText('Password saved. Sign in with it and a code from your app.')).toBeVisible()
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/sign-in/)
  await expect(page.getByLabel('Username')).toHaveValue(username)

  // The new password opens the code step, as before.
  await page.getByLabel('Password', { exact: true }).fill('a fresh passphrase 42')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByLabel('Code')).toBeVisible()
})

test('turning it off asks for the password and a code, and keeps the session', async ({ page, expectErrors }) => {
  const username = uniqueUsername('factor-off-turn')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)
  const { codes } = await turnOnForCodes(page)

  // Turn off, in the danger style: the password and a code, or a recovery code.
  await page.goto('/settings/second-factor')
  await page.getByRole('button', { name: 'Turn off' }).click()
  await page.getByLabel('Current password').fill(PASSWORD)
  await page.getByLabel('Code from your app, or a recovery code').fill(codes[0])
  await page.getByRole('button', { name: 'Turn off', exact: true }).click()

  // Back to Settings, with the notice, still signed in. (The query string
  // the notice came with is replaced once it renders, as the password
  // notice's is.)
  await expect(page).toHaveURL(/\/settings/)
  await expect(page.getByText('Second factor turned off.')).toBeVisible()
  await expect(page.getByText('Second factor: Off')).toBeVisible()
  await expect(page.getByText(`Signed in as ${username}`, { exact: false })).toBeVisible()
})

test('a wrong password or code is refused when turning it off or making new codes', async ({ page, expectErrors }) => {
  const username = uniqueUsername('factor-refused')
  await createAccount(username)
  expectErrors(
    failedRequest('/api/session', 401),
    failedRequest('/api/account/second-factor/recovery-codes', 400),
    failedRequest('/api/account/second-factor/disable', 400),
  )
  await signedIn(page, username)
  await turnOnForCodes(page)
  const password = page.getByLabel('Current password')

  await page.goto('/settings/second-factor')
  await page.getByRole('button', { name: 'New recovery codes' }).click()
  await password.fill('not the password')
  await page.getByRole('button', { name: 'Make new codes' }).click()
  await expect(page.getByRole('alert')).toHaveText('The current password is wrong.')
  await expect(password).toHaveValue('')

  await page.goto('/settings/second-factor')
  await page.getByRole('button', { name: 'Turn off' }).click()
  const code = page.getByLabel('Code from your app, or a recovery code')
  await password.fill('not the password')
  await code.fill('000000')
  await page.getByRole('button', { name: 'Turn off', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('The current password is wrong.')
  await expect(password).toHaveValue('')

  await password.fill(PASSWORD)
  await code.fill('000000')
  await page.getByRole('button', { name: 'Turn off', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText("Wrong code. Check that the app shows OpenMaintenance, and that your phone's clock is right.")
  await expect(code).toHaveValue('')
  await expect(password).toHaveValue(PASSWORD)
})

test("the admin's accounts list says who has it on", async ({ page, expectErrors }) => {
  const admin = uniqueUsername('factor-admin')
  const member = uniqueUsername('factor-member')
  await createAccount(admin, { admin: true })
  await createAccount(member)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, admin)

  // The admin opens the Instance section; the member turns its factor on
  // through its own browser context.
  const otherContext = await page.context().browser()!.newContext()
  const other = await otherContext.newPage()
  await signedIn(other, member)
  await turnOnForCodes(other)

  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible()
  await expect(page.getByText(`${member} · second factor`)).toBeVisible()
  await expect(page.getByText(`${admin} · admin (you)`)).toBeVisible()
  await otherContext.close()
})
