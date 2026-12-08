import { expect, failedRequest, test } from '../fixtures'

/**
 * Bug: when `GET /api/spaces` failed and no space was remembered (a new
 * device, or right after signing out), `/` said "You are not in any space
 * yet" and invited the user to create a duplicate space. A server error now
 * says the list could not be loaded (doc/gui/navigation.md, "Default
 * landing"). Open instance, fresh context: nothing is remembered.
 * Issue: #234
 */

test('/ says the spaces could not be loaded, not that the account has none', async ({ page, expectErrors }) => {
  expectErrors(failedRequest('/api/spaces', 500))
  await page.route('**/api/spaces', route =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) })
      : route.continue())

  await page.goto('/')

  await expect(page.getByRole('alert')).toHaveText('Could not load your spaces. Try again.')
  await expect(page.getByText('You are not in any space yet')).toHaveCount(0)
  await expect(page).toHaveURL('/')
})
