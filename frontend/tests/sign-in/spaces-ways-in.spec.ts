import { apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { createAccount, createAccountWithSpace, PASSWORD, uniqueUsername } from './instance'

/**
 * Flow, not a bug: the ways into the spaces (doc/gui/spaces.md, "New space",
 * "Create your first space"; doc/gui/navigation.md, "The space switcher";
 * doc/gui/settings.md, "Spaces"). Runs against its own instance
 * (pnpm test:sign-in), where accounts exist. The main suite's
 * spaces-open-instance.spec.ts covers the open instance, which has none of them.
 * Issue: #234
 */

// The first account an instance gets owns the open instance's space, and would
// not be in no space: make one that does not matter before any spec runs, so
// the specs below also pass when this file runs alone.
test.beforeAll(async () => {
  await createAccount(uniqueUsername('seed'))
})

async function signIn(page: Page, username: string) {
  await page.goto('/sign-in')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  // Home's h1 is the space's name, or "Welcome, <name>." in no space; the
  // sign-in page has no heading, so a level-1 heading means signed in.
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

/** An account with no space, signed in. */
async function signedInWithNoSpace(page: Page, prefix: string): Promise<string> {
  const username = uniqueUsername(prefix)
  await createAccount(username)
  await signIn(page, username)
  return username
}

test('an account in no space creates its first space from /, and lands on its empty Dashboard', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const username = await signedInWithNoSpace(page, 'first')

  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: `Welcome, ${username}.` })).toBeVisible()
  await expect(page.getByText('You are not in any space yet.')).toBeVisible()
  await expect(page.getByText("To join someone else's space, ask one of its owners for an invite link.")).toBeVisible()

  // The navigation is there; its space sections lead back to `/`.
  const nav = page.locator('.navbar-desktop').or(page.locator('.navbar-mobile')).filter({ visible: true })
  await expect(nav.getByRole('link', { name: 'Equipment' })).toHaveAttribute('href', '/')

  const create = page.getByRole('button', { name: 'Create space' })
  await expect(create).toBeDisabled()
  await page.getByLabel('Name').fill('Our first boat')
  await expect(create).toBeEnabled()
  await create.click()

  // Both projects run this on one database: the address may carry a number.
  await expect(page).toHaveURL(/\/s\/our-first-boat(-\d+)?\/$/)
  await expect(page.getByRole('heading', { name: 'Our first boat', level: 1 })).toBeVisible()
  // One space: no switcher.
  await expect(page.getByRole('button', { name: 'Our first boat' })).toHaveCount(0)
})

test('Create your first space picks a drawing, shown on the new space\'s Home header', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  await signedInWithNoSpace(page, 'firstdrawing')

  // The picker shows Boat, Car, House and None, None pressed by default.
  const picker = page.getByRole('group', { name: 'Drawing' })
  await expect(picker.getByRole('button', { name: 'Boat' })).toHaveAttribute('aria-pressed', 'false')
  await expect(picker.getByRole('button', { name: 'Car' })).toHaveAttribute('aria-pressed', 'false')
  await expect(picker.getByRole('button', { name: 'House' })).toHaveAttribute('aria-pressed', 'false')
  await expect(picker.getByRole('button', { name: 'None' })).toHaveAttribute('aria-pressed', 'true')

  await page.getByLabel('Name').fill('First Drawing Boat')
  await picker.getByRole('button', { name: 'Boat' }).click()
  await expect(picker.getByRole('button', { name: 'Boat' })).toHaveAttribute('aria-pressed', 'true')
  await expect(picker.getByRole('button', { name: 'None' })).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Create space' }).click()

  // Both projects run this on one database: the address may carry a number.
  await expect(page).toHaveURL(/\/s\/first-drawing-boat(-\d+)?\/$/)
  // The drawing shows on Home's header.
  await expect(page.locator('.home-header__drawing')).toBeVisible()
})

test('an account in no space keeps Log work in both bars and reaches Settings on a phone', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  await signedInWithNoSpace(page, 'nav')

  // Home, Equipment, Log work, History and Search lead to `/`, as there is
  // no space to show (doc/gui/spaces.md, "Create your first space").
  if (test.info().project.name === 'sign-in-mobile') {
    const tabs = page.locator('.navbar-mobile')
    await expect(tabs.getByRole('link', { name: 'Log work' })).toHaveAttribute('href', '/')
    // Settings works as everywhere: on a phone it is the gear at the top
    // right, which Home has and this page must have too, or there is no way
    // to Settings — and so no Sign out.
    const gear = page.getByRole('link', { name: 'Settings' })
    await expect(gear).toBeVisible()
    await gear.click()
    await expect(page).toHaveURL('/settings')
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  } else {
    const bar = page.locator('.navbar-desktop')
    await expect(bar.getByRole('link', { name: 'Log work' })).toHaveAttribute('href', '/')
    await expect(bar.getByRole('link', { name: 'Settings' })).toBeVisible()
  }
})

