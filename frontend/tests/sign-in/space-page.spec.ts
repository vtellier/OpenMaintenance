import { apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { createAccount, createAccountWithSpace, createMember, PASSWORD, uniqueUsername } from './instance'

/**
 * Flow, not a bug: the space page and its delete page (doc/gui/spaces.md,
 * "Space page", "Delete page"; doc/gui/settings.md, "Accounts"). Runs against
 * its own instance (pnpm test:sign-in), in both projects on one database, so
 * every space has a name of its own. The open instance's side (Not Found) is in
 * tests/non-regression/spaces-open-instance.spec.ts.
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

/** A space of this name (its address is the same: names here are lower case), owned by an account that is signed in. */
async function ownedSpace(page: Page, prefix: string) {
  const owner = uniqueUsername('owner')
  const name = uniqueUsername(prefix)
  const slug = await createAccountWithSpace(owner, name)
  await signIn(page, owner)
  return { owner, name, slug }
}

function memberRow(page: Page, username: string) {
  return page.locator('.member-row').filter({ hasText: username })
}

test('an owner renames the space and moves its address: the page follows, the old address is gone', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { name, slug } = await ownedSpace(page, 'rename')

  await page.goto(`/s/${slug}/space`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await expect(page.getByLabel('Name')).toHaveValue(name)
  await expect(page.getByLabel('Address')).toHaveValue(slug)
  await expect(page.getByText('2 to 40 characters: a–z, 0–9 and -, not at the start or the end.')).toBeVisible()
  await expect(save).toBeDisabled()
  await expect(page.getByText("Links to this space's pages will stop working.")).toHaveCount(0)

  // A rename alone keeps the address, and needs no warning.
  await page.getByLabel('Name').fill(`${name} two`)
  await expect(save).toBeEnabled()
  await expect(page.getByText("Links to this space's pages will stop working.")).toHaveCount(0)
  await save.click()
  await expect(page.getByText('Saved.')).toBeVisible()
  await expect(page).toHaveURL(`/s/${slug}/space`)
  await expect(page.getByRole('heading', { name: `${name} two`, level: 1 })).toBeVisible()

  // An address that breaks the rules cannot be sent.
  await page.getByLabel('Address').fill('-x')
  await expect(save).toBeDisabled()

  // A new address warns, then moves the page to it.
  const moved = `${slug}-moved`
  await page.getByLabel('Address').fill(moved)
  await expect(page.getByText("Links to this space's pages will stop working. Links to an equipment keep working.")).toBeVisible()
  await expect(save).toBeEnabled()
  await save.click()
  await expect(page).toHaveURL(`/s/${moved}/space`)
  await expect(page.getByText('Saved.')).toBeVisible()
  await expect(page.getByLabel('Address')).toHaveValue(moved)

  // The old address names no space of the account's any more.
  await page.goto(`/s/${slug}/`)
  await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
})

test('a taken address says so under the field and keeps the page where it is', async ({ page, expectErrors }) => {
  const { slug } = await ownedSpace(page, 'taken')
  expectErrors(failedRequest('/api/session', 401), failedRequest(`/api/spaces/${slug}`, 409))
  const other = (await apiPost(page, '/spaces', { name: uniqueUsername('other') })).slug

  await page.goto(`/s/${slug}/space`)
  await page.getByLabel('Address').fill(other)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('This address is taken.')).toBeVisible()
  await expect(page).toHaveURL(`/s/${slug}/space`)
})

