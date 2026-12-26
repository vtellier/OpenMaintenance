import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'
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
 *
 * Issue #361, answer 8, extends this spec: every section title is 21 px and
 * page and section titles take weight 800 everywhere (doc/gui/design.md,
 * "Type, shape and pictures") — Home's "Do next", "Coming up", "Can't do
 * yet", "Equipment" and "Hour meters" kept the browser's 24 px because no
 * rule sized them, and the titles were 600, 700 or 800 depending on the
 * page. Not concerned: the "may be overdue" title (16 px, weight 700), the
 * titles inside the search panel, and the printed report.
 */

/** The computed size, weight and vertical margins of a heading. */
async function typeOf(h2: Locator) {
  return h2.evaluate(el => {
    const cs = getComputedStyle(el)
    return { fontSize: cs.fontSize, fontWeight: cs.fontWeight, marginTop: cs.marginTop, marginBottom: cs.marginBottom }
  })
}

/** A section title takes the 21 px and weight 800 of the spec, tight above its content. */
async function expectSectionTitle(h2: Locator, what: string) {
  await expect(h2).toBeVisible()
  const type = await typeOf(h2)
  expect(type, what).toEqual({ fontSize: '21px', fontWeight: '800', marginTop: '0px', marginBottom: '4px' })
}

/** The local today, as the app's today parameter reads it. */
function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Sets a task aside through the API, as the form would. */
async function setAsideViaApi(page: Page, taskId: number, reason: string) {
  const res = await page.request.put(`${API}/tasks/${taskId}/set-aside?today=${today()}`, { data: { reason } })
  expect(res.ok(), `PUT set-aside: ${await res.text()}`).toBeTruthy()
}

/** Deletes an equipment, its tasks and interventions with it. */
async function deleteEquipment(page: Page, id: number) {
  const res = await page.request.delete(`${API}/equipments/${id}`)
  expect(res.ok(), `DELETE /equipments/${id}: ${await res.text()}`).toBeTruthy()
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
    await expect(h2, name).toHaveCSS('font-weight', '800')
  }
})

test('Home section titles take the 21 px and weight 800 of the spec', async ({ page }) => {
  // An hour-tracked equipment with a task, and a task set aside, so every
  // block of Home shows its title (#361, answer 8: they kept the browser's
  // 24 px, no rule sizing them).
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Section Titles Home Boat', tracks_hours: true, hours: 50 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Section Titles Home Oil', months_interval: 12, hours_interval: 100 })
  const aside = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Section Titles Home Filter', months_interval: 6 })
  await setAsideViaApi(page, aside.id, 'professional')

  await page.goto('/s/my-space/')
  for (const name of ['Do next', 'Coming up', "Can't do yet", 'Equipment', 'Hour meters']) {
    const h2 = page.getByRole('heading', { name, exact: true })
    await expect(h2, name).toBeVisible()
    await expect(h2, name).toHaveCSS('font-size', '21px')
    await expect(h2, name).toHaveCSS('font-weight', '800')
  }

  await deleteEquipment(page, eq.id)
})

test('the page titles take the weight 800 of the spec', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Section Titles Weight Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Section Titles Weight Oil', months_interval: 12 })
  const inv = await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: '2026-02-03' })
  // The task page, the equipment page, History and the past-work page: their
  // h1 all read the .page h1 rule, which held weight 700 (#361, answer 8).
  for (const path of [`/s/my-space/tasks/${task.id}`, `/s/my-space/equipments/${eq.id}`, '/s/my-space/history', `/s/my-space/history/${inv.id}`]) {
    await page.goto(path)
    const h1 = page.locator('.page h1').first()
    await expect(h1, path).toBeVisible()
    await expect(h1, path).toHaveCSS('font-weight', '800')
  }

  await deleteEquipment(page, eq.id)
})

test('the Can\'t do yet page section titles take the 21 px and weight 800 of the spec', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Section Titles Aside Boat' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Section Titles Aside Oil', months_interval: 12 })
  await setAsideViaApi(page, task.id, 'professional')
  await page.goto('/s/my-space/set-aside')
  // The per-reason sections matched no h2 rule and kept the browser's 24 px
  // and bold (#361, answer 8: every section title is 21 px, weight 800).
  const h2 = page.getByRole('heading', { name: 'Needs a professional', exact: true })
  await expect(h2).toBeVisible()
  await expect(h2).toHaveCSS('font-size', '21px')
  await expect(h2).toHaveCSS('font-weight', '800')

  await deleteEquipment(page, eq.id)
})

test('the search page section titles take the 21 px and weight 800 of the spec', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Section Titles Search Boat' })
  await page.goto('/s/my-space/search?q=Section+Titles+Search')
  // The per-kind result sections matched no h2 rule either (#361, answer 8).
  const h2 = page.getByRole('heading', { name: 'Equipment', exact: true })
  await expect(h2).toBeVisible()
  await expect(h2).toHaveCSS('font-size', '21px')
  await expect(h2).toHaveCSS('font-weight', '800')

  await deleteEquipment(page, eq.id)
})
