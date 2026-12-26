import { expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { BACKEND_URL } from '../target'
import { createAccessToken, createAccountWithSpace, PASSWORD, uniqueUsername } from './instance'

/**
 * Flow, not a bug: Settings → AI agents (doc/gui/settings.md, "AI agents
 * page"): the list of access tokens, Connect an agent, what shows once after
 * it, and Revoke. Runs against its own instance (pnpm test:sign-in).
 * Issue: #371
 */

async function signedIn(page: Page, username: string) {
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

/** What /mcp answers to a token: the agent's side of creating and revoking one. */
async function mcpStatus(token: string): Promise<number> {
  const res = await fetch(`${BACKEND_URL}/mcp`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_spaces', arguments: {} } }),
  })
  return res.status
}

/** The rows of the token list, by the token's name. */
const row = (page: Page, name: string) => page.getByRole('list', { name: 'Tokens' }).getByRole('listitem').filter({ hasText: name })

test('Account leads to AI agents, which lists the tokens and revokes one after asking', async ({ page, expectErrors }) => {
  const username = uniqueUsername('agents')
  const space = await createAccountWithSpace(username, 'Our boat')
  const claude = await createAccessToken(username, { name: 'Claude', spaces: [space] })
  await createAccessToken(username, { name: 'Mistral', spaces: [space], level: 'read', lifetime: 'none' })
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)

  await page.goto('/settings')
  await page.getByRole('link', { name: 'AI agents' }).click()
  await expect(page).toHaveURL(/\/settings\/agents$/)
  await expect(page.getByRole('heading', { level: 1, name: 'AI agents' })).toBeVisible()

  await expect(row(page, 'Claude')).toContainText('Read and change')
  await expect(row(page, 'Claude')).toContainText('Our boat')
  await expect(row(page, 'Claude')).toContainText(/Ends \d{1,2} \w{3}/)
  await expect(row(page, 'Claude')).toContainText('Never used')
  await expect(row(page, 'Mistral')).toContainText('No end date')
  await expect(row(page, 'Mistral').getByText('Read', { exact: true })).toBeVisible()

  // Keep it leaves the token as it is.
  await row(page, 'Claude').getByRole('button', { name: 'Revoke' }).click()
  const dialog = page.getByRole('dialog', { name: 'Revoke Claude?' })
  await expect(dialog).toContainText('loses its access at once')
  await expect(dialog.getByRole('button', { name: 'Keep it' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Keep it' }).click()
  await expect(row(page, 'Claude')).toBeVisible()
  expect(await mcpStatus(claude)).toBe(200)

  // Used today, as the list says once loaded again.
  await page.reload()
  await expect(row(page, 'Claude')).toContainText(/Last used \d{1,2} \w{3}/)

  await row(page, 'Claude').getByRole('button', { name: 'Revoke' }).click()
  await dialog.getByRole('button', { name: 'Revoke' }).click()
  await expect(row(page, 'Claude')).toHaveCount(0)
  await expect(row(page, 'Mistral')).toBeVisible()
  expect(await mcpStatus(claude)).toBe(401)

  await page.getByRole('link', { name: '← Back' }).click()
  await expect(page).toHaveURL(/\/settings$/)
})

test('an ended token is marked, and a list that cannot be loaded offers Try again', async ({ page, expectErrors }) => {
  const username = uniqueUsername('agentsended')
  await createAccountWithSpace(username)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/account/tokens', 500))
  await signedIn(page, username)

  let fail = true
  await page.route('**/api/account/tokens', route => fail
    ? route.fulfill({ status: 500, json: { error: 'boom' } })
    : route.fulfill({
      status: 200,
      json: [{
        id: 1, name: 'Old one', level: 'delete', spaces: [], created_at: '2025-01-01T12:00:00Z',
        expires_at: '2025-04-01T12:00:00Z', ended: true, last_used_on: null,
      }],
    }))

  await page.goto('/settings/agents')
  await expect(page.getByText('Could not load your tokens.')).toBeVisible()
  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()

  await expect(row(page, 'Old one')).toContainText('Ended 1 Apr 2025')
  await expect(row(page, 'Old one').getByText('Ended', { exact: true })).toBeVisible()
  await expect(row(page, 'Old one')).toContainText('Read, change and delete')
  await expect(row(page, 'Old one')).toContainText('No space left')
})
