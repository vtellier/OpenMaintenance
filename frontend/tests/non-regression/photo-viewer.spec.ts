import { API, apiPost, expect, failedRequest, test } from '../fixtures'
import type { Page, Locator } from '../fixtures'

/**
 * Flow, not a bug: the photo viewer of the forms (doc/gui/photos.md,
 * "Viewer") — full screen on a dark background with the original photo, its
 * position ("2 of 5"), Previous and Next, the arrow keys, Escape and Close,
 * and its ⋯ menu: Use as the equipment's photo, Download and Delete photo.
 * The grid itself is pinned by photo-grid.spec.ts, a missing photo by
 * missing-file-says-so.spec.ts.
 * Issue: #320
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/** Creates an equipment with one intervention holding the named photos, and opens the intervention's form from History. */
async function openFormWithPhotos(page: Page, name: string, photoNames: string[]) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name })
  const inv = await apiPost(page, '/spaces/my-space/interventions', {
    equipment_id: eq.id, exceptional_label: `${name} service`, date: '2026-02-03',
  })
  for (const photoName of photoNames) {
    const upload = await page.request.post(`${API}/interventions/${inv.id}/files`, {
      multipart: { file: { name: photoName, mimeType: 'image/png', buffer: PNG } },
    })
    expect(upload.ok(), await upload.text()).toBeTruthy()
  }

  await page.goto('/s/my-space/history')
  await page.locator('.history-item').filter({ hasText: `${name} service` }).getByRole('button', { name: 'Edit' }).click()
  const modal = page.locator('.modal')
  for (const photoName of photoNames) {
    await expect(modal.locator(`.photo-thumb__img[data-original-name="${photoName}"]`)).toBeVisible()
  }
  return { eq, inv, modal }
}

/** The grid thumbnail button of the named photo, the img being identified by its src. */
function thumbButton(modal: Locator, photoName: string): Locator {
  return modal.locator('.photo-thumb').filter({ has: modal.locator(`.photo-thumb__img[data-original-name="${photoName}"]`) }).locator('.photo-thumb__button')
}

test('the viewer shows the original photo full screen, goes through the grid by buttons and arrow keys, and closes', async ({ page }) => {
  const { modal } = await openFormWithPhotos(page, 'Viewer Winch', ['viewer-deck-1.png', 'viewer-deck-2.png'])

  await thumbButton(modal, 'viewer-deck-1.png').click()
  const viewer = page.locator('.photo-viewer')
  await expect(viewer).toBeVisible()
  // Full screen, on a dark background. The exact shade is the viewer's own
  // token, pinned by look.test.ts, not here.
  const bg = await viewer.evaluate(el => getComputedStyle(el).backgroundColor)
  const channels = (bg.match(/\d+/g) ?? []).map(Number)
  expect(Math.max(...channels.slice(0, 3))).toBeLessThan(128)
  // The original photo, not the grid's small copy.
  const first = viewer.locator('.photo-viewer__img')
  await expect(first).toBeVisible()
  await expect(first).toHaveAttribute('src', /^\/api\/interventions\/\d+\/files\/[^?]+$/)
  // The alt text says what the photo belongs to (doc/gui/design.md, "Accessibility").
  await expect(first).toHaveAttribute('alt', 'Photo 1 of Viewer Winch service')
  // Where it is among the grid's photos.
  await expect(viewer).toContainText('1 of 2')

  // Next and Previous go through the grid's photos, and stop at the ends.
  const next = viewer.getByRole('button', { name: 'Next' })
  const previous = viewer.getByRole('button', { name: 'Previous' })
  await expect(previous).toBeDisabled()
  await next.click()
  await expect(viewer).toContainText('2 of 2')
  await expect(first).toHaveAttribute('alt', 'Photo 2 of Viewer Winch service')
  await expect(next).toBeDisabled()
  await previous.click()
  await expect(viewer).toContainText('1 of 2')

  // The arrow keys do the same.
  await page.keyboard.press('ArrowRight')
  await expect(viewer).toContainText('2 of 2')
  await page.keyboard.press('ArrowLeft')
  await expect(viewer).toContainText('1 of 2')

  // Escape closes, and the form is still there, at the same place.
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(modal.locator('.photo-thumb__img[data-original-name="viewer-deck-1.png"]')).toBeVisible()

  // Close does too.
  await thumbButton(modal, 'viewer-deck-1.png').click()
  await viewer.getByRole('button', { name: 'Close' }).click()
  await expect(viewer).toHaveCount(0)

  // A click beside the photo closes it as well.
  await thumbButton(modal, 'viewer-deck-1.png').click()
  await viewer.click({ position: { x: 5, y: 300 } })
  await expect(viewer).toHaveCount(0)
})

