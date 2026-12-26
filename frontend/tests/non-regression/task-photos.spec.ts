import { apiPost, expect, test, type Page } from '../fixtures'

/**
 * Flow, not a bug: a photo added to a task on its page shows in its grid and
 * on the equipment page — in its Photos part, and as the picture of the
 * task's row there —, survives a reload, and goes with its delete
 * (doc/gui/tasks.md, "Task page" and "Task form": photos are added on the
 * task's page, not in its form; doc/gui/photos.md, "Where they show": in a
 * list, a task's picture is its first photo — the row shows no photo count).
 * Refused uploads and missing photos are pinned for interventions by
 * photo-upload-error-shows-reason.spec.ts and missing-file-says-so.spec.ts:
 * the section is the same. The grid itself (small-copy thumbnails, several at
 * once, progress, refusals) is #320's, pinned by photo-grid.spec.ts.
 * Issue: #26
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/** A part of the equipment page, scoped by its heading. */
function part(page: Page, heading: string) {
  return page.locator('.equipment-part').filter({ has: page.getByRole('heading', { name: heading, level: 2 }) })
}

test('a photo added to a task on its page shows in its grid and on the equipment page, survives a reload, and goes when deleted', async ({ page }) => {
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
  // No label over the grid on the task page (#357): neither the v2 "saved
  // immediately" note nor a "Photos" title (doc/gui/photos.md, "Photo grid").
  await expect(page.getByText('saved immediately')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Photos' })).toHaveCount(0)

  // The equipment page shows the photo in its Photos part, and the task's row
  // carries it as its picture: the emoji fallback is gone from the row.
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const photos = part(page, 'Photos')
  await expect(photos.locator('img[data-original-name="task-photo-drum.png"]')).toBeVisible()
  const row = part(page, 'Maintenance program').locator('.list-row').filter({ hasText: 'Task Photo Grease drum' })
  await expect(row.locator('.list-row__emoji')).toHaveCount(0)
  await page.reload()
  await expect(photos.locator('img[data-original-name="task-photo-drum.png"]')).toBeVisible()
  await expect(row.locator('.list-row__emoji')).toHaveCount(0)

  // Deleted on the task's page, the photo goes from the equipment page too.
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
  await expect(photos.locator('img[data-original-name="task-photo-drum.png"]')).toHaveCount(0)
  await expect(photos).toContainText('No photos yet. Those you add to tasks and past work appear here too.')
  await expect(row.locator('.list-row__emoji')).toHaveCount(1)
  await page.reload()
  await expect(photos).toContainText('No photos yet. Those you add to tasks and past work appear here too.')
  await expect(row.locator('.list-row__emoji')).toHaveCount(1)
})

test('deleting a task says its photos go with it', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Task Photo Hint Pump' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Task Photo Hint Impeller', months_interval: 6 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })

  // A task is deleted from its own page now: its ⋯ menu, then Delete task.
  await page.goto(`/s/my-space/tasks/${task.id}`)
  await page.getByRole('button', { name: 'More actions for Task Photo Hint Impeller' }).click()
  await page.getByRole('menuitem', { name: 'Delete task' }).click()
  await expect(page.getByRole('dialog', { name: 'Delete task' }))
    .toContainText('Its 1 logged job and all photos go with it.')
})