test('Settings lists the spaces with their role and creates a second one, which brings the switcher', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const username = uniqueUsername('settings')
  const slug = await createAccountWithSpace(username, 'Settings Boat')
  await signIn(page, username)

  await page.goto('/settings')
  const section = page.locator('.settings-section').filter({ has: page.getByRole('heading', { name: 'Spaces' }) })
  await expect(section.getByRole('link', { name: /Settings Boat/ })).toHaveAttribute('href', `/s/${slug}/space`)
  await expect(section.getByText('owner')).toBeVisible()
  // Spaces comes first, before Account.
  const titles = await page.locator('.settings-section__title').allTextContents()
  expect(titles.slice(0, 2)).toEqual(['Spaces', 'Account'])

  await page.goto(`/s/${slug}/`)
  await expect(page.getByRole('button', { name: 'Settings Boat' })).toHaveCount(0)

  await page.goto('/settings')
  await section.getByRole('button', { name: '+ New space' }).click()
  const dialog = page.getByRole('dialog', { name: 'New space' })
  await dialog.getByLabel('Name').fill('Settings House')
  await dialog.getByRole('button', { name: 'Create' }).click()

  await expect(page).toHaveURL(/\/s\/settings-house(-\d+)?\/$/)
  // Two spaces: the switcher reads the current one's name. On a phone it is
  // the header's title and the plain name (the h1) is hidden; from 1024 px
  // up the name is the h1 (doc/gui/navigation.md, "The space switcher").
  if (test.info().project.name !== 'sign-in-mobile') {
    await expect(page.getByRole('heading', { name: 'Settings House', level: 1 })).toBeVisible()
  }
  await expect(page.getByRole('button', { name: 'Settings House' })).toBeVisible()
})

test('an account in no space reads so in Settings, above + New space', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  await signedInWithNoSpace(page, 'nospace')

  await page.goto('/settings')
  const section = page.locator('.settings-section').filter({ has: page.getByRole('heading', { name: 'Spaces' }) })
  await expect(section.getByText('You are not in any space yet.')).toBeVisible()
  await expect(section.getByRole('button', { name: '+ New space' })).toBeVisible()
})

test('the switcher opens the same section in the other space, or its Dashboard from an equipment', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const username = uniqueUsername('switch')
  await createAccount(username)
  await signIn(page, username)
  const alpha = (await apiPost(page, '/spaces', { name: 'Switch Alpha' })).slug
  const beta = (await apiPost(page, '/spaces', { name: 'Switch Beta' })).slug
  const winch = await apiPost(page, `/spaces/${alpha}/equipments`, { name: 'Switch Alpha Winch' })

  const mobile = test.info().project.name === 'sign-in-mobile'
  await page.goto(`/s/${alpha}/equipments`)
  // On a phone the switcher is the title of Home's header only: the other
  // pages do not show it (doc/gui/navigation.md, "The space switcher").
  // From 1024 px up it is in the top bar.
  const switcher = page.getByRole('button', { name: 'Switch Alpha', exact: true })
  if (mobile) {
    await expect(switcher).toHaveCount(0)
    await page.goto(`/s/${alpha}/`)
    await expect(page.locator('.home-header').getByRole('button', { name: 'Switch Alpha', exact: true })).toBeVisible()
    await expect(page.locator('.navbar-mobile').locator('.space-switcher')).toHaveCount(0)
  } else {
    await expect(page.locator('.navbar-desktop').getByRole('button', { name: 'Switch Alpha', exact: true })).toBeVisible()
  }
  await switcher.click()
  const menu = page.locator('.space-switcher__menu')
  await expect(menu.getByRole('link', { name: 'Switch Alpha' })).toHaveAttribute('aria-current', 'true')
  await expect(menu.getByRole('link', { name: 'Switch Beta' })).not.toHaveAttribute('aria-current', 'true')
  await expect(menu.getByRole('link', { name: 'Space settings' })).toHaveAttribute('href', `/s/${alpha}/space`)
  await menu.getByRole('link', { name: 'Switch Beta' }).click()

  // The same section in the other space; from Home, its Home.
  if (mobile) {
    await expect(page).toHaveURL(`/s/${beta}/`)
    // On a phone the switcher is the header's title; the plain name is hidden.
    await expect(page.locator('.home-header').getByRole('button', { name: 'Switch Beta', exact: true })).toBeVisible()
  } else {
    await expect(page).toHaveURL(`/s/${beta}/equipments`)
    await expect(page.getByRole('heading', { name: 'Equipment', exact: true, level: 1 })).toBeVisible()
    await expect(page.getByText('Switch Alpha Winch')).toHaveCount(0)
  }
  await expect(page.getByRole('button', { name: 'Switch Beta', exact: true })).toBeVisible()

  // From a page about one thing, the other space's Home. On a phone no
  // equipment page shows the switcher, so the switch is made from Home.
  await page.goto(`/s/${alpha}/equipments/${winch.id}`)
  if (mobile) {
    await expect(page.getByRole('button', { name: 'Switch Alpha', exact: true })).toHaveCount(0)
    await page.goto(`/s/${alpha}/`)
  }
  await page.getByRole('button', { name: 'Switch Alpha', exact: true }).click()
  await page.locator('.space-switcher__menu').getByRole('link', { name: 'Switch Beta' }).click()
  await expect(page).toHaveURL(`/s/${beta}/`)

  // Escape and a click outside close the menu.
  await page.getByRole('button', { name: 'Switch Beta', exact: true }).click()
  await expect(page.locator('.space-switcher__menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.space-switcher__menu')).toHaveCount(0)
  await page.getByRole('button', { name: 'Switch Beta', exact: true }).click()
  const size = page.viewportSize()!
  await page.mouse.click(size.width - 5, size.height / 2)
  await expect(page.locator('.space-switcher__menu')).toHaveCount(0)
})

