import { API, expect, failedRequest, test } from '../fixtures'
import type { Browser, Page } from '../fixtures'
import {
  cancelSpaceInvites, createAccount, createAccountWithSpace, createAdminInviteToken, createMember, PASSWORD, sessionCookie, uniqueUsername,
} from './instance'

/**
 * Flow, not a bug: inviting into a space and accepting (doc/gui/spaces.md,
 * "Invites"; doc/gui/sign-in.md, "Invite page"). An owner creates the invite on
 * the space page, and a second browser accepts it with a new account, an
 * existing one, or the account it is signed in as. Runs against its own
 * instance (pnpm test:sign-in), in both projects on one database, so every space
 * has a name of its own. The admin's invite page is in invite.spec.ts, and so are
 * the expired-link messages, which this file keeps to one request.
 * Issue: #234
 */

// The first account an instance gets owns the open instance's space: make one
// that does not matter before any spec runs, so the specs also pass alone.
test.beforeAll(async () => {
  await createAccount(uniqueUsername('seed'))
})

async function signIn(page: Page, username: string) {
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

/** A space of its own name (its address is the same: the names are lower case) and its owner. */
async function ownedSpace(prefix: string) {
  const owner = uniqueUsername('owner')
  const name = uniqueUsername(prefix)
  const slug = await createAccountWithSpace(owner, name)
  return { owner, name, slug }
}

/**
 * The owner, in a browser of its own (not the test's page, which plays the person
 * invited), creates an invite on the space page through the UI: the link it shows.
 */
async function ownerCreatesInvite(browser: Browser, owner: string, slug: string): Promise<string> {
  const context = await browser.newContext()
  try {
    const ownerPage = await context.newPage()
    await signIn(ownerPage, owner)
    await ownerPage.goto(`/s/${slug}/space`)
    await ownerPage.getByRole('button', { name: 'Create invite' }).click()
    return await ownerPage.getByRole('dialog').getByLabel('Link').inputValue()
  } finally {
    await context.close()
  }
}

/**
 * How many invites into the space are pending, as one of its owners reads them.
 * The specs count them instead of looking a link up: a link that is no longer valid
 * counts as a failure on the client IP's link counter (doc/accounts.md, "Invite
 * links"), and after a few the whole instance answers 429 for a while, to every
 * spec that runs next.
 */
async function pendingInvites(slug: string, ownerUsername: string): Promise<number> {
  const res = await fetch(`${API}/spaces/${slug}/invites`, { headers: { Cookie: await sessionCookie(ownerUsername) } })
  if (res.status !== 200) throw new Error(`GET /spaces/${slug}/invites: ${res.status} ${await res.text()}`)
  return (await res.json()).length
}

const expiredText = 'This invite has expired or was already used. Ask the person who sent it for a new one.'

test('Create invite shows its link once, and the pending list can cancel it without asking', async ({ page, context, expectErrors }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  expectErrors(failedRequest('/api/session', 401))
  const { owner, name, slug } = await ownedSpace('invites')
  await signIn(page, owner)
  await page.goto(`/s/${slug}/space`)
  await expect(page.getByRole('heading', { name: 'Invites', level: 2 })).toBeVisible()
  const invites = page.locator('.invite-row')
  await expect(page.getByText('No pending invites.')).toBeVisible()
  await expect(invites).toHaveCount(0)

  await page.getByRole('button', { name: 'Create invite' }).click()
  const dialog = page.getByRole('dialog')
  const link = dialog.getByLabel('Link')
  await expect(link).toHaveValue(/\/invite#[A-Za-z0-9_-]+$/)
  const value = await link.inputValue()
  expect(value.startsWith(new URL(page.url()).origin + '/invite#')).toBe(true)
  await expect(dialog).toContainText(`Valid for 7 days, once. Anyone with this link can join ${name}, with their account or a new one.`)
  await dialog.getByRole('button', { name: 'Copy' }).click()
  await expect(dialog.getByRole('status')).toHaveText('Copied.')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(value)
  expect(await pendingInvites(slug, owner)).toBe(1)

  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  // The token is not shown again: the list has the invite, not its link.
  await expect(page.getByText('No pending invites.')).toHaveCount(0)
  await expect(invites).toHaveCount(1)
  await expect(invites).toContainText(`by ${owner}`)
  await expect(invites).toContainText('expires in 7 days')
  await expect(invites).toContainText(/created [A-Z][a-z]{2} \d{1,2}(, \d{4})?/)
  // exact: getByLabel matches substrings of every aria-label, and the members
  // list holds "Actions for <name>" buttons, so a name containing "link"
  // would match.
  await expect(page.getByLabel('Link', { exact: true })).toHaveCount(0)

  await invites.getByRole('button', { name: 'Cancel' }).click()
  await expect(invites).toHaveCount(0)
  await expect(page.getByText('No pending invites.')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await pendingInvites(slug, owner)).toBe(0)
})

test('a member sees no Invites on the space page', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { owner, name, slug } = await ownedSpace('members-only')
  const member = uniqueUsername('member')
  await createMember(slug, owner, member)
  await signIn(page, member)
  await page.goto(`/s/${slug}/space`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Members', level: 2 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Invites' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Create invite' })).toHaveCount(0)
})

test('an invite makes a new account, opens the space\'s Dashboard as a member, and is used up', async ({ page, browser, expectErrors }) => {
  const { owner, name, slug } = await ownedSpace('newcomers')
  const link = await ownerCreatesInvite(browser, owner, slug)
  const token = link.split('#')[1]
  const requestUrls: string[] = []
  page.on('request', request => requestUrls.push(request.url()))
  // The page asks whether this browser is already signed in: it is not.
  expectErrors(failedRequest('/api/session', 401))

  await page.goto(link)
  await expect(page.getByText(`You are invited to join ${name}.`)).toBeVisible()
  await expect(page.getByText('You are invited to this OpenMaintenance.')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Home' })).toHaveCount(0)
  const username = uniqueUsername('Newcomer')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Repeat').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()

  // For an invite into a space, the Home is the space's, named by its name.
  await expect(page).toHaveURL(`/s/${slug}/`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  expect(requestUrls.filter(url => url.includes(token))).toEqual([])

  // A member, not an owner, with the owner next to them.
  await page.goto(`/s/${slug}/space`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  await expect(page.locator('.member-row').filter({ hasText: owner })).toContainText('owner')
  await expect(page.locator('.member-row').filter({ hasText: username.toLowerCase() })).toContainText('member')
  await expect(page.getByRole('heading', { name: 'Invites' })).toHaveCount(0)

  // The invite was used once: it is no longer pending.
  expect(await pendingInvites(slug, owner)).toBe(0)
})

test('I already have an account signs in and joins, and the account keeps its own space', async ({ page, browser, expectErrors }) => {
  const { owner, name, slug } = await ownedSpace('guests')
  const bob = uniqueUsername('bob')
  const bobSpace = uniqueUsername('bobs')
  await createAccountWithSpace(bob, bobSpace)
  const link = await ownerCreatesInvite(browser, owner, slug)
  expectErrors(failedRequest('/api/session', 401))

  await page.goto(link)
  await page.getByRole('button', { name: 'I already have an account' }).click()
  await expect(page.getByLabel('Repeat')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0)

  // Wrong credentials say so, as the sign-in page does, and the invite stays valid. The
  // refusal is stubbed, once: failed sign-ins are counted per client address across the suite.
  let refused = false
  await page.route('**/api/session', route => {
    if (route.request().method() !== 'POST' || refused) return route.fallback()
    refused = true
    return route.fulfill({ status: 401, json: { error: 'wrong username or password' } })
  })
  await page.getByLabel('Username').fill(bob)
  await page.getByLabel('Password', { exact: true }).fill('not the right password')
  await page.getByRole('button', { name: 'Sign in and join' }).click()
  await expect(page.getByText('Wrong username or password.')).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
  expect(await pendingInvites(slug, owner)).toBe(1)

  // Create an account instead switches back.
  await page.getByRole('button', { name: 'Create an account instead' }).click()
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
  await page.getByRole('button', { name: 'I already have an account' }).click()

  await page.getByLabel('Username').fill(bob)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in and join' }).click()
  await expect(page).toHaveURL(`/s/${slug}/`)
  // Two spaces now: on a phone the switcher is the header's title and the
  // plain name (the h1) is hidden; from 1024 px up the name is the h1.
  if (test.info().project.name === 'sign-in-mobile') {
    await expect(page.locator('.home-header').getByRole('button', { name })).toBeVisible()
  } else {
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  }
  expect(await pendingInvites(slug, owner)).toBe(0)

  // Both spaces are the account's now.
  await page.goto('/settings')
  await expect(page.getByRole('link', { name })).toBeVisible()
  await expect(page.getByRole('link', { name: bobSpace })).toBeVisible()
})

test('a browser signed in offers Join, and Not you? Sign out shows the form', async ({ page, browser, expectErrors }) => {
  const { owner, name, slug } = await ownedSpace('joiners')
  const dana = uniqueUsername('dana')
  await createAccountWithSpace(dana, uniqueUsername('danas'))
  const link = await ownerCreatesInvite(browser, owner, slug)
  expectErrors(failedRequest('/api/session', 401))
  await signIn(page, dana)

  await page.goto(link)
  await expect(page.getByText(`You are invited to join ${name}.`)).toBeVisible()
  await expect(page.getByText(`You are signed in as ${dana}.`)).toBeVisible()
  await expect(page.getByLabel('Username')).toHaveCount(0)

  await page.getByRole('button', { name: 'Not you? Sign out' }).click()
  await expect(page.getByLabel('Username')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
  await expect(page.getByText('You are signed in as')).toHaveCount(0)
  await expect(page).toHaveURL(/\/invite#/)

  // Signing in again from the page, the account joins.
  await page.getByRole('button', { name: 'I already have an account' }).click()
  await page.getByLabel('Username').fill(dana)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in and join' }).click()
  await expect(page).toHaveURL(`/s/${slug}/`)
})

test('Join joins the signed-in account and opens the space', async ({ page, browser, expectErrors }) => {
  const { owner, name, slug } = await ownedSpace('crew')
  const erin = uniqueUsername('erin')
  await createAccount(erin)
  const link = await ownerCreatesInvite(browser, owner, slug)
  expectErrors(failedRequest('/api/session', 401))
  await signIn(page, erin)

  await page.goto(link)
  await page.getByRole('button', { name: `Join ${name}` }).click()
  await expect(page).toHaveURL(`/s/${slug}/`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  expect(await pendingInvites(slug, owner)).toBe(0)
})

test('an account already in the space is told so, with Open, and the invite stays valid', async ({ page, browser, expectErrors }) => {
  const { owner, name, slug } = await ownedSpace('twice')
  const link = await ownerCreatesInvite(browser, owner, slug)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/invite/join', 409))
  await signIn(page, owner)

  await page.goto(link)
  await page.getByRole('button', { name: `Join ${name}` }).click()
  await expect(page.getByText(`You are already a member of ${name}.`)).toBeVisible()
  await expect(page.getByRole('link', { name: `Open ${name}` })).toHaveAttribute('href', `/s/${slug}/`)
  expect(await pendingInvites(slug, owner)).toBe(1)
  await page.getByRole('link', { name: `Open ${name}` }).click()
  await expect(page).toHaveURL(`/s/${slug}/`)
})

// The only invalid token of this file: each one counts as a failure on the client IP, and a few make the instance answer 429.
test('an invite cancelled while the page is open says it expired when Join is pressed', async ({ page, browser, expectErrors }) => {
  const { owner, name, slug } = await ownedSpace('late')
  const frank = uniqueUsername('frank')
  await createAccount(frank)
  const link = await ownerCreatesInvite(browser, owner, slug)
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/invite/join', 404))
  await signIn(page, frank)
  await page.goto(link)
  await expect(page.getByRole('button', { name: `Join ${name}` })).toBeVisible()

  await cancelSpaceInvites(slug, owner)
  await page.getByRole('button', { name: `Join ${name}` }).click()
  await expect(page.getByText(expiredText)).toBeVisible()
  await expect(page.getByRole('button', { name: `Join ${name}` })).toHaveCount(0)
})

test('the admin\'s invite keeps its own heading and offers no sign-in-and-join', async ({ page, expectErrors }) => {
  const admin = uniqueUsername('admin')
  await createAccount(admin, { admin: true })
  const token = await createAdminInviteToken(admin)
  expectErrors(failedRequest('/api/session', 401))
  await page.goto(`/invite#${token}`)
  await expect(page.getByText('You are invited to this OpenMaintenance.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'I already have an account' })).toHaveCount(0)
})
