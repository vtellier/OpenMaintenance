import { expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { BACKEND_URL } from '../target'
import { createAccessToken, createAccount, createAccountWithSpace, PASSWORD, uniqueUsername } from './instance'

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
  await expect(row(page, 'Claude')).toContainText(/Ends \w{3} \d{1,2}/)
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
  await expect(row(page, 'Claude')).toContainText(/Last used \w{3} \d{1,2}/)

  await row(page, 'Claude').getByRole('button', { name: 'Revoke' }).click()
  await dialog.getByRole('button', { name: 'Revoke' }).click()
  await expect(row(page, 'Claude')).toHaveCount(0)
  await expect(row(page, 'Mistral')).toBeVisible()
  expect(await mcpStatus(claude)).toBe(401)
  // The button that had the focus is gone with its row.
  await expect(page.getByRole('heading', { level: 1, name: 'AI agents' })).toBeFocused()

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

  await expect(row(page, 'Old one')).toContainText('Ended Apr 1, 2025')
  await expect(row(page, 'Old one').getByText('Ended', { exact: true })).toBeVisible()
  await expect(row(page, 'Old one')).toContainText('Read, change and delete')
  await expect(row(page, 'Old one')).toContainText('No space left')
})

const claudeWarning = 'Claude\'s and Mistral\'s online apps cannot reach this address'

/** Opens Connect an agent and fills what has no preselection. */
async function fillConnect(page: Page, name: string, space: string, password = PASSWORD) {
  await page.getByRole('button', { name: 'Connect an agent' }).click()
  const dialog = page.getByRole('dialog', { name: 'Connect an agent' })
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByRole('checkbox', { name: space }).check()
  await dialog.getByLabel('Current password').fill(password)
  return dialog
}

