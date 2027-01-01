import { apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { createAccount, PASSWORD, uniqueUsername } from './instance'

/**
 * Flow, not a bug: switching spaces by address, the `/` landing and an
 * equipment that lives in another space (doc/gui/navigation.md, "Default
 * landing", "Addresses that name another space"; doc/gui/spaces.md, "Space not
 * found", "Remembered on this device"). Runs against its own instance
 * (pnpm test:sign-in), where accounts exist. The main suite's
 * space-addresses.spec.ts covers the open instance.
 * Issue: #234
 */

async function signIn(page: Page, username: string) {
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

/** Creates a space as the signed-in account and returns its slug. */
async function createSpace(page: Page, name: string): Promise<string> {
  const space = await apiPost(page, '/spaces', { name })
  return space.slug
}

/** An account with two spaces, "<prefix> Alpha" (listed first) and "<prefix> Beta", each with an equipment. */
async function accountWithTwoSpaces(page: Page, prefix: string) {
  const username = uniqueUsername(prefix)
  await createAccount(username)
  await signIn(page, username)
  const alpha = await createSpace(page, `${prefix} Alpha`)
  const beta = await createSpace(page, `${prefix} Beta`)
  const inAlpha = await apiPost(page, `/spaces/${alpha}/equipments`, { name: `${prefix} Alpha Winch` })
  const inBeta = await apiPost(page, `/spaces/${beta}/equipments`, { name: `${prefix} Beta Pump` })
  return { username, alpha, beta, inAlpha, inBeta }
}

test('each space\'s pages show that space\'s data, by address', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { alpha, beta } = await accountWithTwoSpaces(page, 'Switching')

  await page.goto(`/s/${alpha}/equipments`)
  await expect(page.getByText('Switching Alpha Winch')).toBeVisible()
  await expect(page.getByText('Switching Beta Pump')).toHaveCount(0)

  await page.goto(`/s/${beta}/equipments`)
  await expect(page.getByText('Switching Beta Pump')).toBeVisible()
  await expect(page.getByText('Switching Alpha Winch')).toHaveCount(0)

  // The navigation stays in the space.
  const nav = page.locator('.navbar-desktop').or(page.locator('.navbar-mobile')).filter({ visible: true })
  await expect(nav.getByRole('link', { name: 'History' })).toHaveAttribute('href', `/s/${beta}/history`)
  await nav.getByRole('link', { name: 'Home' }).click()
  await expect(page).toHaveURL(`/s/${beta}/`)
})

test('/ opens the last space used on this device, or the first one listed', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { alpha, beta } = await accountWithTwoSpaces(page, 'Landing')

  // Nothing remembered yet for a space of this account: the first one listed.
  await page.evaluate(() => localStorage.removeItem('openmaintenance.lastSpace'))
  await page.goto('/')
  await expect(page).toHaveURL(`/s/${alpha}/`)
  expect(await page.evaluate(() => localStorage.getItem('openmaintenance.lastSpace'))).toBe(alpha)

  await page.goto(`/s/${beta}/history`)
  await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible()
  await page.goto('/')
  await expect(page).toHaveURL(`/s/${beta}/`)

  // Settings belongs to no space: its sections link to the last one used.
  await page.goto('/settings')
  const nav = page.locator('.navbar-desktop').or(page.locator('.navbar-mobile')).filter({ visible: true })
  await expect(nav.getByRole('link', { name: 'Equipment' })).toHaveAttribute('href', `/s/${beta}/equipments`)

  // A space that is no longer the account's is ignored.
  await page.evaluate(() => localStorage.setItem('openmaintenance.lastSpace', 'no-longer-mine'))
  await page.goto('/')
  await expect(page).toHaveURL(`/s/${alpha}/`)
})

