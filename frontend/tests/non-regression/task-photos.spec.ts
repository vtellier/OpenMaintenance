import { apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: a photo added to a task on its page shows in the grid and
 * as a count on the task's row, survives a reload, and goes with its delete
 * (doc/gui/tasks.md, "Task page" and "Task form": photos are added on the
 * task's page, not in its form). Refused uploads and missing photos are
 * pinned for interventions by photo-upload-error-shows-reason.spec.ts and
 * missing-file-says-so.spec.ts: the section is the same. The grid itself
 * (small-copy thumbnails, several at once, progress, refusals) is #320's,
 * pinned by photo-grid.spec.ts.
 * Issue: #26
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('a photo added to a task on its page shows in its grid and as a count on its row, survives a reload, and goes when deleted', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Task Photo Winch' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Task Photo Grease drum', months_interval: 12 })

  // Wait for the photos to load: a count of 0 would pass before they do.
  const photosLoaded = page.waitForResponse(r => r.url().includes(`/api/tasks/${task.id}/files`) && r.request().method() === 'GET')
  await page.goto(`/s/my-space/tasks/${task.id}`)
  await photosLoaded
  // No photo yet: the task page shows only "Add a photo", without the
  // section's label and its empty text (doc/gui/tasks.md, "Task page").
  await expect(page.getByText('Loading...')).toHaveCount(0)
  await expect(page.getByText('No photos yet.')).toHaveCount(0)
  await expect(page.getByText('saved immediately')).toHaveCount(0)
  await expect(page.getByLabel('Add a photo', { exact: true })).toBeVisible()

  await page.getByLabel('Add a photo', { exact: true }).setInputFiles({
    name: 'task-photo-drum.png', mimeType: 'image/png', buffer: PNG,
  })
  const thumb = page.locator('.photo-thumb__img[data-original-name="task-photo-drum.png"]')
  await expect(thumb).toBeVisible()
  // The alt text says what the photo belongs to: the task's name
  // (doc/gui/design.md, "Accessibility").
  await expect(thumb).toHaveAttribute('alt', 'Photo 1 of Task Photo Grease drum')

  // The equipment page's row follows the count.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const row = page.locator('.task-row').filter({ hasText: 'Task Photo Grease drum' })
  await expect(row).toContainText('📷 1 photo')
  await page.reload()
  await expect(row).toContainText('📷 1 photo')

  // Deleted on the task's page, the count goes too.
  await page.goto(`/s/my-space/tasks/${task.id}`)
  await expect(page.locator('.photo-thumb__img[data-original-name="task-photo-drum.png"]')).toBeVisible()
  // A present photo is deleted from the viewer's ⋯ (doc/gui/photos.md, "Photo grid").
  await page.locator('.photo-thumb__button').click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for task-photo-drum.png' }).click()
  await page.getByRole('menuitem', { name: 'Delete photo' }).click()
  const confirm = page.locator('.photo-confirm')
  await expect(confirm).toContainText('Delete this photo? This can\'t be undone.')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  // Back to no photo: the grid empties, and only "Add a photo" shows again.
  await expect(page.locator('.photo-thumb')).toHaveCount(0)
  await expect(page.getByText('No photos yet.')).toHaveCount(0)
  await expect(page.getByLabel('Add a photo', { exact: true })).toBeVisible()

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await expect(row).not.toContainText('photo')
  await page.reload()
  await expect(row).toBeVisible()
  await expect(row).not.toContainText('photo')
})

test('deleting a task says its photos go with it', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Task Photo Hint Pump' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Task Photo Hint Impeller', months_interval: 6 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const row = page.locator('.task-row').filter({ hasText: 'Task Photo Hint Impeller' })
  await row.getByRole('button', { name: 'Del' }).click()
  await expect(page.locator('.modal')).toContainText('The photos of the task and of those jobs go with them.')
})