test('Make owner asks first, then a new owner can step down; stepping down asks too and leaves a member page', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { owner, name, slug } = await ownedSpace(page, 'roles')
  const bob = uniqueUsername('bob')
  await createMember(slug, owner, bob)

  await page.goto(`/s/${slug}/space`)
  await expect(page.locator('.member-row')).toHaveCount(2)
  await expect(memberRow(page, owner)).toContainText(`${owner} owner (you)`)
  await expect(memberRow(page, bob)).toContainText(`${bob} member`)
  // An owner's own row has no Remove.
  await memberRow(page, owner).getByRole('button', { name: `Actions for ${owner}` }).click()
  await expect(memberRow(page, owner).locator('.menu').getByRole('button', { name: 'Remove' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.menu')).toHaveCount(0)

  await memberRow(page, bob).getByRole('button', { name: `Actions for ${bob}` }).click()
  await memberRow(page, bob).locator('.menu').getByRole('button', { name: 'Make owner' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(`Make ${bob} an owner of ${name}? An owner invites and removes people, changes roles, renames the space and deletes it.`)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(memberRow(page, bob)).toContainText(`${bob} member`)

  await memberRow(page, bob).getByRole('button', { name: `Actions for ${bob}` }).click()
  await memberRow(page, bob).locator('.menu').getByRole('button', { name: 'Make owner' }).click()
  await dialog.getByRole('button', { name: 'Make owner' }).click()
  await expect(memberRow(page, bob)).toContainText(`${bob} owner`)

  // Make member on another owner is applied at once.
  await memberRow(page, bob).getByRole('button', { name: `Actions for ${bob}` }).click()
  await memberRow(page, bob).locator('.menu').getByRole('button', { name: 'Make member' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(memberRow(page, bob)).toContainText(`${bob} member`)
  await memberRow(page, bob).getByRole('button', { name: `Actions for ${bob}` }).click()
  await memberRow(page, bob).locator('.menu').getByRole('button', { name: 'Make owner' }).click()
  await dialog.getByRole('button', { name: 'Make owner' }).click()
  await expect(memberRow(page, bob)).toContainText(`${bob} owner`)

  // Stepping down asks, then the page is a member's.
  await memberRow(page, owner).getByRole('button', { name: `Actions for ${owner}` }).click()
  await memberRow(page, owner).locator('.menu').getByRole('button', { name: 'Make member' }).click()
  await expect(dialog).toContainText(`Stop being an owner of ${name}? You will no longer invite people, change roles, rename or delete the space. Another owner can make you one again.`)
  await dialog.getByRole('button', { name: 'Make member' }).click()
  await expect(memberRow(page, owner)).toContainText(`${owner} member (you)`)
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(0)
  await expect(page.getByRole('link', { name: `Delete ${name}` })).toHaveCount(0)
  await expect(page.getByRole('button', { name: `Leave ${name}` })).toBeVisible()
})

test('Remove asks first, in the danger style, then the member is gone and loses access', async ({ page, browser, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { owner, name, slug } = await ownedSpace(page, 'remove')
  const carol = uniqueUsername('carol')
  await createMember(slug, owner, carol)

  // The member, in a browser of its own, sees the space until it is removed.
  const carolContext = await browser.newContext()
  try {
    const carolPage = await carolContext.newPage()
    await signIn(carolPage, carol)
    await carolPage.goto(`/s/${slug}/`)
    await expect(carolPage.getByRole('heading', { name, level: 1 })).toBeVisible()

    await page.goto(`/s/${slug}/space`)
    await memberRow(page, carol).getByRole('button', { name: `Actions for ${carol}` }).click()
    await memberRow(page, carol).locator('.menu').getByRole('button', { name: 'Remove' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(`Remove ${carol} from ${name}? ${carol} loses access to its data at once, on every device. The data stays.`)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(memberRow(page, carol)).toBeVisible()

    await memberRow(page, carol).getByRole('button', { name: `Actions for ${carol}` }).click()
    await memberRow(page, carol).locator('.menu').getByRole('button', { name: 'Remove' }).click()
    const remove = dialog.getByRole('button', { name: 'Remove', exact: true })
    await expect(remove).toHaveClass(/button--danger/)
    await remove.click()
    await expect(dialog).toHaveCount(0)
    await expect(memberRow(page, carol)).toHaveCount(0)

    // The removed account loses the space at once.
    await carolPage.goto(`/s/${slug}/`)
    await expect(carolPage.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
  } finally {
    await carolContext.close()
  }
})

test('a space that is gone under the page says Space not found, and the page does not reload again and again', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401), failedRequest(/^\/api\/spaces\/[^/]+\/members$/, 404))
  const { slug } = await ownedSpace(page, 'gone')
  // An inconsistent server: the list the route reads has the space, the page's own list does not.
  let lists = 0
  await page.route('**/api/spaces', route => {
    if (route.request().method() !== 'GET') return route.fallback()
    lists += 1
    return lists % 2 === 1 ? route.fallback() : route.fulfill({ json: [] })
  })
  await page.goto(`/s/${slug}/space`)
  await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
  // A page that reloads again and again never goes quiet, and reads the list again.
  await page.waitForLoadState('networkidle')
  expect(lists).toBe(2)

  // The same when the members answer 404.
  await page.unroute('**/api/spaces')
  await page.route(`**/api/spaces/${slug}/members`, route => route.fulfill({ status: 404, json: { error: 'not found' } }))
  await page.goto(`/s/${slug}/space`)
  await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
  await expect(page).toHaveURL(`/s/${slug}/space`)
})

test("the last owner cannot step down or leave: the server's refusal is shown under the list", async ({ page, expectErrors }) => {
  const { owner, name, slug } = await ownedSpace(page, 'last')
  expectErrors(failedRequest('/api/session', 401), failedRequest(`/api/spaces/${slug}/members/${owner}`, 409))

  await page.goto(`/s/${slug}/space`)
  await memberRow(page, owner).getByRole('button', { name: `Actions for ${owner}` }).click()
  await memberRow(page, owner).locator('.menu').getByRole('button', { name: 'Make member' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Make member' }).click()
  await expect(page.getByRole('alert')).toHaveText('A space needs at least one owner.')
  await expect(memberRow(page, owner)).toContainText(`${owner} owner (you)`)

  await page.getByRole('button', { name: `Leave ${name}` }).click()
  await expect(page.getByRole('dialog')).toContainText(`Leave ${name}? You lose access to its data. An owner can invite you back.`)
  await page.getByRole('dialog').getByRole('button', { name: 'Leave' }).click()
  await expect(page.getByRole('alert')).toHaveText('You are the last owner. Make someone else an owner first, or delete the space.')
  await expect(page).toHaveURL(`/s/${slug}/space`)
})

test('an owner picks the drawing of the space, saved with the name and the address', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { name, slug } = await ownedSpace(page, 'drawing')

  await page.goto(`/s/${slug}/space`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()

  // The drawing picker shows the space's drawing, None by default.
  const picker = page.getByRole('group', { name: 'Drawing' })
  await expect(picker.getByRole('button', { name: 'None' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()

  // Picking a drawing enables Save on its own.
  await picker.getByRole('button', { name: 'House' }).click()
  await expect(picker.getByRole('button', { name: 'House' })).toHaveAttribute('aria-pressed', 'true')
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await expect(save).toBeEnabled()
  await save.click()
  await expect(page.getByText('Saved.')).toBeVisible()

  // The drawing shows on Home's header.
  await page.goto(`/s/${slug}/`)
  await expect(page.locator('.home-header__drawing')).toBeVisible()

  // Back on the space page, the picker shows the saved drawing.
  await page.goto(`/s/${slug}/space`)
  await expect(page.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'House' })).toHaveAttribute('aria-pressed', 'true')
})

test('a member sees the name and the address as text, leaves after a question, and lands on Create your first space', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const owner = uniqueUsername('owner')
  const name = uniqueUsername('leave')
  const slug = await createAccountWithSpace(owner, name)
  const dana = uniqueUsername('dana')
  await createMember(slug, owner, dana)
  await signIn(page, dana)

  await page.goto(`/s/${slug}/space`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  await expect(page.getByLabel('Name')).toHaveCount(0)
  await expect(page.getByText(`/s/${slug}`, { exact: false })).toBeVisible()
  await expect(memberRow(page, owner)).toContainText(`${owner} owner`)
  await expect(memberRow(page, dana)).toContainText(`${dana} member (you)`)
  await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(0)
  await expect(page.getByRole('link', { name: `Delete ${name}` })).toHaveCount(0)

  // The delete page is for owners: a member gets the space page.
  await page.goto(`/s/${slug}/space/delete`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()

  await page.getByRole('button', { name: `Leave ${name}` }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(`Leave ${name}? You lose access to its data. An owner can invite you back.`)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: `Leave ${name}` }).click()
  // Leave sends the same DELETE as Remove, which is in the danger style.
  await expect(dialog.getByRole('button', { name: 'Leave' })).toHaveClass(/button--danger/)
  await dialog.getByRole('button', { name: 'Leave' }).click()

  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: `Welcome, ${dana}.` })).toBeVisible()
  await page.goto(`/s/${slug}/`)
  await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
})

test('Delete counts what goes, asks for the name, then deletes the space and opens /', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { name, slug } = await ownedSpace(page, 'delete')
  const eq = await apiPost(page, `/spaces/${slug}/equipments`, { name: 'Delete Winch' })
  const task = await apiPost(page, `/spaces/${slug}/tasks`, { equipment_id: eq.id, name: 'Grease', months_interval: 6 })
  await apiPost(page, `/spaces/${slug}/interventions`, { task_id: task.id, date: '2026-01-15' })

  await page.goto(`/s/${slug}/space`)
  await page.getByRole('link', { name: `Delete ${name}` }).click()
  await expect(page).toHaveURL(`/s/${slug}/space/delete`)
  await expect(page.getByRole('heading', { name: `Delete ${name}?` })).toBeVisible()
  await expect(page.getByText("This deletes 1 equipment, 1 task and 1 job, with the equipment's documents. Its 1 member loses access; their account stays. This cannot be undone.")).toBeVisible()

  const field = page.getByLabel(`Type ${name} to confirm`)
  const del = page.getByRole('button', { name: 'Delete space' })
  await expect(del).toHaveClass(/button--danger/)
  await expect(del).toBeDisabled()
  await field.fill('something else')
  await expect(del).toBeDisabled()
  // Spaces at either end do not count.
  await field.fill(`  ${name} `)
  await expect(del).toBeEnabled()

  // Cancel goes back to the space page and deletes nothing.
  await page.getByRole('link', { name: 'Cancel' }).click()
  await expect(page).toHaveURL(`/s/${slug}/space`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()

  await page.goto(`/s/${slug}/space/delete`)
  await page.getByLabel(`Type ${name} to confirm`).fill(name)
  await page.getByRole('button', { name: 'Delete space' }).click()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: /^Welcome, / })).toBeVisible()
  await page.goto(`/s/${slug}/`)
  await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
})

test('an empty space reads "The space is empty."', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const { slug } = await ownedSpace(page, 'empty')
  await page.goto(`/s/${slug}/space/delete`)
  await expect(page.getByText('The space is empty. Its 1 member loses access; their account stays. This cannot be undone.')).toBeVisible()
})

test('Settings → Accounts shows the last-owner refusal under the list, and the account stays', async ({ page, expectErrors }) => {
  const admin = uniqueUsername('admin')
  await createAccount(admin, { admin: true })
  const owner = uniqueUsername('soleowner')
  await createAccountWithSpace(owner, uniqueUsername('sole'))
  expectErrors(failedRequest('/api/session', 401), failedRequest(`/api/accounts/${owner}`, 409))
  await signIn(page, admin)

  await page.goto('/settings')
  const row = page.locator('.account-row').filter({ hasText: owner })
  await row.getByRole('button', { name: `Actions for ${owner}` }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('This account is the last owner of a space.')
  await expect(row).toBeVisible()
})
