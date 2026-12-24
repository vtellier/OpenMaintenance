import { apiPost, expect, test } from '../fixtures'

/**
 * Flow, not a bug: a photo added to a task in its form shows in the grid and
 * as a count on the task's row, survives a reload, and goes with its delete;
 * a new task asks to be saved first (doc/gui/tasks.md, "Photos" and
 * "Content"). Refused uploads and missing photos are pinned for interventions
 * by photo-upload-error-shows-reason.spec.ts and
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

test('a photo added to a task shows in its grid and as a count on its row, survives a reload, and goes when deleted', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Task Photo Winch' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Task Photo Grease drum', months_interval: 12 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const row = page.locator('.task-row').filter({ hasText: 'Task Photo Grease drum' })
  await expect(row).toBeVisible()
  await expect(row).not.toContainText('photo')
  await row.getByRole('button', { name: 'Edit' }).click()
  const modal = page.locator('.modal')
  await expect(modal.getByText('No photos yet.')).toBeVisible()
  await expect(modal.getByText('saved immediately')).toBeVisible()

  await modal.getByLabel('Add a photo', { exact: true }).setInputFiles({
    name: 'task-photo-drum.png', mimeType: 'image/png', buffer: PNG,
  })
  const thumb = modal.locator('.photo-thumb__img[data-original-name="task-photo-drum.png"]')
  await expect(thumb).toBeVisible()
  // The alt text says what the photo belongs to: the task's name
  // (doc/gui/design.md, "Accessibility").
  await expect(thumb).toHaveAttribute('alt', 'Photo 1 of Task Photo Grease drum')

  // Cancel keeps the photo, and the row follows once the form closes.
  await modal.getByRole('button', { name: 'Cancel' }).click()
  await expect(modal).toHaveCount(0)
  await expect(row).toContainText('📷 1 photo')
  await page.reload()
  await expect(row).toContainText('📷 1 photo')

  await row.getByRole('button', { name: 'Edit' }).click()
  await expect(modal.locator('.photo-thumb__img[data-original-name="task-photo-drum.png"]')).toBeVisible()
  // A present photo is deleted from the viewer's ⋯ (doc/gui/photos.md, "Photo grid").
  await modal.locator('.photo-thumb__button').click()
  const viewer = page.locator('.photo-viewer')
  await viewer.getByRole('button', { name: 'More actions for task-photo-drum.png' }).click()
  await page.getByRole('menuitem', { name: 'Delete photo' }).click()
  const confirm = page.locator('.photo-confirm')
  await expect(confirm).toContainText('Delete this photo? This can\'t be undone.')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect(modal.getByText('No photos yet.')).toBeVisible()
  await modal.getByRole('button', { name: 'Cancel' }).click()
  await expect(modal).toHaveCount(0)
  await expect(row).not.toContainText('photo')
  await page.reload()
  await expect(row).toBeVisible()
  await expect(row).not.toContainText('photo')
})

test('a new task asks to be saved before it takes photos, and deleting a task says its photos go with it', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Task Photo Hint Pump' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Task Photo Hint Impeller', months_interval: 6 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByRole('button', { name: '+ Add task' }).click()
  const modal = page.locator('.modal')
  await expect(modal.getByText('Save the task to attach photos.')).toBeVisible()
  await expect(modal.getByLabel('Add a photo', { exact: true })).toHaveCount(0)
  await modal.getByRole('button', { name: 'Cancel' }).click()

  const row = page.locator('.task-row').filter({ hasText: 'Task Photo Hint Impeller' })
  await row.getByRole('button', { name: 'Del' }).click()
  await expect(modal).toContainText('The photos of the task and of those jobs go with them.')
})
