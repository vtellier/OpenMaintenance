import { expect, test } from '../fixtures'

/**
 * Bug: Lingui translation functions throw when locale is not activated.
 * entry-client.tsx uses i18n._(language) instead of i18n.activate(bcp47).
 * 32 Playwright tests fail with "Lingui: Attempted to call a translation
 * function without setting a locale."
 * Fixed in: issue #387
 */
test('document title shows translated text with saved French locale', async ({ page }) => {
  // Save French as the language choice before the page loads
  await page.addInitScript(() => {
    localStorage.setItem('openmaintenance:locale:language', 'fr')
  })

  // Navigate to the dashboard
  await page.goto('/s/my-space/')

  // The document title should show French translation
  // This will fail with "Lingui: Attempted to call a translation function without setting a locale"
  // because i18n._() is used instead of i18n.activate() in entry-client.tsx
  await expect(page).toHaveTitle(/Accueil/) // French for "Home"
})
