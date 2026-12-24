import { apiPost, expect, failedRequest, test } from '../fixtures'

/**
 * Flow, not a bug: the photo grid of an intervention's form (doc/gui/photos.md,
 * "Photo grid") — thumbnails from the server's small copies, several photos
 * chosen at once with their progress, and each refusal with its reason under
 * the grid while the others of the same choice are still added. The task
 * form's grid is the same section, pinned by task-photos.spec.ts; a missing
 * photo by missing-file-says-so.spec.ts.
 * Issue: #320
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('several photos chosen at once are all added with their progress, and a refusal shows its reason while the others stay', async ({ page, expectErrors }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Grid Winch' })
  const inv = await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: eq.id, exceptional_label: 'Photo Grid Winch service', date: '2026-02-03',
  })
  const base = `/api/interventions/${inv.id}/files`

  // Hold the first upload back, to see the progress while it is in flight.
  // Every request then goes to the real backend, which refuses the text file.
  let releaseFirst: () => void = () => {}
  const firstHeld = new Promise<void>(resolve => { releaseFirst = resolve })
  let posts = 0
  await page.route(`**${base}`, async route => {
    if (route.request().method() === 'POST' && ++posts === 1) await firstHeld
    return route.fallback()
  })

  await page.goto('/s/my-space/history')
  await page.locator('.history-item').filter({ hasText: 'Photo Grid Winch service' }).getByRole('button', { name: 'Edit' }).click()
  const modal = page.locator('.modal')
  await expect(modal.getByText('No photos yet.')).toBeVisible()
  await expect(page.locator('.photo-add')).toHaveText('Add a photo')

  expectErrors(failedRequest(base, 415))
  await modal.getByLabel('Add a photo', { exact: true }).setInputFiles([
    { name: 'grid-deck-1.png', mimeType: 'image/png', buffer: PNG },
    { name: 'grid-notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('plain text, not an image') },
    { name: 'grid-deck-2.png', mimeType: 'image/png', buffer: PNG },
  ])

  // The first upload is held: the control counts the photo in flight.
  await expect(page.locator('.photo-add')).toHaveText('Adding 1 of 3...')
  releaseFirst()

  // The text file is refused, and the two photos around it are still added.
  const deck1 = modal.locator('.photo-thumb__img[data-original-name="grid-deck-1.png"]')
  const deck2 = modal.locator('.photo-thumb__img[data-original-name="grid-deck-2.png"]')
  await expect(deck1).toBeVisible()
  await expect(deck2).toBeVisible()
  await expect(modal.locator('.photo-thumb__img[data-original-name="grid-notes.jpg"]')).toHaveCount(0)
  await expect(page.locator('.photo-thumb')).toHaveCount(2)

  // The alt text says what the photo belongs to, not its file name
  // (doc/gui/design.md, "Accessibility").
  await expect(deck1).toHaveAttribute('alt', /^Photo \d+ of Photo Grid Winch service$/)
  await expect(deck2).toHaveAttribute('alt', /^Photo \d+ of Photo Grid Winch service$/)

  // The thumbnails come from the small copies, not the originals.
  await expect(deck1).toHaveAttribute('src', /\?size=small$/)
  await expect(deck2).toHaveAttribute('src', /\?size=small$/)

  // The refusal keeps the backend's reason under the grid.
  await expect(page.locator('.photo-section').locator('.flash--error'))
    .toHaveText('only JPEG, PNG, WebP and GIF images are allowed')

  await expect(page.locator('.photo-add')).toHaveText('Add a photo')
})

test('the grid works with the keyboard: a thumbnail is a button, Enter opens the viewer, and Add a photo takes the focus (#320 review)', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Photo Grid Keys Winch' })
  const inv = await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: eq.id, exceptional_label: 'Photo Grid Keys Winch service', date: '2026-02-03',
  })
  const base = `/api/interventions/${inv.id}/files`
  await page.request.post(`${base}`, {
    multipart: { file: { name: 'keys-deck.png', mimeType: 'image/png', buffer: PNG } },
  })

  await page.goto('/s/my-space/history')
  await page.locator('.history-item').filter({ hasText: 'Photo Grid Keys Winch service' }).getByRole('button', { name: 'Edit' }).click()
  const modal = page.locator('.modal')
  const img = modal.locator('.photo-thumb__img[data-original-name="keys-deck.png"]')
  await expect(img).toBeVisible()
  // The alt text says what the photo belongs to (doc/gui/design.md, "Accessibility").
  await expect(img).toHaveAttribute('alt', 'Photo 1 of Photo Grid Keys Winch service')

  // A thumbnail is a button, not an <img onClick>: the keyboard reaches it.
  const thumb = modal.locator('.photo-thumb__button')
  await expect(thumb).toBeVisible()
  await thumb.focus()
  await expect(thumb).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.photo-viewer')).toBeVisible()
  // The viewer's photo keeps the same alt text.
  await expect(page.locator('.photo-viewer__img')).toHaveAttribute('alt', 'Photo 1 of Photo Grid Keys Winch service')
  await page.keyboard.press('Escape')
  await expect(page.locator('.photo-viewer')).toHaveCount(0)

  // The Add a photo input is visually hidden, not display:none: it takes the
  // focus, and its label shows the focus outline (:focus-within).
  const addInput = modal.locator('.photo-add input[type="file"]')
  await expect(addInput).not.toHaveCSS('display', 'none')
  await addInput.focus()
  await expect(addInput).toBeFocused()
})
