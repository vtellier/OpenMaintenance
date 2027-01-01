import { expect, failedRequest, test } from '../fixtures'
import type { Page } from '../fixtures'
import { addAccount, createAccount, createAdminInviteToken, PASSWORD, turnOnSecondFactor, uniqueUsername } from './instance'

/**
 * Flow, not a bug: a first visit to the pages open without a session follows
 * the browser (doc/localisation.md, "Which language is used").
 * Issue: #397
 */

const savedChoice = (page: Page) => page.evaluate(() => [
  localStorage.getItem('openmaintenance:locale:language'),
  localStorage.getItem('openmaintenance:locale:region'),
])

const visits = [
  {
    locale: 'fr-FR',
    lang: 'fr',
    invited: 'Vous êtes invité à rejoindre cette instance OpenMaintenance.',
    createAccount: 'Créer un compte',
    choose: 'Choisissez un mot de passe pour',
    newPassword: 'Nouveau mot de passe',
    username: 'Nom d\'utilisateur',
    password: 'Mot de passe',
    signIn: 'Connexion',
    code: 'Saisissez le code à 6 chiffres de votre application d\'authentification.',
  },
  {
    locale: 'es-ES',
    lang: 'es',
    invited: 'Estás invitado a unirte a esta instancia de OpenMaintenance.',
    createAccount: 'Crear cuenta',
    choose: 'Elige una contraseña para',
    newPassword: 'Nueva contraseña',
    username: 'Nombre de usuario',
    password: 'Contraseña',
    signIn: 'Iniciar sesión',
    code: 'Introduce el código de 6 dígitos de tu aplicación de autenticación.',
  },
]

for (const visit of visits) {
  test.describe(`with a browser in ${visit.locale}`, () => {
    test.use({ locale: visit.locale })

    test('the invite page is in the browser\'s language', async ({ page, expectErrors }) => {
      const admin = uniqueUsername('first-admin')
      await createAccount(admin, { admin: true })
      const token = await createAdminInviteToken(admin)
      expectErrors(failedRequest('/api/session', 401))

      await page.goto(`/invite#${token}`)
      await expect(page.locator('html')).toHaveAttribute('lang', visit.lang)
      await expect(page.getByText(visit.invited)).toBeVisible()
      await expect(page.getByRole('button', { name: visit.createAccount, exact: true })).toBeVisible()
      expect(await savedChoice(page)).toEqual([null, null])
    })

    test('the set-password page is in the browser\'s language', async ({ page }) => {
      const username = uniqueUsername('first-password')
      const token = addAccount(username)

      await page.goto(`/set-password#${token}`)
      await expect(page.locator('html')).toHaveAttribute('lang', visit.lang)
      await expect(page.getByText(`${visit.choose} ${username}`)).toBeVisible()
      await expect(page.getByLabel(visit.newPassword, { exact: true })).toBeVisible()
      expect(await savedChoice(page)).toEqual([null, null])
    })

    test('the sign-in page and its code step are in the browser\'s language', async ({ page, expectErrors }) => {
      const username = uniqueUsername('first-sign-in')
      await createAccount(username)
      await turnOnSecondFactor(username)
      expectErrors(failedRequest('/api/session', 401))

      await page.goto('/sign-in')
      await expect(page.locator('html')).toHaveAttribute('lang', visit.lang)
      await page.getByLabel(visit.username, { exact: true }).fill(username)
      await page.getByLabel(visit.password, { exact: true }).fill(PASSWORD)
      await page.getByRole('button', { name: visit.signIn, exact: true }).click()
      await expect(page.getByText(visit.code)).toBeVisible()
      expect(await savedChoice(page)).toEqual([null, null])
    })
  })
}
