import { API, expect, test, type Page, type Locator } from '../fixtures'

/**
 * Bug: an attached file whose row exists but whose bytes are gone from the
 * server showed as "0 B" with a Download link that failed ("File wasn't
 * available on site"), and a missing photo rendered as a broken image.
 * Issue: #122
 * Fixed in: open
 *
 * The file lists are stubbed with `page.route`: the backend cannot be told to
 * lose a file from the browser. The backend side (`missing` in the list) is
 * covered by backend/tests/missing_file_test.go.
 *
 * The grid of #320 shows the small copy of each photo ("Photo missing on the
 * server" for a gone one), so the stub serves the bytes of any size asked.
 */

function fileInfo(name: string, originalName: string, url: string, missing: boolean, size: number) {
  return { name, original_name: originalName, size, mime_type: 'application/octet-stream', uploaded_at: '2026-11-01T10:00:00Z', url, missing }
}

test('a missing document says so, does not open, and can be deleted', async ({ page }) => {
  const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Missing Doc Watermaker', tracks_hours: false },
  })).json()
  const base = `/api/equipments/${eq.id}/files`
  const present = fileInfo('aaa.pdf', 'manual.pdf', `${base}/aaa.pdf`, false, 2048)
  const missing = fileInfo('bbb.pdf', 'invoice.pdf', `${base}/bbb.pdf`, true, 0)

  let deleted = false
  await page.route(`**${base}`, route =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: deleted ? [present] : [present, missing] })
      : route.fallback(),
  )
  await page.route(`**${base}/bbb.pdf`, route => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    deleted = true
    return route.fulfill({ status: 204 })
  })

  await page.goto(`/s/my-space/equipments/${eq.id}/documents`)
  const missingRow = page.locator('.doc-row').filter({ hasText: 'invoice.pdf' })
  const presentRow = page.locator('.doc-row').filter({ hasText: 'manual.pdf' })

  await expect(missingRow.locator('.doc-row__meta')).toContainText('File missing on the server')
  await expect(missingRow.locator('.doc-row__meta')).not.toContainText('0 B')
  await expect(presentRow.locator('.doc-row__meta')).toContainText('2.0 KB')

  // A missing file does not open: its row holds no link, and its ⋯ no Download.
  await expect(missingRow.getByRole('link')).toHaveCount(0)
  await missingRow.getByRole('button', { name: 'More actions for invoice.pdf' }).click()
  await expect(page.getByRole('menuitem', { name: 'Download' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // The present row's ⋯ downloads it.
  await presentRow.getByRole('button', { name: 'More actions for manual.pdf' }).click()
  await expect(page.getByRole('menuitem', { name: 'Download' })).toHaveAttribute('href', present.url)
  await page.keyboard.press('Escape')

  await missingRow.getByRole('button', { name: 'More actions for invoice.pdf' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('dialog', { name: 'Delete file' }).getByRole('button', { name: 'Delete' }).click()
  await expect(missingRow).toHaveCount(0)
  await expect(presentRow).toBeVisible()
})

test('a missing photo shows a placeholder, does not open the viewer, and is deleted from its ⋯ menu', async ({ page }) => {
  const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, {
    data: { name: 'Missing Photo Winch', tracks_hours: false },
  })).json()
  await page.request.post(`${API}/spaces/my-space/interventions`, {
    data: { equipment_id: eq.id, exceptional_label: 'Missing Photo Winch service', date: new Date().toISOString().slice(0, 10) },
  })
  const inv = (await (await page.request.get(`${API}/spaces/my-space/interventions`)).json())
    .find((i: { exceptional_label?: string }) => i.exceptional_label === 'Missing Photo Winch service')
  const base = `/api/interventions/${inv.id}/files`
  const missing = fileInfo('ccc.jpg', 'after.jpg', `${base}/ccc.jpg`, true, 0)

  let deleted = false
  await page.route(`**${base}`, route =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: deleted ? [] : [missing] })
      : route.fallback(),
  )
  await page.route(`**${base}/ccc.jpg`, route => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    deleted = true
    return route.fulfill({ status: 204 })
  })

  await page.goto('/s/my-space/history')
  await page.locator('.history-item')
    .filter({ hasText: 'Missing Photo Winch service' })
    .getByRole('button', { name: 'Edit' })
    .click()

  const thumb = page.locator('.photo-thumb')
  await expect(thumb).toHaveCount(1)
  await expect(thumb).toContainText('Photo missing on the server')
  await expect(thumb.getByRole('img')).toHaveCount(0)

  await thumb.locator('.photo-thumb__missing').click()
  await expect(page.locator('.photo-viewer')).toHaveCount(0)

  // A missing photo is deleted from its ⋯ menu (doc/gui/photos.md, "Photo grid").
  await thumb.getByRole('button', { name: 'More actions for after.jpg' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  const confirm = page.locator('.photo-confirm')
  await expect(confirm.getByRole('img')).toHaveCount(0)
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('No photos yet.')).toBeVisible()
})

