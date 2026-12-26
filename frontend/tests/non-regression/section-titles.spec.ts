import { apiPost, expect, test } from '../fixtures'
import type { Locator } from '@playwright/test'

/**
 * Bug: the section titles "What to do", "Documents" and "Done N times" of the
 * task page, "Photos" and "About" of the equipment page, the past-work
 * page's "Photos", and the equipment page's headed parts (Maintenance
 * program, Documents, Done before) matched no h2 rule, so they kept the
 * browser's ~24 px size where design.md gives a section title 21 px and the
 * approved prototype sits tight above what it introduces
 * (doc/gui/design.md, "Type, shape and pictures"). The headed parts keep
 * their head's margins; only the size changes.
 * Issue: #357, review.
 */

/** The computed size and vertical margins of a heading. */
async function typeOf(h2: Locator) {
  return h2.evaluate(el => {
    const cs = getComputedStyle(el)
    return { fontSize: cs.fontSize, marginTop: cs.marginTop, marginBottom: cs.marginBottom }
  })
}

/** A section title takes the 21 px of the spec, tight above its content. */
async function expectSectionTitle(h2: Locator, what: string) {
  await expect(h2).toBeVisible()
  const type = await typeOf(h2)
  expect(type, what).toEqual({ fontSize: '21px', marginTop: '0px', marginBottom: '4px' })
}

test('the task page section titles take the 21 px of the spec, tight above their content', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Section Titles Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Section Titles Oil', months_interval: 12, description: 'Check the level' })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })
  // A document on the equipment, so the task page's Documents section shows
  // its title too (the task page lists the equipment's documents).
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  await page.getByLabel('Add a document', { exact: true }).setInputFiles({
    name: 'section-titles-manual.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 Section Titles manual'),
  })
  await expect(page.locator('.doc-row').filter({ hasText: 'section-titles-manual.pdf' })).toBeVisible()

  await page.goto(`/s/my-space/tasks/${task.id}`)
  await expectSectionTitle(page.locator('.task-main > section > h2'), 'the task page "What to do" title')
  const side = page.locator('.task-side > section > h2')
  await expect(side).toHaveCount(2)
  await expect(side.nth(0)).toHaveText('Documents')
  await expectSectionTitle(side.nth(0), 'the task page "Documents" title')
  await expectSectionTitle(side.nth(1), 'the task page "Done N times" title')
})

test('the equipment page Photos and About titles take the 21 px of the spec', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Section Titles Equipment' })
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  // The parts with a head (Maintenance program, Documents, Done before) hold
  // their h2 inside .equipment-part__head; only Photos and About are direct
  // children of their section.
  const titles = page.locator('.equipment-part > h2')
  await expect(titles).toHaveCount(2)
  await expect(titles.nth(0)).toHaveText('Photos')
  await expectSectionTitle(titles.nth(0), 'the equipment page "Photos" title')
  await expect(titles.nth(1)).toHaveText('About')
  await expectSectionTitle(titles.nth(1), 'the equipment page "About" title')
})

test('the past-work page Photos title takes the 21 px of the spec', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Section Titles Past Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Section Titles Past Oil', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })
  await page.goto(`/s/my-space/history/${inv.id}`)
  const title = page.locator('.photo-section > h2')
  await expect(title).toHaveText('Photos')
  await expectSectionTitle(title, 'the past-work page "Photos" title')
})

test('the equipment page heads take the 21 px of the spec too', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Section Titles Heads Boat' })
  await page.goto(`/s/my-space/equipments/${eq.id}`)
  // Maintenance program, Documents and Done before hold their h2 inside
  // .equipment-part__head, which no h2 rule reached: they kept the browser's
  // 24 px. Only the size changes — the head's own layout keeps its margins.
  for (const name of ['Maintenance program', 'Documents', 'Done before']) {
    const h2 = page.getByRole('heading', { name, exact: true })
    await expect(h2).toBeVisible()
    await expect(h2, name).toHaveCSS('font-size', '21px')
  }
})