test('the viewer\'s ⋯ menu copies the photo as the equipment\'s photo, downloads it, and deletes it after the confirmation', async ({ page }) => {
  const { eq, modal } = await openFormWithPhotos(page, 'Viewer Menu Winch', ['viewer-menu-1.png', 'viewer-menu-2.png'])

  await thumbButton(modal, 'viewer-menu-1.png').click()
  const viewer = page.locator('.photo-viewer')
  const photoUrl = await viewer.locator('.photo-viewer__img').getAttribute('src')
  expect(photoUrl).toBeTruthy()

  await viewer.getByRole('button', { name: 'More actions for viewer-menu-1.png' }).click()
  const menu = viewer.getByRole('menu')
  // Use as the equipment's photo, Download, and Delete photo last.
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Use as the equipment\'s photo',
    'Download',
    'Delete photo',
  ])

  // Download hands over the original photo, under its own name.
  const download = menu.getByRole('menuitem', { name: 'Download' })
  await expect(download).toHaveAttribute('href', photoUrl!)
  await expect(download).toHaveAttribute('download', 'viewer-menu-1.png')

  // Use as the equipment's photo copies it: the equipment has a photo now.
  await menu.getByRole('menuitem', { name: 'Use as the equipment\'s photo' }).click()
  // The nav bar keeps a status region of its own, so the message is found by its class.
  await expect(page.locator('.message')).toContainText('Used as the equipment\'s photo.')
  // The message stays clear of Previous and Next, which it covered at 1280 px.
  const messageBox = await page.locator('.message').boundingBox()
  const navBox = await viewer.locator('.photo-viewer__nav').boundingBox()
  expect(messageBox!.y + messageBox!.height).toBeLessThanOrEqual(navBox!.y)
  const equipment = await (await page.request.get(`${API}/equipments/${eq.id}`)).json()
  expect(equipment.photo).toBeTruthy()

  // Delete photo asks first, with the spec's words, and closes the viewer.
  await viewer.getByRole('button', { name: 'More actions for viewer-menu-1.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()
  const confirm = page.locator('.photo-confirm')
  await expect(confirm).toContainText('Delete this photo? This can\'t be undone.')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(viewer).toHaveCount(0)
  await expect(modal.locator('.photo-thumb__img[data-original-name="viewer-menu-1.png"]')).toHaveCount(0)
  await expect(modal.locator('.photo-thumb__img[data-original-name="viewer-menu-2.png"]')).toBeVisible()
})

test('the delete confirmation is the shared confirm: Keep it focused, Escape keeps the photo', async ({ page }) => {
  const { modal } = await openFormWithPhotos(page, 'Viewer Confirm Winch', ['viewer-confirm-1.png'])

  await thumbButton(modal, 'viewer-confirm-1.png').click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for viewer-confirm-1.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()

  const confirm = page.locator('.photo-confirm')
  await expect(confirm).toContainText('Delete this photo? This can\'t be undone.')
  // The shared confirm of the new look (doc/gui/design.md, "Common parts").
  await expect(confirm.getByRole('button', { name: 'Keep it' })).toBeFocused()

  // Escape keeps the photo: the confirm closes, the viewer and the photo stay.
  // The confirmation's preview is a photo too, with the same text.
  await expect(confirm.locator('.photo-confirm__preview')).toHaveAttribute('alt', 'Photo 1 of Viewer Confirm Winch service')
  await page.keyboard.press('Escape')
  await expect(confirm).toHaveCount(0)
  await expect(viewer).toBeVisible()
  await expect(modal.locator('.photo-thumb__img[data-original-name="viewer-confirm-1.png"]')).toBeVisible()
})