/**
 * Bug: the lists reuse their rows by position. Deleting the row above shifted
 * the next file into a row built for the deleted one, which kept its old
 * Download link, image or placeholder (or showed template source text).
 * Issue: #122 (found in review)
 */

/**
 * Bug: deleting a row logged "TypeError: expressionPool[effect] is not a
 * function" from Arrow.js. Nothing on screen showed it. The shared fixture
 * (`tests/fixtures.ts`) fails these tests on any uncaught error the page
 * throws, so they also pin this one.
 * Issue: #139
 * Fixed in: 95eadbf
 */

/** A 1×1 transparent PNG, the bytes of a stubbed photo that is present. */
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)

/**
 * Stubs a file list whose DELETE removes the entry from the next GET. A
 * listed file that is not missing is served as a tiny PNG, whatever size the
 * grid asks (its bytes are not on the backend, and a 404 for its <img> would
 * fail the test as a console error).
 */
async function stubFileList(page: Page, base: string, initial: ReturnType<typeof fileInfo>[]) {
  let files = initial
  await page.route(`**${base}`, route =>
    route.request().method() === 'GET' ? route.fulfill({ json: files }) : route.fallback(),
  )
  await page.route(`**${base}/*`, route => {
    // The stored name, without the size query the grid's thumbnails add.
    const name = route.request().url().split('/').pop()?.split('?')[0]
    const method = route.request().method()
    if (method === 'GET' && files.some(f => f.name === name && !f.missing)) {
      return route.fulfill({ contentType: 'image/png', body: PNG_1PX })
    }
    if (method !== 'DELETE') return route.fallback()
    files = files.filter(f => f.name !== name)
    return route.fulfill({ status: 204 })
  })
}

