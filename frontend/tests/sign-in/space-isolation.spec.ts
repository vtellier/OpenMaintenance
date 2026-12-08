import { API, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { createAccount, createAccountWithSpace, PASSWORD, sessionCookie, uniqueUsername } from './instance'

/**
 * Flow, not a bug: two accounts in different spaces never see each other's data
 * (doc/spaces.md, "Spaces and data"; doc/gui/spaces.md, "Space not found"). Each
 * owns a space with an equipment, a task and an intervention of its own names.
 * Runs against its own instance (pnpm test:sign-in), in both projects on one
 * database, so every name is unique.
 * Issue: #234
 */

test.beforeAll(async () => {
  await createAccount(uniqueUsername('seed'))
})

async function signIn(page: Page, username: string) {
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: /^(Dashboard|Welcome, )/ })).toBeVisible()
}

interface Owner {
  username: string
  slug: string
  equipment: string
  equipmentId: number
  task: string
}

/** An account that owns a space with an overdue task, so the Dashboard, Equipments and History all have a row. */
async function ownerWithData(prefix: string): Promise<Owner> {
  const username = uniqueUsername(prefix)
  const slug = await createAccountWithSpace(username, uniqueUsername(`${prefix}-space`))
  const cookie = await sessionCookie(username)
  const post = async (path: string, body: unknown) => {
    const res = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) })
    if (res.status !== 201) throw new Error(`POST ${path}: ${res.status} ${await res.text()}`)
    return res.json()
  }
  const equipment = `${prefix} Winch`
  const task = `${prefix} Grease`
  const eq = await post(`/spaces/${slug}/equipments`, { name: equipment })
  const t = await post(`/spaces/${slug}/tasks`, { equipment_id: eq.id, name: task, months_interval: 1 })
  const twoMonthsAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString()
  await post(`/spaces/${slug}/interventions`, { task_id: t.id, date: twoMonthsAgo })
  return { username, slug, equipment, equipmentId: eq.id, task }
}

test('each account sees only its own space\'s rows, and the other\'s addresses show nothing', async ({ page, expectErrors }) => {
  // The other's equipment and space answer 404, which the browser logs.
  expectErrors(
    failedRequest('/api/session', 401),
    failedRequest(/^\/api\/equipments\/\d+(\/(files|tasks))?$/, 404),
    failedRequest(/^\/api\/spaces\/[^/]+\/(tasks|interventions)$/, 404),
  )
  const a = await ownerWithData('Alpha')
  const b = await ownerWithData('Bravo')

  await signIn(page, b.username)
  for (const section of ['', 'equipments', 'history']) {
    await page.goto(`/s/${b.slug}/${section}`)
    await expect(page.getByText(b.equipment).filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText(a.equipment)).toHaveCount(0)
    await expect(page.getByText(a.task)).toHaveCount(0)
  }

  // A's addresses: no row of A's, only that the space or the equipment is not found. Nothing
  // of A's stays in the page, not even its address in the navigation.
  const nothingOf = async (other: Owner) => {
    await expect(page.getByText(other.equipment)).toHaveCount(0)
    await expect(page.getByText(other.task)).toHaveCount(0)
    await expect(page.locator(`a[href*="${other.slug}"]`)).toHaveCount(0)
  }
  for (const section of ['', 'equipments', 'history', 'space', 'space/delete']) {
    await page.goto(`/s/${a.slug}/${section}`)
    await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
    await nothingOf(a)
  }
  // An equipment of A's under A's address: the address is not one of B's spaces.
  await page.goto(`/s/${a.slug}/equipments/${a.equipmentId}`)
  await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
  await nothingOf(a)
  // Under B's own address, and under an old address: B's space, no such equipment.
  await page.goto(`/s/${b.slug}/equipments/${a.equipmentId}`)
  await expect(page.getByText('Equipment not found.', { exact: true })).toBeVisible()
  await nothingOf(a)
  await page.goto(`/equipments/${a.equipmentId}`)
  await expect(page.getByText('Equipment not found.', { exact: true })).toBeVisible()
  await nothingOf(a)

  // And the other way round, in a browser signed in as A.
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/sign-in/)
  await signIn(page, a.username)
  for (const section of ['', 'equipments', 'history']) {
    await page.goto(`/s/${a.slug}/${section}`)
    await expect(page.getByText(a.equipment).filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText(b.equipment)).toHaveCount(0)
    await expect(page.getByText(b.task)).toHaveCount(0)
  }
  await page.goto(`/s/${b.slug}/`)
  await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
  await nothingOf(b)
  await page.goto(`/s/${b.slug}/equipments/${b.equipmentId}`)
  await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
  await nothingOf(b)
})