test('a failed delete shows its reason in the confirmation, which stays open', async ({ page, expectErrors }) => {
  const { inv, modal } = await openFormWithPhotos(page, 'Viewer Confirm Fail Winch', ['viewer-fail-1.png'])
  expectErrors(failedRequest(new RegExp(`/api/interventions/${inv.id}/files/`), 500))
  await page.route(`**/api/interventions/${inv.id}/files/*`, route =>
    route.request().method() === 'DELETE'
      ? route.fulfill({ status: 500, body: 'Server error' })
      : route.fallback(),
  )

  await thumbButton(modal, 'viewer-fail-1.png').click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for viewer-fail-1.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()
  const confirm = page.locator('.photo-confirm')
  await confirm.getByRole('button', { name: 'Delete' }).click()

  // The reason shows in the confirmation, not behind the viewer, which stays open too.
  await expect(confirm).toContainText('Failed to delete photo')
  await expect(confirm).toBeVisible()
  await expect(viewer).toBeVisible()
  await expect(modal.locator('.photo-thumb__img[data-original-name="viewer-fail-1.png"]')).toBeVisible()
})

test('Back closes the confirmation and the viewer together', async ({ page }) => {
  const { modal } = await openFormWithPhotos(page, 'Viewer Confirm Back Winch', ['viewer-cback-1.png'])

  await thumbButton(modal, 'viewer-cback-1.png').click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for viewer-cback-1.png' }).click()
  await viewer.getByRole('menu').getByRole('menuitem', { name: 'Delete photo' }).click()
  const confirm = page.locator('.photo-confirm')
  await expect(confirm).toBeVisible()

  // Back pops the viewer's history entry: the confirm must not stay open over a closed viewer.
  await page.evaluate(() => window.history.back())
  await expect(viewer).toHaveCount(0)
  await expect(confirm).toHaveCount(0)
  await expect(modal.locator('.photo-thumb__img[data-original-name="viewer-cback-1.png"]')).toBeVisible()
})

test('the viewer pushes one history entry and closing pops it, so Back leaves the page', async ({ page }) => {
  // Two real pages of history, so Back has somewhere to go.
  await page.goto('/s/my-space/equipments')
  const { modal } = await openFormWithPhotos(page, 'Viewer History Winch', ['viewer-hist-1.png', 'viewer-hist-2.png'])
  const before = await page.evaluate(() => history.length)

  await thumbButton(modal, 'viewer-hist-1.png').click()
  const viewer = page.locator('.photo-viewer')
  await expect(viewer).toBeVisible()
  // One entry for the viewer, and no more when it re-renders.
  expect(await page.evaluate(() => history.length)).toBe(before + 1)
  expect(await page.evaluate(() => history.state?.photoViewer)).toBe(true)
  await viewer.getByRole('button', { name: 'Next' }).click()
  await expect(viewer).toContainText('2 of 2')
  expect(await page.evaluate(() => history.length)).toBe(before + 1)

  // Escape closes the viewer and pops its entry: the page's entry is current again.
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  expect(await page.evaluate(() => history.state?.photoViewer)).toBeFalsy()

  // Back then leaves the page, instead of popping a dead entry and seeming dead.
  await page.evaluate(() => window.history.back())
  await expect(page).toHaveURL(/\/s\/my-space\/equipments$/)
})

test('the viewer takes the focus and keeps Tab inside it', async ({ page }) => {
  const { modal } = await openFormWithPhotos(page, 'Viewer Focus Winch', ['viewer-focus-1.png', 'viewer-focus-2.png'])

  await thumbButton(modal, 'viewer-focus-1.png').click()
  const viewer = page.locator('.photo-viewer')
  await expect(viewer).toBeVisible()
  // A dialog that says it is modal (doc/gui/design.md, "Accessibility").
  await expect(viewer).toHaveAttribute('aria-modal', 'true')
  // It takes the focus.
  await expect(viewer).toBeFocused()

  // Tab and Shift+Tab stay inside the viewer, never reaching the form behind.
  const focusInViewer = () => page.evaluate(() => document.activeElement?.closest('.photo-viewer') !== null)
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab')
    expect(await focusInViewer()).toBe(true)
  }
  await page.keyboard.press('Shift+Tab')
  expect(await focusInViewer()).toBe(true)

  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
})

test('a double click zooms the photo and unzooms it', async ({ page }) => {
  const { modal } = await openFormWithPhotos(page, 'Viewer Zoom Winch', ['viewer-zoom-1.png'])

  await thumbButton(modal, 'viewer-zoom-1.png').click()
  const viewer = page.locator('.photo-viewer')
  const img = viewer.locator('.photo-viewer__img')
  await expect(img).not.toHaveClass(/zoomed/)

  await img.dblclick()
  await expect(img).toHaveClass(/zoomed/)
  await img.dblclick()
  await expect(img).not.toHaveClass(/zoomed/)
})
