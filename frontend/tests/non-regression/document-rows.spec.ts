import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: what tapping a document's row does (doc/gui/photos.md,
 * "Documents") — a PDF opens in the browser, in a new tab, an image opens in
 * the viewer, any other file downloads, and a file missing on the server does
 * not open (pinned by missing-file-says-so.spec.ts). Upload, download and
 * delete are pinned by equipment-documents.spec.ts.
 * Issue: #320
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

async function uploadDocument(page: Page, equipmentId: number, name: string, mimeType: string, buffer: Buffer) {
  const res = await page.request.post(`${API}/equipments/${equipmentId}/files`, {
    multipart: { file: { name, mimeType, buffer } },
  })
  expect(res.ok(), await res.text()).toBeTruthy()
}

test('tapping a PDF row opens it in the browser, in a new tab, without downloading it first', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Doc Rows PDF Engine' })
  await uploadDocument(page, eq.id, 'doc-rows-manual.pdf', 'application/pdf', Buffer.from('%PDF-1.4 manual'))

  await page.goto(`/s/my-space/equipments/${eq.id}/documents`)
  const row = page.locator('.doc-row').filter({ hasText: 'doc-rows-manual.pdf' })
  // Open on the right, for what opens (doc/gui/photos.md, "Documents"; #357).
  await expect(row.getByText('Open', { exact: true })).toBeVisible()
  const open = row.getByRole('link', { name: /^doc-rows-manual\.pdf/ })
  // A new tab, on the address that serves the document inline (?view=1).
  await expect(open).toHaveAttribute('target', '_blank')
  await expect(open).toHaveAttribute('href', /^\/api\/equipments\/\d+\/files\/[^?]+\?view=1$/)
  // The server answers that address inline, not as a download.
  const href = await open.getAttribute('href')
  const res = await page.request.get(new URL(href!, API).href)
  expect(res.headers()['content-disposition']).toContain('inline')
})

test('tapping an image row opens it in the viewer', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Doc Rows Image Winch' })
  await uploadDocument(page, eq.id, 'doc-rows-photo.png', 'image/png', PNG)

  await page.goto(`/s/my-space/equipments/${eq.id}/documents`)
  const row = page.locator('.doc-row').filter({ hasText: 'doc-rows-photo.png' })
  // Open on the right, for what opens (#357).
  await expect(row.getByText('Open', { exact: true })).toBeVisible()
  const open = row.getByRole('button', { name: /^doc-rows-photo\.png/ })
  await open.click()

  const viewer = page.locator('.photo-viewer')
  const img = viewer.getByRole('img', { name: 'doc-rows-photo.png' })
  await expect(img).toBeVisible()
  // Served inline, so the browser can show it.
  await expect(img).toHaveAttribute('src', /\?view=1$/)
  // The dialog takes the focus from the row that opened it...
  await expect(viewer).toBeFocused()
  await expect(open).not.toBeFocused()
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  // ...and gives it back when it closes (doc/gui/design.md, "Accessibility").
  await expect(open).toBeFocused()
})

test('tapping any other file downloads it', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Doc Rows Text Winch' })
  await uploadDocument(page, eq.id, 'doc-rows-notes.txt', 'text/plain', Buffer.from('plain notes'))

  await page.goto(`/s/my-space/equipments/${eq.id}/documents`)
  const row = page.locator('.doc-row').filter({ hasText: 'doc-rows-notes.txt' })
  // A file that downloads does not open: no Open on its row (#357).
  await expect(row.getByText('Open', { exact: true })).toHaveCount(0)
  const open = row.getByRole('link', { name: /^doc-rows-notes\.txt/ })
  await expect(open).toHaveAttribute('download', 'doc-rows-notes.txt')
  const download = page.waitForEvent('download')
  await open.click()
  expect((await download).suggestedFilename()).toBe('doc-rows-notes.txt')
})
