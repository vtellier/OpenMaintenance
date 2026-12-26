import { API, apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: uploading, downloading and deleting a document on the real
 * backend (doc/gui/photos.md, "Documents"). A refused upload is pinned by
 * equipment-upload-error-shows-reason.spec.ts, a missing file by
 * missing-file-says-so.spec.ts, and what tapping a row does by
 * document-rows.spec.ts.
 * Issue: #150
 */

test('a document uploads into the list, downloads from its ⋯ menu, and is deleted after a confirmation', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Docs Flow Watermaker' })
  const content = '%PDF-1.4 Docs Flow manual'

  await page.goto(`/s/my-space/equipments/${eq.id}/documents`)
  await expect(page.getByText('No documents yet. Its manual is a good start.')).toBeVisible()
  await page.getByLabel('Add a document', { exact: true }).setInputFiles({
    name: 'docs-flow-manual.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(content),
  })

  const row = page.locator('.doc-row').filter({ hasText: 'docs-flow-manual.pdf' })
  await expect(row).toBeVisible()
  // The row names the file's type, its size and its date.
  await expect(row.locator('.doc-row__meta')).toContainText('PDF')
  await expect(row.locator('.doc-row__meta')).toContainText(`${content.length} B`)
  // Open on the right, for what opens (doc/gui/photos.md, "Documents"; #357).
  await expect(row.getByText('Open', { exact: true })).toBeVisible()
  await expect(page.getByText('No documents yet. Its manual is a good start.')).toHaveCount(0)

  // Download is in the row's ⋯ menu.
  await row.getByRole('button', { name: 'More actions for docs-flow-manual.pdf' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Download' }).click()
  expect((await download).suggestedFilename()).toBe('docs-flow-manual.pdf')

  // Delete asks first, naming the file, with the shared confirm of the new
  // look (doc/gui/design.md, "Common parts"): Keep it focused.
  await row.getByRole('button', { name: 'More actions for docs-flow-manual.pdf' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  const confirm = page.getByRole('dialog', { name: 'Delete file' })
  await expect(confirm).toContainText('Delete docs-flow-manual.pdf? This can\'t be undone.')
  await expect(confirm.getByRole('button', { name: 'Keep it' })).toBeFocused()

  // Escape keeps the document.
  await page.keyboard.press('Escape')
  await expect(confirm).toHaveCount(0)
  await expect(row).toBeVisible()

  // Delete asks again, and this time it goes through.
  await row.getByRole('button', { name: 'More actions for docs-flow-manual.pdf' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await confirm.getByRole('button', { name: 'Delete' }).click()

  await expect(row).toHaveCount(0)
  await expect(page.getByText('No documents yet. Its manual is a good start.')).toBeVisible()
  const files = await (await page.request.get(`${API}/equipments/${eq.id}/files`)).json()
  expect(files).toEqual([])
})