test('the switcher creates a space from its menu, and tells two spaces of one name apart', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const username = uniqueUsername('menu')
  await createAccount(username)
  await signIn(page, username)
  const first = (await apiPost(page, '/spaces', { name: 'Twin' })).slug
  const second = (await apiPost(page, '/spaces', { name: 'Twin' })).slug

  await page.goto(`/s/${first}/`)
  await page.getByRole('button', { name: /^Twin/ }).click()
  const menu = page.locator('.space-switcher__menu')
  // The address follows a name two spaces share.
  await expect(menu.getByRole('link', { name: `Twin · ${first}`, exact: true })).toBeVisible()
  await expect(menu.getByRole('link', { name: `Twin · ${second}`, exact: true })).toBeVisible()

  await menu.getByRole('button', { name: '+ New space' }).click()
  const dialog = page.getByRole('dialog', { name: 'New space' })
  const create = dialog.getByRole('button', { name: 'Create' })
  await expect(create).toBeDisabled()
  await dialog.getByLabel('Name').fill('Menu Made')
  // Cancel with changes asks first (doc/gui/design.md, "Common parts"), and
  // Leave creates nothing.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('alertdialog', { name: 'Leave without saving?' })).toBeVisible()
  await page.getByRole('button', { name: 'Leave' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(`/s/${first}/`)

  // Cancel created nothing.
  await page.getByRole('button', { name: /^Twin/ }).click()
  await expect(page.locator('.space-switcher__menu').getByRole('link', { name: 'Menu Made' })).toHaveCount(0)
  await page.locator('.space-switcher__menu').getByRole('button', { name: '+ New space' }).click()
  await page.getByRole('dialog', { name: 'New space' }).getByLabel('Name').fill('Menu Made')
  await page.getByRole('dialog', { name: 'New space' }).getByRole('button', { name: 'Create' }).click()
  await expect(page).toHaveURL(/\/s\/menu-made(-\d+)?\/$/)
})

test('the New space dialog picks a drawing, shown on the new space\'s Home header', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const username = uniqueUsername('drawing')
  await createAccount(username)
  await signIn(page, username)

  await page.goto('/settings')
  const section = page.locator('.settings-section').filter({ has: page.getByRole('heading', { name: 'Spaces' }) })
  await section.getByRole('button', { name: '+ New space' }).click()
  const dialog = page.getByRole('dialog', { name: 'New space' })

  // The drawing picker shows Boat, Car, House and None, None pressed by default.
  const picker = dialog.getByRole('group', { name: 'Drawing' })
  await expect(picker.getByRole('button', { name: 'Boat' })).toHaveAttribute('aria-pressed', 'false')
  await expect(picker.getByRole('button', { name: 'Car' })).toHaveAttribute('aria-pressed', 'false')
  await expect(picker.getByRole('button', { name: 'House' })).toHaveAttribute('aria-pressed', 'false')
  await expect(picker.getByRole('button', { name: 'None' })).toHaveAttribute('aria-pressed', 'true')

  await dialog.getByLabel('Name').fill('Drawing Boat')
  await picker.getByRole('button', { name: 'Boat' }).click()
  await expect(picker.getByRole('button', { name: 'Boat' })).toHaveAttribute('aria-pressed', 'true')
  await expect(picker.getByRole('button', { name: 'None' })).toHaveAttribute('aria-pressed', 'false')
  await dialog.getByRole('button', { name: 'Create' }).click()

  await expect(page).toHaveURL(/\/s\/drawing-boat(-\d+)?\/$/)
  // The drawing shows on Home's header.
  await expect(page.locator('.home-header__drawing')).toBeVisible()
})

