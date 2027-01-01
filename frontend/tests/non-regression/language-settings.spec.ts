import { expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: choosing the language in Settings (doc/gui/settings.md,
 * "Language and region").
 * Issue: #397
 */

const savedChoice = (page: Page) => page.evaluate(() => [
  localStorage.getItem('openmaintenance:locale:language'),
  localStorage.getItem('openmaintenance:locale:region'),
])

const chosenOption = (page: Page) => page.locator('#language option:checked')

test('a language chosen in Settings applies at once and stays, and Automatic clears it', async ({ page }) => {
  await page.goto('/settings')
  const language = page.locator('#language')
  await expect(page.getByRole('heading', { name: 'Language and region' })).toBeVisible()
  await expect(language.locator('option')).toHaveText(['Automatic (English)', 'English', 'Français', 'Español'])
  await expect(chosenOption(page)).toHaveText('Automatic (English)')
  await page.evaluate(() => { (window as unknown as { sameDocument: boolean }).sameDocument = true })

  await language.focus()
  await language.selectOption({ label: 'Français' })
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page).toHaveTitle('Paramètres | OpenMaintenance')
  await expect(page.getByRole('heading', { name: 'Paramètres', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Apparence' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Langue et région' })).toBeVisible()
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Accueil', exact: true })).toBeVisible()
  await expect(page.getByRole('searchbox')).toHaveAttribute('placeholder', 'Tâches, commentaires, documents')
  await expect(page.getByText(/^État\s:\s/)).toBeVisible()
  await expect(language).toBeFocused()
  await expect(chosenOption(page)).toHaveText('Français')
  await expect(language.locator('option').first()).toHaveText('Automatique (English)')
  expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument)).toBe(true)
  expect(await savedChoice(page)).toEqual(['fr', null])

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Paramètres', level: 1 })).toBeVisible()
  await expect(chosenOption(page)).toHaveText('Français')

  await language.selectOption({ label: 'Español' })
  await expect(page).toHaveTitle('Configuración | OpenMaintenance')
  await expect(page.getByRole('heading', { name: 'Apariencia' })).toBeVisible()

  await language.selectOption({ value: '' })
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle('Settings | OpenMaintenance')
  await expect(page.getByRole('heading', { name: 'Appearance' })).toBeVisible()
  await expect(chosenOption(page)).toHaveText('Automatic (English)')
  await expect(page.getByText('Saved on this device only.')).toHaveCount(0)
  expect(await savedChoice(page)).toEqual([null, null])
})

test.describe('with a browser in French', () => {
  test.use({ locale: 'fr-FR' })

  test('Automatic names French', async ({ page }) => {
    await page.goto('/settings')
    await expect(chosenOption(page)).toHaveText('Automatique (Français)')
  })
})