test('an equipment\'s page moves to the equipment\'s space, replacing the address', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { alpha, beta, inBeta } = await accountWithTwoSpaces(page, 'Moving')

  await page.goto(`/s/${alpha}/equipments`)
  await page.goto(`/s/${alpha}/equipments/${inBeta.id}/info`)
  await expect(page).toHaveURL(`/s/${beta}/equipments/${inBeta.id}/info`)
  await expect(page.getByRole('heading', { name: 'Moving Beta Pump', level: 1 })).toBeVisible()
  // The Equipment link is the equipment's space's.
  const nav = page.locator('.navbar-desktop').or(page.locator('.navbar-mobile')).filter({ visible: true })
  await expect(nav.getByRole('link', { name: 'Equipment' })).toHaveAttribute('href', `/s/${beta}/equipments`)

  // Back skips the wrong address.
  await page.goBack()
  await expect(page).toHaveURL(`/s/${alpha}/equipments`)

  // An old slug moves too: a link to an equipment survives a slug change.
  await page.goto(`/s/some-old-slug/equipments/${inBeta.id}`)
  await expect(page).toHaveURL(`/s/${beta}/equipments/${inBeta.id}`)
  await expect(page.getByRole('heading', { name: 'Moving Beta Pump', level: 1 })).toBeVisible()
})

test('a job\'s past-work page moves to the job\'s space, replacing the address', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { alpha, beta, inBeta } = await accountWithTwoSpaces(page, 'MovingJob')
  const task = await apiPost(page, `/spaces/${beta}/tasks`, { equipment_id: inBeta.id, name: 'MovingJob Beta Service', months_interval: 12 })
  const inv = await apiPost(page, `/spaces/${beta}/interventions`, { task_id: task.id, date: '2026-04-24' })

  await page.goto(`/s/${alpha}/history`)
  await page.goto(`/s/${alpha}/history/${inv.id}`)
  await expect(page).toHaveURL(`/s/${beta}/history/${inv.id}`)
  await expect(page.getByRole('heading', { name: 'MovingJob Beta Service', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Not here any more' })).toHaveCount(0)

  // Back skips the wrong address.
  await page.goBack()
  await expect(page).toHaveURL(`/s/${alpha}/history`)
})

test('an old /equipments/{id} bookmark opens the equipment in its own space', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { alpha, beta, inBeta } = await accountWithTwoSpaces(page, 'Bookmark')

  // The space `/` would open is the first one, but the equipment is in the other.
  await page.evaluate(() => localStorage.removeItem('openmaintenance.lastSpace'))
  await page.goto(`/equipments/${inBeta.id}`)
  await expect(page).toHaveURL(`/s/${beta}/equipments/${inBeta.id}`)
  await expect(page.getByRole('heading', { name: 'Bookmark Beta Pump', level: 1 })).toBeVisible()

  // Any other old address uses the space `/` would open: the last one used, here the equipment's.
  await page.goto('/history')
  await expect(page).toHaveURL(`/s/${beta}/history`)
  await page.evaluate(() => localStorage.removeItem('openmaintenance.lastSpace'))
  await page.goto('/equipments')
  await expect(page).toHaveURL(`/s/${alpha}/equipments`)
})

test('a space page of a space the account is not in says Space not found', async ({ page, browser, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { alpha } = await accountWithTwoSpaces(page, 'Private')

  // Another account has no access to it, and cannot tell it exists.
  const otherContext = await browser.newContext()
  const other = await otherContext.newPage()
  const otherName = uniqueUsername('outsider')
  await createAccount(otherName)
  await signIn(other, otherName)
  await createSpace(other, 'Outsider Home')
  await other.goto(`/s/${alpha}/equipments`)
  await expect(other.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
  await expect(other.getByText('This space does not exist, or you are not a member of it.')).toBeVisible()
  await other.getByRole('link', { name: 'Go to my spaces' }).click()
  await expect(other).toHaveURL(/\/s\/outsider-home(-\d+)?\/$/)
  await otherContext.close()
})
