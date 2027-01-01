import { expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: choosing the region in Settings (doc/gui/settings.md,
 * "Language and region").
 * Issue: #397
 */

const savedChoice = (page: Page) => page.evaluate(() => [
  localStorage.getItem('openmaintenance:locale:language'),
  localStorage.getItem('openmaintenance:locale:region'),
])

const chosenOption = (page: Page) => page.locator('#region option:checked')
const example = (page: Page) => page.locator('#region-example')

test('a region chosen in Settings applies at once and stays, and Automatic clears it', async ({ page }) => {
  await page.goto('/settings')
  const region = page.getByLabel('Region')
  await expect(region.locator('option')).toHaveCount(250)
  await expect(chosenOption(page)).toHaveText('Automatic (United States)')
  await expect(example(page)).toHaveText('Apr 24, 2027 · 12,500\u00a0h')
  await page.evaluate(() => { (window as unknown as { sameDocument: boolean }).sameDocument = true })

  await region.selectOption({ label: 'United Kingdom' })
  await expect(example(page)).toHaveText('24 Apr 2027 · 12,500\u00a0h')
  await expect(chosenOption(page)).toHaveText('United Kingdom')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('#language option:checked')).toHaveText('Automatic (English)')
  expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument)).toBe(true)
  expect(await savedChoice(page)).toEqual([null, 'GB'])

  await page.goto('/s/my-space/')
  await expect(page.locator('.home-header__date')).toHaveText(/^[A-Z][a-z]+day,? \d{1,2} [A-Z][a-z]+$/)

  await page.goto('/settings')
  await expect(chosenOption(page)).toHaveText('United Kingdom')
  await region.selectOption('FR')
  await expect(example(page)).toHaveText('24 Apr 2027 · 12\u202f500\u00a0h')

  await region.selectOption('')
  await expect(example(page)).toHaveText('Apr 24, 2027 · 12,500\u00a0h')
  await expect(chosenOption(page)).toHaveText('Automatic (United States)')
  await expect(page.getByText('Saved on this device only.')).toHaveCount(0)
  expect(await savedChoice(page)).toEqual([null, null])
})

test('regions are named and ordered in the language in use', async ({ page }) => {
  await page.goto('/settings')
  await page.locator('#language').selectOption('fr')
  const region = page.getByLabel('Région')
  await expect(chosenOption(page)).toHaveText('Automatique (États-Unis)')
  await expect(region.locator('option[value="GB"]')).toHaveText('Royaume-Uni')
  const names = await region.locator('option').allTextContents()
  expect(names.indexOf('États-Unis')).toBeGreaterThan(0)
  expect(names.indexOf('États-Unis')).toBeLessThan(names.indexOf('France'))
  await region.selectOption('ES')
  await expect(example(page)).toHaveText('24 avr. 2027 · 12.500\u00a0h')
  expect(await savedChoice(page)).toEqual(['fr', 'ES'])
})

test('a code outside the table left in the browser is not applied', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('openmaintenance:locale:region', 'ZZ'))
  await page.goto('/settings')
  await expect(chosenOption(page)).toHaveText('Automatic (United States)')
  await expect(example(page)).toHaveText('Apr 24, 2027 · 12,500\u00a0h')
})

test.describe('with a browser in German', () => {
  test.use({ locale: 'de-DE' })

  test('a region Intl has no numbers for does not take the machine\'s', async ({ page }) => {
    await page.goto('/settings')
    await page.getByLabel('Region').selectOption('IS')
    await expect(example(page)).toHaveText(/ · 12,500\u00a0h$/)
  })
})
