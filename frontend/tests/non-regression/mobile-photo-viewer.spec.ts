import { API, apiPost, expect, test } from '../fixtures'
import type { Page, Locator } from '../fixtures'

/**
 * Flow, not a bug: the photo viewer on a phone (doc/gui/photos.md, "Viewer")
 * — a swipe goes through the grid's photos, Back closes the viewer and
 * returns to the form, and a drag on a zoomed photo pans it instead of
 * changing the photo. The desktop viewer is pinned by photo-viewer.spec.ts.
 * Issue: #320
 *
 * Runs only in the `mobile` project (playwright.config.ts).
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

/** A one-finger drag across the screen, through real touch events. */
async function drag(page: Page, from: { x: number, y: number }, to: { x: number, y: number }) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] })
  for (let i = 1; i <= 5; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: from.x + (to.x - from.x) * (i / 5), y: from.y + (to.y - from.y) * (i / 5) }],
    })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

test('a swipe goes to the next and the previous photo', async ({ page }) => {
  const { modal } = await openFormWithPhotos(page, 'Mobile Viewer Swipe Winch', ['mobile-swipe-1.png', 'mobile-swipe-2.png'])

  await thumbButton(modal, 'mobile-swipe-1.png').tap()
  const viewer = page.locator('.photo-viewer')
  await expect(viewer).toBeVisible()
  await expect(viewer).toContainText('1 of 2')

  const main = viewer.locator('.photo-viewer__main')
  const box = await main.boundingBox()
  const y = box!.y + box!.height / 2
  // A drag left goes to the next photo.
  await drag(page, { x: box!.x + box!.width * 0.8, y }, { x: box!.x + box!.width * 0.2, y })
  await expect(viewer).toContainText('2 of 2')
  await expect(viewer.locator('.photo-viewer__img')).toHaveAttribute('alt', 'Photo 2 of Mobile Viewer Swipe Winch service')
  // A drag right goes back to the previous one.
  await drag(page, { x: box!.x + box!.width * 0.2, y }, { x: box!.x + box!.width * 0.8, y })
  await expect(viewer).toContainText('1 of 2')
})

test('Back closes the viewer and returns to the form, at the same place', async ({ page }) => {
  const { modal } = await openFormWithPhotos(page, 'Mobile Viewer Back Winch', ['mobile-back-1.png'])

  await thumbButton(modal, 'mobile-back-1.png').tap()
  const viewer = page.locator('.photo-viewer')
  await expect(viewer).toBeVisible()

  // The phone's Back pops the history entry the viewer pushed.
  await page.evaluate(() => window.history.back())
  await expect(viewer).toHaveCount(0)
  await expect(modal.locator('.photo-thumb__img[data-original-name="mobile-back-1.png"]')).toBeVisible()
})

test('a drag on a zoomed photo pans it instead of going to the next photo', async ({ page }) => {
  const { modal } = await openFormWithPhotos(page, 'Mobile Viewer Zoom Winch', ['mobile-zoom-1.png', 'mobile-zoom-2.png'])

  await thumbButton(modal, 'mobile-zoom-1.png').tap()
  const viewer = page.locator('.photo-viewer')
  const img = viewer.locator('.photo-viewer__img')
  await expect(img).toBeVisible()

  // Zoom in with a double tap.
  await img.dblclick()
  await expect(img).toHaveClass(/zoomed/)

  // The zoomed photo is larger than its frame, so the frame can scroll it.
  const main = viewer.locator('.photo-viewer__main')
  expect(await main.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)

  // A drag left pans the photo and stays on the same photo.
  const box = await main.boundingBox()
  const y = box!.y + box!.height / 2
  await drag(page, { x: box!.x + box!.width * 0.8, y }, { x: box!.x + box!.width * 0.2, y })
  await expect(viewer).toContainText('1 of 2')
  await expect(img).toBeVisible()
  expect(await main.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
})
