import { expect, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: the Settings screen's Appearance, Backup and About
 * sections (doc/gui/settings.md). The update check is pinned by
 * manual-update-check.spec.ts and update-status-not-shown-when-check-pending.spec.ts.
 * Issue: #150, new look #327
 */

/** A theme choice of the segmented picker: a button with aria-pressed. */
function themeOption(page: Page, name: 'Auto' | 'Light' | 'Dark') {
  return page.getByRole('button', { name, exact: true })
}

async function expectChosen(page: Page, name: 'Auto' | 'Light' | 'Dark') {
  await expect(themeOption(page, name)).toHaveAttribute('aria-pressed', 'true')
}

test('the theme follows the system by default, and a choice applies at once and stays after a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/settings')
  const root = page.locator(':root')

  await expectChosen(page, 'Auto')
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(root).toHaveAttribute('data-theme', 'light')

  await themeOption(page, 'Dark').click()
  await expectChosen(page, 'Dark')
  await expect(root).toHaveAttribute('data-theme', 'dark')

  await page.reload()
  await expectChosen(page, 'Dark')
  await expect(root).toHaveAttribute('data-theme', 'dark')

  await themeOption(page, 'Light').click()
  await expectChosen(page, 'Light')
  await expect(root).toHaveAttribute('data-theme', 'light')
})

test('the Settings sections show their titles at the section-title size of the new look', async ({ page }) => {
  await page.goto('/settings')
  const title = page.getByRole('heading', { name: 'Appearance' })
  await expect(title).toBeVisible()
  const size = await title.evaluate(el => getComputedStyle(el).fontSize)
  // doc/gui/design.md, "Type, shape and pictures": section title 21 px.
  expect(size).toBe('21px')
})

test('the Backup section shows the configuration and the backup files, newest first', async ({ page }) => {
  await page.route('**/api/backups', route => route.fulfill({
    json: {
      enabled: true,
      path: '/data/settings-spec-backups',
      keep: 7,
      files: [
        { name: 'maintenance.20260622-140000.tar.gz', size: 4_404_019, created_at: '2026-06-22T14:00:00Z' },
        { name: 'maintenance.20260621-140000.bak', size: 1_153_434, created_at: '2026-06-21T14:00:00Z' },
      ],
    },
  }))

  await page.goto('/settings')
  await expect(page.getByText('Status: Enabled')).toBeVisible()
  await expect(page.getByText('Directory: /data/settings-spec-backups')).toBeVisible()
  await expect(page.getByText('Retention: 7 backups')).toBeVisible()
  const files = page.locator('.backup-file-item')
  await expect(files).toHaveCount(2)
  await expect(files.nth(0)).toContainText('maintenance.20260622-140000.tar.gz')
  await expect(files.nth(0)).toContainText('4.2 MB')
  await expect(files.nth(1)).toContainText('maintenance.20260621-140000.bak')
})

test('with backups disabled, the Backup section lists no files', async ({ page }) => {
  await page.route('**/api/backups', route => route.fulfill({
    json: { enabled: false, path: '/data/settings-spec-off', keep: 0, files: [] },
  }))

  await page.goto('/settings')
  await expect(page.getByText('Status: Disabled')).toBeVisible()
  await expect(page.getByText('Retention: Unlimited')).toBeVisible()
  await expect(page.getByText('No backups yet.')).toHaveCount(0)
  await expect(page.locator('.backup-file-item')).toHaveCount(0)
})

test('with backups enabled and none made yet, the Backup section says so', async ({ page }) => {
  await page.route('**/api/backups', route => route.fulfill({
    json: { enabled: true, path: '/data/settings-spec-empty', keep: 1, files: [] },
  }))

  await page.goto('/settings')
  await expect(page.getByText('Retention: 1 backup', { exact: true })).toBeVisible()
  await expect(page.getByText('No backups yet.')).toBeVisible()
})

test('the About section names the app and its version, links to the repository, states the license, and links to third-party licenses', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByText(/^OpenMaintenance \S+$/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'github.com/vtellier/OpenMaintenance' }))
    .toHaveAttribute('href', 'https://github.com/vtellier/OpenMaintenance')
  await expect(page.getByText('MIT License')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Third-party licenses' }))
    .toHaveAttribute('href', '/licenses.txt')
  await expect(page.getByRole('button', { name: 'Check for updates' })).toBeVisible()
})
