import { expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import {
  createAccount, createAccountWithSpace, createSpaceInviteToken, PASSWORD, turnOnSecondFactor, uniqueUsername,
} from './instance'

/**
 * Bugs: the sign-in code step, on the sign-in page and on the invite page,
 * did not do what doc/gui/sign-in.md says ("Code step", "I already have an
 * account"). Runs against its own instance (pnpm test:sign-in).
 * Issue: #306
 */

// The first account an instance gets owns the open instance's space: make one
// that does not matter before any spec runs, so the specs also pass alone.
test.beforeAll(async () => {
  await createAccount(uniqueUsername('seed'))
})

/** An account with a second factor, taken to the sign-in page's code step. */
async function atSignInCodeStep(page: Page): Promise<string> {
  const username = uniqueUsername('step')
  await createAccount(username)
  await turnOnSecondFactor(username)
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByLabel('Code')).toBeVisible()
  return username
}

/** An account with a second factor, taken to the code step of an invite into a space. */
async function atInviteCodeStep(page: Page): Promise<string> {
  const owner = uniqueUsername('owner')
  const slug = await createAccountWithSpace(owner, uniqueUsername('code-step'))
  const token = await createSpaceInviteToken(slug, owner)
  const username = uniqueUsername('guest')
  await createAccount(username)
  await turnOnSecondFactor(username)
  await page.goto('/invite#' + token)
  await page.getByRole('button', { name: 'I already have an account' }).click()
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in and join' }).click()
  await expect(page.getByLabel('Code')).toBeVisible()
  return username
}

for (const [where, reach] of [['sign-in', atSignInCodeStep], ['invite', atInviteCodeStep]] as const) {
  test(`an expired code step on the ${where} page says so, back at the password`, async ({ page, context, expectErrors }) => {
    expectErrors(failedRequest('/api/session', 401), failedRequest('/api/session/second-factor', 401))
    const username = await reach(page)

    // The pending session is gone, as after its 5 minutes.
    await context.clearCookies()
    await page.getByLabel('Code').fill('123456')
    await page.getByRole('button', { name: 'Verify' }).click()

    await expect(page.getByRole('alert')).toHaveText('The code step expired. Sign in again.')
    await expect(page.getByLabel('Username')).toHaveValue(username)
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
  })
}

for (const [where, reach] of [['sign-in', atSignInCodeStep], ['invite', atInviteCodeStep]] as const) {
  test(`the code step on the ${where} page takes a recovery code on a phone, and says so`, async ({ page, expectErrors }) => {
    expectErrors(failedRequest('/api/session', 401))
    await reach(page)

    // A recovery code has letters: the phone must not capitalise or correct them.
    const code = page.getByLabel('Code')
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code')
    await expect(code).toHaveAttribute('autocapitalize', 'off')
    await expect(code).toHaveAttribute('autocorrect', 'off')
    await expect(code).toHaveAttribute('spellcheck', 'false')
    await expect(page.getByText('Lost your phone? Enter one of your recovery codes instead. If you have none left, ask the person who runs this OpenMaintenance.')).toBeVisible()
  })
}
