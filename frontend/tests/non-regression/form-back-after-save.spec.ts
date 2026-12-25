import { apiPost, expect, test } from '../fixtures'
import type { ErrorMatcher, Page } from '../fixtures'
import { EXTERNAL_SERVER } from '../target'

/**
 * Bug: the browser keeps a page it left and shows it again on Back, as it was
 * left: a form that had saved and opened another page came back locked on
 * "Saving..." for good, its Cancel disabled, and "Leave without saving?"
 * answered with Leave came back still open (doc/gui/design.md, "Common parts":
 * Form).
 * Issue: #345
 */

// Playwright turns that cache off, and only the full Chromium has it.
test.use({ channel: 'chromium', launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } })

/** The dev server's reload socket is closed when its page is kept, which Chromium logs. */
function expectKeptPage(expectErrors: (...matchers: ErrorMatcher[]) => void) {
  if (!EXTERNAL_SERVER) expectErrors(/^WebSocket connection to .* failed: Page entered Back-Forward Cache\.$/)
}

/** Back, to a page the browser kept: without that, these tests would prove nothing. */
async function back(page: Page) {
  // Later, so the call has answered before the page goes.
  await page.evaluate(() => { setTimeout(() => history.back(), 100) })
  // Rides out the page going, and the load that may follow the restore.
  await page.waitForFunction(() => sessionStorage.getItem('kept') === 'yes')
}

test.beforeEach(async ({ page }) => {
  // Registered in every document before the app's own, so it is told of a restore first.
  await page.addInitScript(() => {
    window.addEventListener('pageshow', e => { if (e.persisted) sessionStorage.setItem('kept', 'yes') })
  })
})

test('Back after a new task is saved shows a page that can be used', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FBS Task Boat' })
  expectKeptPage(expectErrors)

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'New task in the program' })
  await form.getByLabel('Name *').fill('FBS Task')
  await form.getByLabel('Every, in months').fill('6')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'FBS Task', level: 1, exact: true })).toBeVisible()

  await back(page)

  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('link', { name: /FBS Task/ })).toBeVisible()
})

test('Back after Edit equipment is saved shows a form that can be used', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FBS Edit Boat' })
  expectKeptPage(expectErrors)

  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  const notes = page.getByPlaceholder('Optional notes')
  await notes.fill('FBS saved notes')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))

  await back(page)

  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  await expect(notes).toHaveValue('FBS saved notes')
  await page.getByRole('link', { name: 'Cancel' }).click()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))
})

test('Back after Leave shows no question still open', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'FBS Leave Boat' })
  expectKeptPage(expectErrors)

  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  await page.getByPlaceholder('Optional notes').fill('FBS dropped notes')
  await page.getByRole('link', { name: 'Cancel' }).click()
  await page.getByRole('alertdialog', { name: 'Leave without saving?' }).getByRole('button', { name: 'Leave' }).click()
  await expect(page).toHaveURL(new RegExp(`/equipments/${eq.id}$`))

  await back(page)

  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page.getByPlaceholder('Optional notes')).toHaveValue('')
})