test('Connect an agent shows the address and the token once, with the steps', async ({ page, context, expectErrors }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const username = uniqueUsername('connect')
  await createAccountWithSpace(username, 'Our boat')
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)
  await page.goto('/settings/agents')
  await expect(page.getByText('No token yet.')).toBeVisible()
  // The specs' instance is on a private address, over plain HTTP.
  await expect(page.getByText(claudeWarning)).toBeVisible()

  await page.getByRole('button', { name: 'Connect an agent' }).click()
  const dialog = page.getByRole('dialog', { name: 'Connect an agent' })
  await expect(dialog.getByRole('radio', { name: 'Read and change' })).toBeChecked()
  await expect(dialog.getByLabel('Ends after')).toHaveValue('90d')
  await expect(dialog.getByRole('checkbox', { name: 'Our boat' })).not.toBeChecked()
  const create = dialog.getByRole('button', { name: 'Create token' })
  await dialog.getByLabel('Name').fill('Claude')
  await dialog.getByLabel('Current password').fill(PASSWORD)
  await expect(create).toBeDisabled()
  await dialog.getByRole('checkbox', { name: 'Our boat' }).check()
  await create.click()
  await expect(dialog).toHaveCount(0)

  // The focus goes to what is shown only once, so that it is read out.
  await expect(page.getByRole('region', { name: 'Your new token' })).toBeFocused()
  await expect(page.getByText('leaving this page, or connecting another agent, loses it.')).toBeVisible()
  const address = new URL('/mcp', page.url()).href
  await expect(page.getByLabel('Server address', { exact: true })).toHaveValue(address)
  const token = await page.getByLabel('Token', { exact: true }).inputValue()
  expect(token).toMatch(/^omt_/)

  await page.getByRole('button', { name: 'Copy server address' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address)
  await page.getByRole('button', { name: 'Copy token' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(token)
  await expect(page.getByText('Copied.')).toHaveCount(1)

  await expect(page.getByRole('heading', { name: 'Claude', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Mistral', exact: true })).toBeVisible()
  await expect(page.getByText('Add custom connector')).toBeVisible()
  await expect(page.getByText('Custom MCP Connector')).toBeVisible()
  await expect(page.getByText('Claude needs the address to be public, on port 443.')).toBeVisible()
  await expect(page.getByText('Organization settings > Connectors')).toBeVisible()

  await expect(row(page, 'Claude')).toContainText('Read and change')
  await expect(row(page, 'Claude')).toContainText('Our boat')
  expect(await mcpStatus(token)).toBe(200)

  // A second token takes the first one's place, as the notice says.
  const second = await fillConnect(page, 'Mistral', 'Our boat')
  await second.getByRole('button', { name: 'Create token' }).click()
  await expect(second).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Your new token' })).toBeFocused()
  await expect(page.getByLabel('Token', { exact: true })).toHaveCount(1)
  await expect(page.getByLabel('Token', { exact: true })).not.toHaveValue(token)

  // A browser may keep the page it leaves and show it again on Back. Playwright's
  // Chromium does not, so the event it would get is sent here.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
  await expect(page.getByLabel('Token', { exact: true })).toHaveCount(0)

  // Leaving the page loses the token: Back does not bring it again.
  await page.getByRole('link', { name: '← Back' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await page.goBack()
  await expect(row(page, 'Claude')).toBeVisible()
  await expect(page.getByLabel('Token', { exact: true })).toHaveCount(0)
})

test('the chosen access, spaces and end are the token\'s; revoking it removes what was shown', async ({ page, expectErrors }) => {
  const username = uniqueUsername('choose')
  await createAccountWithSpace(username, 'Our boat')
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)
  // Where the browser has no clipboard (plain HTTP on the LAN), Copy says so.
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await page.goto('/settings/agents')

  const dialog = await fillConnect(page, 'Mistral', 'Our boat')
  await dialog.getByRole('radio', { name: 'Read, change and delete' }).check()
  await dialog.getByLabel('Ends after').selectOption({ label: 'Never' })
  await dialog.getByRole('button', { name: 'Create token' }).click()

  await expect(row(page, 'Mistral')).toContainText('Read, change and delete')
  await expect(row(page, 'Mistral')).toContainText('No end date')
  await page.getByRole('button', { name: 'Copy token' }).click()
  await expect(page.getByText('Could not copy. Select it and copy it.')).toBeVisible()

  await row(page, 'Mistral').getByRole('button', { name: 'Revoke' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke' }).click()
  await expect(page.getByText('No token yet.')).toBeVisible()
  await expect(page.getByLabel('Token', { exact: true })).toHaveCount(0)
})

test('a wrong password keeps the form, with the server\'s reason', async ({ page, expectErrors }) => {
  const username = uniqueUsername('agentsbad')
  await createAccountWithSpace(username, 'Our boat')
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/account/tokens', 400))
  await signedIn(page, username)
  await page.goto('/settings/agents')

  const dialog = await fillConnect(page, 'Claude', 'Our boat', 'definitely not it')
  await dialog.getByRole('button', { name: 'Create token' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('The current password is wrong.')
  // The dialog's body scrolls: the reason must not stay below the fold.
  await expect(dialog.getByRole('alert')).toBeInViewport()
  await expect(dialog.getByLabel('Current password')).toHaveValue('')
  await expect(dialog.getByLabel('Name')).toHaveValue('Claude')
  await expect(dialog.getByRole('checkbox', { name: 'Our boat' })).toBeChecked()

  // Closing it with changes asks first.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Leave' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('No token yet.')).toBeVisible()
})

test('an account in no space cannot create a token', async ({ page, expectErrors }) => {
  const username = uniqueUsername('nospace')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)
  await page.goto('/settings/agents')

  await page.getByRole('button', { name: 'Connect an agent' }).click()
  const dialog = page.getByRole('dialog', { name: 'Connect an agent' })
  await expect(dialog).toContainText('An agent needs a space: you are not in any yet.')
  await expect(dialog.getByRole('button', { name: 'Create token' })).toBeDisabled()
})

test('when the operator turned MCP off, the page says so and still revokes', async ({ page, expectErrors }) => {
  const username = uniqueUsername('mcpoff')
  const space = await createAccountWithSpace(username)
  await createAccessToken(username, { name: 'Claude', spaces: [space] })
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)
  // The specs' instance has MCP on: only what it says is changed.
  await page.route('**/api/session', async route => {
    const response = await route.fetch()
    const json = await response.json()
    await route.fulfill({ response, json: { ...json, account: { ...json.account, mcp_enabled: false } } })
  })
  await page.goto('/settings/agents')

  await expect(page.getByText('turned the connection of AI agents off.')).toBeVisible()
  await expect(row(page, 'Claude').getByRole('button', { name: 'Revoke' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect an agent' })).toHaveCount(0)
})

test('Change password says, before saving, that it ends the access of connected agents', async ({ page, expectErrors }) => {
  const username = uniqueUsername('agentspass')
  await createAccount(username)
  expectErrors(failedRequest('/api/session', 401))
  await signedIn(page, username)

  await page.goto('/settings/password')
  await expect(page.getByText('Changing your password also ends the access of your connected AI agents.')).toBeVisible()
})

test('on an open instance, Settings says that agents need an account', async ({ page }) => {
  // This instance has accounts, and one that has them never goes back to open:
  // only the session's answer is changed. account-open-instance.spec.ts checks
  // the same on a real open instance.
  await page.route('**/api/session', route => route.fulfill({ json: { open: true } }))
  await page.route('**/api/spaces', route => route.fulfill({ json: [{ slug: 'my-space', name: 'My space', role: 'owner', drawing: 'none' }] }))
  await page.route('**/api/backups', route => route.fulfill({ json: { enabled: false, path: '', keep: 0, files: [] } }))
  await page.route('**/api/update-status', route => route.fulfill({ json: { current_version: 'v0.0.0', latest_version: '', update_available: false } }))

  await page.goto('/settings')
  await expect(page.getByText('AI agents, such as Claude or Mistral, need an account to connect.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'AI agents' })).toHaveCount(0)
})
