import { expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: a first visit follows the browser (doc/localisation.md,
 * "Which language is used").
 * Issue: #397
 */

const savedChoice = (page: Page) => page.evaluate(() => [
  localStorage.getItem('openmaintenance:locale:language'),
  localStorage.getItem('openmaintenance:locale:region'),
])

const visits = [
  { locale: 'en-US', lang: 'en', heading: 'Home', date: /^[A-Z][a-z]+day, [A-Z][a-z]+ \d{1,2}$/ },
  { locale: 'fr-FR', lang: 'fr', heading: 'Accueil', date: /^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) \d{1,2}(er)? \p{L}+$/iu },
  { locale: 'es-ES', lang: 'es', heading: 'Inicio', date: /^(lunes|martes|miércoles|jueves|viernes|sábado|domingo), \d{1,2} de \p{L}+$/iu },
]

for (const { locale, lang, heading, date } of visits) {
  test.describe(`with a browser in ${locale}`, () => {
    test.use({ locale })

    test('a first visit follows the browser and saves nothing', async ({ page }) => {
      await page.goto('/s/my-space/')
      await expect(page.locator('html')).toHaveAttribute('lang', lang)
      await expect(page.getByRole('navigation').getByRole('link', { name: heading, exact: true })).toBeVisible()
      await expect(page).toHaveTitle(`${heading} | OpenMaintenance`)
      await expect(page.locator('.home-header__date')).toHaveText(date)
      expect(await savedChoice(page)).toEqual([null, null])
    })
  })
}

test.describe('with a browser in French and English saved', () => {
  test.use({ locale: 'fr-FR' })

  test('the saved choice wins over the browser', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('openmaintenance:locale:language', 'en'))
    await page.goto('/s/my-space/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Home', exact: true })).toBeVisible()
  })
})

test.describe('with a browser in French, what is downloaded', () => {
  test.use({ locale: 'fr-FR' })

  test('only the language in use is loaded, and another when it is chosen', async ({ page }) => {
    const scripts: Promise<string>[] = []
    page.on('response', response => {
      if (response.request().resourceType() === 'script') scripts.push(response.text())
    })
    const downloaded = async () => (await Promise.all(scripts)).join('\n')

    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Paramètres', level: 1 })).toBeVisible()
    expect(await downloaded()).toContain('Choisissez un mot de passe')
    expect(await downloaded()).not.toContain('Nombre de usuario')

    await page.locator('#language').selectOption('es')
    await expect(page.getByRole('heading', { name: 'Configuración', level: 1 })).toBeVisible()
    expect(await downloaded()).toContain('Nombre de usuario')
  })
})
