import { expect, test } from '../fixtures'

/**
 * Flow, not a bug: Language and region fits a phone with the longest region
 * names (doc/gui/settings.md, "Language and region").
 * Issue: #397
 *
 * Runs only in the `mobile` project (playwright.config.ts).
 */

const languages = [
  { language: 'en', label: 'Region' },
  { language: 'fr', label: 'Région' },
  { language: 'es', label: 'Región' },
]

for (const { language, label } of languages) {
  test(`the region field fits the page in ${language}`, async ({ page }) => {
    await page.goto('/settings')
    await page.locator('#language').selectOption(language)
    await page.getByLabel(label).selectOption('GS')
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    expect(widths[0]).toBeLessThanOrEqual(widths[1])
    const box = (await page.getByLabel(label).boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(widths[1])
  })
}