/** Opens the delete confirmation of a grid photo: from its ⋯ when missing, from the viewer's when present (#320). */
async function openPhotoDelete(page: Page, thumb: Locator, file: { missing: boolean, original_name: string }) {
  if (file.missing) {
    await thumb.getByRole('button', { name: `More actions for ${file.original_name}` }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
  } else {
    await thumb.locator('.photo-thumb__button').click()
    const viewer = page.locator('.photo-viewer')
    await viewer.getByRole('button', { name: `More actions for ${file.original_name}` }).click()
    await page.getByRole('menuitem', { name: 'Delete photo' }).click()
  }
}

/** Closes the viewer if it is open, after a confirmation over it was kept. */
async function closeViewerIfOpen(page: Page) {
  const viewer = page.locator('.photo-viewer')
  if (await viewer.count() > 0) await page.keyboard.press('Escape')
}

for (const deleteFirst of ['missing', 'present'] as const) {
  test(`deleting the ${deleteFirst} document above leaves the other row showing its own file`, async ({ page }) => {
    const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, {
      data: { name: `Row Reuse Doc ${deleteFirst}`, tracks_hours: false },
    })).json()
    const base = `/api/equipments/${eq.id}/files`
    const present = fileInfo('aaa.pdf', 'manual.pdf', `${base}/aaa.pdf`, false, 2048)
    const missing = fileInfo('bbb.pdf', 'invoice.pdf', `${base}/bbb.pdf`, true, 0)
    const [first, kept] = deleteFirst === 'missing' ? [missing, present] : [present, missing]
    await stubFileList(page, base, [first, kept])

    await page.goto(`/s/my-space/equipments/${eq.id}/documents`)
    await page.locator('.doc-row').filter({ hasText: first.original_name })
      .getByRole('button', { name: `More actions for ${first.original_name}` }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await page.getByRole('dialog', { name: 'Delete file' }).getByRole('button', { name: 'Delete' }).click()

    const row = page.locator('.doc-row')
    await expect(row).toHaveCount(1)
    await expect(row).toContainText(kept.original_name)
    await expect(row).not.toContainText('renderTemplate')
    if (kept.missing) {
      await expect(row.locator('.doc-row__meta')).toContainText('File missing on the server')
      await expect(row.getByRole('link')).toHaveCount(0)
    } else {
      await expect(row.locator('.doc-row__meta')).toContainText('2.0 KB')
      await row.getByRole('button', { name: `More actions for ${kept.original_name}` }).click()
      await expect(page.getByRole('menuitem', { name: 'Download' })).toHaveAttribute('href', kept.url)
    }
  })

  test(`deleting the ${deleteFirst} photo before it leaves the other tile showing its own file`, async ({ page }) => {
    const label = `Row Reuse Photo ${deleteFirst} service`
    const eq = await (await page.request.post(`${API}/spaces/my-space/equipments`, {
      data: { name: `Row Reuse Photo ${deleteFirst}`, tracks_hours: false },
    })).json()
    await page.request.post(`${API}/spaces/my-space/interventions`, {
      data: { equipment_id: eq.id, exceptional_label: label, date: new Date().toISOString().slice(0, 10) },
    })
    const inv = (await (await page.request.get(`${API}/spaces/my-space/interventions`)).json())
      .find((i: { exceptional_label?: string }) => i.exceptional_label === label)
    const base = `/api/interventions/${inv.id}/files`
    const present = fileInfo('ddd.jpg', 'before.jpg', `${base}/ddd.jpg`, false, 2048)
    const missing = fileInfo('ccc.jpg', 'after.jpg', `${base}/ccc.jpg`, true, 0)
    const [first, kept] = deleteFirst === 'missing' ? [missing, present] : [present, missing]
    await stubFileList(page, base, [first, kept])

    await page.goto('/s/my-space/history')
    await page.locator('.history-item').filter({ hasText: label }).getByRole('button', { name: 'Edit' }).click()

    const thumbs = page.locator('.photo-thumb')
    await expect(thumbs).toHaveCount(2)
    // The confirmation shows the photo it is about, even after another one.
    await openPhotoDelete(page, thumbs.nth(1), kept)
    await page.locator('.photo-confirm').getByRole('button', { name: 'Keep it' }).click()
    await closeViewerIfOpen(page)
    await openPhotoDelete(page, thumbs.nth(0), first)
    const confirm = page.locator('.photo-confirm')
    await expect(confirm.getByRole('img')).toHaveCount(first.missing ? 0 : 1)
    await expect(confirm.locator('.photo-confirm__preview--missing')).toHaveCount(first.missing ? 1 : 0)
    await confirm.getByRole('button', { name: 'Delete' }).click()
    await closeViewerIfOpen(page)

    await expect(thumbs).toHaveCount(1)
    await expect(thumbs).not.toContainText('renderTemplate')
    if (kept.missing) {
      await expect(thumbs).toContainText('Photo missing on the server')
      await expect(thumbs.getByRole('img')).toHaveCount(0)
    } else {
      await expect(thumbs).not.toContainText('Photo missing on the server')
      await expect(thumbs.getByRole('img')).toHaveAttribute('src', `${kept.url}?size=small`)
      await thumbs.locator('.photo-thumb__button').click()
      await expect(page.locator('.photo-viewer__img')).toHaveAttribute('src', kept.url)
    }
  })
}