test("a refused New space shows the server's reason under the field and creates nothing", async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401), failedRequest('/api/spaces', 400))
  await signedInWithNoSpace(page, 'refused')
  await page.route('**/api/spaces', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Name is too long' }) })
    : route.fallback())

  await page.getByLabel('Name').fill('Refused Boat')
  await page.getByRole('button', { name: 'Create space' }).click()
  // Under the field, as in the New space dialog.
  await expect(page.locator('.form-field').filter({ has: page.getByLabel('Name') }).getByText('Name is too long')).toBeVisible()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('button', { name: 'Create space' })).toBeEnabled()
})

test('the New space dialog is the shared form of the new look: Escape, the focus kept inside, changes asked about', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/session', 401))
  const username = uniqueUsername('form')
  await createAccount(username)
  await signIn(page, username)

  await page.goto('/settings')
  const section = page.locator('.settings-section').filter({ has: page.getByRole('heading', { name: 'Spaces' }) })
  await section.getByRole('button', { name: '+ New space' }).click()
  const dialog = page.getByRole('dialog', { name: 'New space' })
  await expect(dialog).toBeVisible()
  // The dialog takes the focus: the Name field, its autoFocus.
  await expect(dialog.getByLabel('Name')).toBeFocused()

  // Tab goes round the dialog's controls and never leaves it.
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null)).toBe(true)
  }

  // Escape closes a clean form at once.
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // With changes, Escape asks first; Keep editing keeps them, Leave drops them.
  await section.getByRole('button', { name: '+ New space' }).click()
  await dialog.getByLabel('Name').fill('Form Boat')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('alertdialog', { name: 'Leave without saving?' })).toBeVisible()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expect(dialog.getByLabel('Name')).toHaveValue('Form Boat')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Leave' }).click()
  await expect(dialog).toHaveCount(0)
})

test.describe('on a 360 px wide phone', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  test('the New space dialog is a full-screen sheet with Create in view', async ({ page, expectErrors }) => {
    expectErrors(failedRequest('/api/session', 401))
    const username = uniqueUsername('sheet')
    await createAccount(username)
    await signIn(page, username)

    await page.goto('/settings')
    const section = page.locator('.settings-section').filter({ has: page.getByRole('heading', { name: 'Spaces' }) })
    await section.getByRole('button', { name: '+ New space' }).click()
    const sheet = page.locator('.dialog--sheet')
    await expect(sheet).toBeVisible()
    const box = await sheet.boundingBox()
    expect(box?.x).toBe(0)
    expect(box?.y).toBe(0)
    expect(box?.width).toBe(360)
    expect(box?.height).toBe(740)
    await expect(sheet.getByRole('button', { name: 'Create' })).toBeInViewport()
  })
})

// A page that holds something else asks before the new space's Dashboard
// opens: the dialog is done with all the same, so staying leaves the draft
// usable, not a form locked on Saving... over it (#345).
test('a new space created over a draft closes its form, and staying keeps the draft', async ({ page, expectErrors }) => {
  test.skip(test.info().project.name === 'sign-in-mobile', 'Log work on a phone has no switcher')
  expectErrors(failedRequest('/api/session', 401))
  const username = uniqueUsername('newspace-draft')
  await createAccount(username)
  await signIn(page, username)
  const alpha = (await apiPost(page, '/spaces', { name: 'Draft Alpha' })).slug
  await apiPost(page, '/spaces', { name: 'Draft Beta' })
  const askings: string[] = []
  page.on('dialog', dialog => {
    askings.push(dialog.type())
    void dialog.dismiss()
  })

  await page.goto(`/s/${alpha}/log`)
  const oneOff = page.getByLabel('One-off repair')
  await oneOff.fill('Typed, not saved')
  await page.getByRole('button', { name: 'Draft Alpha' }).click()
  await page.getByRole('button', { name: '+ New space' }).click()
  const dialog = page.getByRole('dialog', { name: 'New space' })
  await dialog.getByLabel('Name').fill('Draft Gamma')
  await dialog.getByRole('button', { name: 'Create' }).click()

  await expect.poll(() => askings).toEqual(['beforeunload'])
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(`/s/${alpha}/log`)
  await expect(oneOff).toHaveValue('Typed, not saved')
})
