import { API, apiPost, expect, test } from '../fixtures'

/**
 * Bug: a search result row showed its photo at the original address, full
 * size, although the file storage spec gives rows the small copy
 * (doc/file-storage.md, "Small copies of photos"). The row is shared by the
 * Search page and the top bar's search panel (issue #361, answer 11).
 * Issue: #361
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('a search result row asks for the small copy of its photo, not the original', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Smallcopy Search Boat' })
  const put = await page.request.put(`${API}/equipments/${eq.id}/photo`, {
    multipart: { file: { name: 'smallcopy-boat.png', mimeType: 'image/png', buffer: PNG } },
  })
  expect(put.ok(), `PUT photo: ${await put.text()}`).toBeTruthy()

  await page.goto('/s/my-space/search?q=smallcopy')

  const row = page.locator('.search-page').getByRole('link', { name: /Smallcopy Search Boat/ })
  await expect(row).toBeVisible()
  const img = row.locator('img')
  // The row asks for the small copy (doc/file-storage.md, "Small copies of
  // photos": small is for rows), not the original address.
  await expect(img).toHaveAttribute('src', /[?&]size=small(&|$)/)
  // The copy it asks for is served and shows.
  await expect(img).toHaveJSProperty('naturalWidth', 1)
})
