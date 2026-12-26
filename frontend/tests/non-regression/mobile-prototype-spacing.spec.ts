import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'
import type { Locator } from '@playwright/test'

/**
 * Bug: three spacings were looser or tighter than the approved v3.0.0
 * prototype (ux-prototype-v4.html), found side by side with it:
 * 1. Home: the Do next and Can't do yet subtitles sat 4 px under their
 *    titles, where the prototype gives title and subtitle no margin
 *    (h1, h2, h3, p { margin: 0 }).
 * 2. The equipment page: a part's first row sat right under its head
 *    (title, subtitle, button), where the prototype's section keeps a
 *    12 px gap between the head and what it introduces
 *    (section { display: flex; flex-direction: column; gap: 12px }).
 * 3. Settings: the first section sat 8 px under the page title, where the
 *    prototype's column keeps a 24 px gap (.col { gap: 24px }).
 * Issue: #357, last spacing fixes.
 *
 * Runs only in the `mobile` project (playwright.config.ts); the rules are
 * width-independent, one width pins them.
 */

/** The local today minus n days, as the API's date fields read it. */
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

/** The local today plus offset days, as the app's today parameter reads it. */
function day(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const date = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${date}`
}

/** Sets a task aside through the API, as the form would. */
async function setAsideViaApi(page: Page, taskId: number, input: Record<string, unknown>) {
  const res = await page.request.put(`${API}/tasks/${taskId}/set-aside?today=${day(0)}`, { data: input })
  expect(res.ok(), `PUT set-aside: ${await res.text()}`).toBeTruthy()
}

/** Uploads a document to an equipment through the API, as the form would. */
async function uploadDocument(page: Page, equipmentId: number, name: string, mimeType: string, buffer: Buffer) {
  const res = await page.request.post(`${API}/equipments/${equipmentId}/files`, {
    multipart: { file: { name, mimeType, buffer } },
  })
  expect(res.ok(), await res.text()).toBeTruthy()
}

/** The vertical gap in px between the bottom of `above` and the top of `below`. */
async function verticalGap(above: Locator, below: Locator): Promise<number> {
  const a = await above.boundingBox()
  const b = await below.boundingBox()
  expect(a).not.toBeNull()
  expect(b).not.toBeNull()
  return b!.y - (a!.y + a!.height)
}

test("Home: the Do next and Can't do yet subtitles sit directly under their titles, as the prototype draws them", async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Spacing Home Boat' })
  const late = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Spacing Home Oil', months_interval: 1 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: late.id, date: daysAgo(60) })
  const aside = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Spacing Home Filter', months_interval: 12 })
  await setAsideViaApi(page, aside.id, { reason: 'part' })

  await page.goto('/s/my-space/')
  await expect(page.getByRole('heading', { name: 'Do next', exact: true })).toBeVisible()
  await expect(page.locator('.cant-do-yet__subtitle')).toBeVisible()

  // No margin between a title and its subtitle: the gap of their boxes is 0.
  for (const [title, subtitle] of [
    [page.getByRole('heading', { name: 'Do next', exact: true }), page.locator('.do-next__subtitle')],
    [page.getByRole('heading', { name: "Can't do yet", exact: true }), page.locator('.cant-do-yet__subtitle')],
  ] as const) {
    // Retry the measurement: a re-render can swap the node between the
    // visibility check and boundingBox(), which returns null on a detached
    // node.
    await expect(async () => {
      expect(await verticalGap(title, subtitle)).toBeLessThanOrEqual(1)
    }).toPass()
  }
})

test("the equipment page: a part's first row clears its head by the prototype's 12 px section gap", async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Spacing Eq Engine' })
  const task = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Spacing Eq Oil', months_interval: 12 })
  await apiPost(page, '/spaces/my-space/interventions', { task_id: task.id, date: daysAgo(30) })
  await uploadDocument(page, eq.id, 'spacing-eq-manual.pdf', 'application/pdf', Buffer.from('%PDF-1.4 manual'))

  await page.goto(`/s/my-space/equipments/${eq.id}`)

  // Each part's head (title, subtitle, button) and its first row: the
  // prototype's section keeps a 12 px gap between them (section { gap: 12px }),
  // on top of the row's own 8 px of padding, which the app already has.
  for (const [part, row] of [
    [page.locator('.equipment-part').filter({ hasText: 'Maintenance program' }), page.locator('.list-row').filter({ hasText: 'Spacing Eq Oil' })],
    [page.locator('#documents'), page.locator('#documents .doc-row').filter({ hasText: 'spacing-eq-manual.pdf' })],
    [page.locator('#done-before'), page.locator('#done-before .history-item').filter({ hasText: 'Spacing Eq Oil' })],
  ] as const) {
    const head = part.locator('.equipment-part__head')
    await expect(head).toBeVisible()
    await expect(row).toBeVisible()
    await expect(async () => {
      const gap = await verticalGap(head, row)
      expect(Math.abs(gap - 12), 'the head and its first row keep a 12 px gap').toBeLessThanOrEqual(2)
    }).toPass()
  }
})

test("Settings: the first section clears the page title by the prototype's 24 px column gap", async ({ page }) => {
  await page.goto('/settings')
  // The h1 of the real page only (section.page), not a loading state's.
  const h1 = page.locator('section.page').getByRole('heading', { name: 'Settings', level: 1 })
  await expect(h1).toBeVisible()
  // The first section's title: Spaces when signed in, Account on an open
  // instance — the same rule clears whichever comes first.
  const firstTitle = page.locator('.settings-section__title').first()
  await expect(firstTitle).toBeVisible()
  await expect(async () => {
    const gap = await verticalGap(h1, firstTitle)
    expect(Math.abs(gap - 24), 'the page title and the first section keep a 24 px gap').toBeLessThanOrEqual(2)
  }).toPass()
})
