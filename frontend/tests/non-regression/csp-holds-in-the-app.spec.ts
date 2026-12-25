import { apiPost, expect, test } from '../fixtures'
import { EXTERNAL_SERVER } from '../target'

/**
 * Flow, not a bug: the Content-Security-Policy the binary sends holds in the
 * app (doc/server.md, "Security headers"): the headers are on the page, no
 * script, style, image, font or connection is refused, and the emoji picker
 * (emoji-picker-element, styles in a shadow DOM) still works.
 * The Vite dev server sends no policy, so this runs only against the binary
 * (`pnpm test:prod`). The style hash in the expected policy is the picker's
 * `<style>` text: when emoji-picker-element is upgraded and this fails with a
 * violation, recompute it (doc/server.md). A refused load also logs a console error, which the
 * shared fixture fails on; the `securitypolicyviolation` events below name it.
 * Issue: #230
 */
test.skip(!EXTERNAL_SERVER, 'the Vite dev server sends no policy: run it with pnpm test:prod')

test('the app and its emoji picker run under the policy with no violation', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __violations: string[] }
    w.__violations = []
    document.addEventListener('securitypolicyviolation', e => {
      w.__violations.push(`${e.violatedDirective} blocked ${e.blockedURI || e.sample || 'inline'}`)
    })
  })

  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Policy Holds Dinghy', icon: '⛵' })
  const response = await page.goto(`/s/my-space/equipments/${eq.id}`)
  const headers = response!.headers()
  expect(headers['content-security-policy']).toBe(
    "default-src 'self'; style-src-elem 'self' 'sha256-rg2BpwZ4T9EADaas/dlxn0KsISPDXXIabE9pnJ++3UQ='; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  )
  expect(headers['x-content-type-options']).toBe('nosniff')
  await expect(page.getByRole('heading', { name: 'Policy Holds Dinghy' })).toBeVisible()

  // The emoji picker: its shadow DOM styles, its data, and a choice. Since
  // #322 it opens from the edit form's Icon field, the detail header's avatar
  // that opened it here being gone.
  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  await page.getByRole('button', { name: 'Choose icon' }).click()
  const first = page.getByRole('region', { name: 'Emoji picker' }).getByRole('menuitem').first()
  await expect(first).toBeVisible()
  const chosen = (await first.textContent())!.trim()
  await first.click()
  await expect(page.locator('.icon-picker__popover')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Choose icon' })).toContainText(chosen)

  const violations = await page.evaluate(() => (window as unknown as { __violations: string[] }).__violations)
  expect(violations).toEqual([])
})
