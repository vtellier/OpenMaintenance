import { apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: a space's pages live under /s/<slug>/, and the addresses
 * from before v2.1.0 still open their page there (doc/gui/navigation.md,
 * "URL structure", "Addresses from before v2.1.0", "Default landing").
 * The other spaces specs need accounts: tests/sign-in/space-addresses.spec.ts.
 * Issue: #234
 */

test('an old /equipments/{id} bookmark opens the equipment under /s/<slug>/, and the old address is replaced', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Old Bookmark Winch' })

  await page.goto('/settings')
  await page.goto(`/equipments/${eq.id}/info`)
  await expect(page).toHaveURL(`/s/my-space/equipments/${eq.id}/info`)
  await expect(page.getByRole('heading', { name: 'Old Bookmark Winch', level: 1 })).toBeVisible()

  // Replaced: Back goes to the page before, not to the old address.
  await page.goBack()
  await expect(page).toHaveURL('/settings')
})

test('the old Equipments and History addresses, and /, open the space\'s pages', async ({ page }) => {
  await page.goto('/equipments')
  await expect(page).toHaveURL('/s/my-space/equipments')
  await expect(page.getByRole('heading', { name: 'Equipment', exact: true, level: 1 })).toBeVisible()

  await page.goto('/history')
  await expect(page).toHaveURL('/s/my-space/history')
  await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible()

  await page.goto('/')
  await expect(page).toHaveURL('/s/my-space/')
  await expect(page.getByRole('heading', { name: 'My space', level: 1 })).toBeVisible()
})

test('an old equipment address keeps its query string', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Old Bookmark Query Engine', tracks_hours: true, hours: 100 })

  await page.goto(`/equipments/${eq.id}/edit/hours/correct?hours=90`)
  await expect(page).toHaveURL(`/s/my-space/equipments/${eq.id}/edit/hours/correct?hours=90`)
  await expect(page.getByRole('heading', { name: 'Correct reading' })).toBeVisible()
})

test('a space page the account cannot reach says Space not found', async ({ page }) => {
  await page.goto('/s/no-such-space/equipments')
  await expect(page.getByRole('heading', { name: 'Space not found.' })).toBeVisible()
  await expect(page.getByText('This space does not exist, or you are not a member of it.')).toBeVisible()
  await page.getByRole('link', { name: 'Go to my spaces' }).click()
  await expect(page).toHaveURL('/s/my-space/')
})

test('the navigation links stay in the space, and Settings keeps the last space', async ({ page, isMobile }) => {
  await page.goto('/s/my-space/history')
  const nav = page.locator(isMobile ? '.navbar-mobile' : '.navbar-desktop')
  await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/s/my-space/')
  await expect(nav.getByRole('link', { name: 'Equipment' })).toHaveAttribute('href', '/s/my-space/equipments')
  await expect(nav.getByRole('link', { name: 'History' })).toHaveAttribute('href', '/s/my-space/history')

  await nav.getByRole('link', { name: 'Settings' }).click()
  await expect(page).toHaveURL('/settings')
  await expect(nav.getByRole('link', { name: 'Equipment' })).toHaveAttribute('href', '/s/my-space/equipments')
})
