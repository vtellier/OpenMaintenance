import { API, apiPost, expect, test } from '../fixtures'
import type { Page } from '../fixtures'

/**
 * Flow, not a bug: the one line of an equipment's card on the Equipment
 * list, the worst line of a group's section header, the card's picture, and
 * Show out of service (doc/gui/equipments.md, "Card", "Section header" and
 * "Out of service"). The rest of the list is pinned by
 * equipment-list-and-detail.spec.ts, equipment-groups.spec.ts,
 * empty-states.spec.ts and decommissioned-equipment.spec.ts.
 * Issue: #322
 */

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/** A calendar day n days from today, as a YYYY-MM-DD date. */
function dayFromToday(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The local today, as the app's today parameter reads it. */
function today(): string {
  return dayFromToday(0)
}

/** An equipment whose monthly task, never done, is overdue: in service for 13 months. */
async function overdueEquipment(page: Page, name: string, taskNames: string[], groupId?: number) {
  const eq = await apiPost(page, '/spaces/my-space/equipments', {
    name, commissioned_at: dayFromToday(-396), group_id: groupId,
  })
  for (const taskName of taskNames) {
    await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: taskName, months_interval: 12 })
  }
  return eq
}

/** Sets a task aside through the API, as the form would. */
async function setAsideViaApi(page: Page, taskId: number, reason: string) {
  const res = await page.request.put(`${API}/tasks/${taskId}/set-aside?today=${today()}`, { data: { reason } })
  expect(res.ok(), `PUT set-aside: ${await res.text()}`).toBeTruthy()
}

function card(page: Page, name: string) {
  return page.locator('.card').filter({ hasText: name })
}

test('a card shows one line on how the equipment stands', async ({ page }) => {
  // Two overdue tasks, never done in 13 months.
  await overdueEquipment(page, 'Lines Overdue Eq', ['Lines Overdue Oil', 'Lines Overdue Belt'])
  // Never done, no in-service date: incomplete.
  const inc = await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Incomplete Eq' })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: inc.id, name: 'Lines Incomplete Gearbox', months_interval: 12 })
  // An hour meter with no reading and no task.
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines No Reading Eq', tracks_hours: true })
  // Due soon by months: in service for 350 days, a 12-month task.
  const soon = await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Due Soon Eq', commissioned_at: dayFromToday(-350) })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: soon.id, name: 'Lines Due Soon Anodes', months_interval: 12 })
  // Due soon by hours: 5 h left of a 105 h interval.
  const soonHours = await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Due Soon Hours Eq', tracks_hours: true, hours: 100 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: soonHours.id, name: 'Lines Due Soon Hours Oil', hours_interval: 105 })
  // Every task OK: in service since today.
  const fine = await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Ok Eq', commissioned_at: today() })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: fine.id, name: 'Lines Ok Flush', months_interval: 12 })
  // No task at all.
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Bare Eq' })

  await page.goto('/s/my-space/equipments')

  await expect(card(page, 'Lines Overdue Eq')).toContainText('2 overdue')
  await expect(card(page, 'Lines Incomplete Eq')).toContainText('1 may be overdue')
  await expect(card(page, 'Lines No Reading Eq')).toContainText('No reading yet')
  await expect(card(page, 'Lines Due Soon Eq')).toContainText(/Next on [A-Z][a-z]{2} \d{1,2}/)
  await expect(card(page, 'Lines Due Soon Hours Eq')).toContainText('5 h left')
  await expect(card(page, 'Lines Ok Eq')).toContainText('Nothing late')
  await expect(card(page, 'Lines Bare Eq')).toContainText('No maintenance program yet')
})

test('a card says what its set-aside tasks need, and counts them when the reasons differ', async ({ page }) => {
  const one = await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Aside One Eq', commissioned_at: today() })
  const t1 = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: one.id, name: 'Lines Aside One Rigger', months_interval: 12 })
  const t2 = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: one.id, name: 'Lines Aside One Survey', months_interval: 12 })
  await setAsideViaApi(page, t1.id, 'professional')
  await setAsideViaApi(page, t2.id, 'professional')

  const two = await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Aside Two Eq', commissioned_at: today() })
  const t3 = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: two.id, name: 'Lines Aside Two Rigger', months_interval: 12 })
  const t4 = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: two.id, name: 'Lines Aside Two Part', months_interval: 12 })
  await setAsideViaApi(page, t3.id, 'professional')
  await setAsideViaApi(page, t4.id, 'part')

  // An overdue task set aside does not make the card look late.
  const late = await overdueEquipment(page, 'Lines Aside Late Eq', ['Lines Aside Late Hull'])
  const tasks = await (await page.request.get(`${API}/spaces/my-space/tasks?today=${today()}`)).json()
  const hull = tasks.find((t: { name: string }) => t.name === 'Lines Aside Late Hull')
  await setAsideViaApi(page, hull.id, 'moment')
  expect(late.id).toBeTruthy()

  await page.goto('/s/my-space/equipments')

  await expect(card(page, 'Lines Aside One Eq')).toContainText('Needs a professional')
  await expect(card(page, 'Lines Aside Two Eq')).toContainText('2 set aside')
  await expect(card(page, 'Lines Aside Late Eq')).toContainText('Needs the right moment')
  await expect(card(page, 'Lines Aside Late Eq')).not.toContainText('overdue')
})

test('a section header shows the worst line among its cards, even collapsed', async ({ page }) => {
  const winches = await apiPost(page, '/spaces/my-space/groups', { name: 'Lines Winches' })
  await overdueEquipment(page, 'Lines Port Winch', ['Lines Port Grease', 'Lines Port Pawls'], winches.id)
  await overdueEquipment(page, 'Lines Starboard Winch', ['Lines Starboard Grease'], winches.id)

  const safety = await apiPost(page, '/spaces/my-space/groups', { name: 'Lines Safety' })
  const soon = await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Life Raft', commissioned_at: dayFromToday(-350), group_id: safety.id })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: soon.id, name: 'Lines Raft Service', months_interval: 12 })

  const deck = await apiPost(page, '/spaces/my-space/groups', { name: 'Lines Deck' })
  const fine = await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Cleat', commissioned_at: today(), group_id: deck.id })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: fine.id, name: 'Lines Cleat Check', months_interval: 12 })

  await page.goto('/s/my-space/equipments')

  const winchSection = page.locator('.equipment-group').filter({ hasText: 'Lines Winches' })
  const winchHeader = winchSection.getByRole('button', { name: /Lines Winches/ })
  await expect(winchHeader).toContainText('· 2')
  await expect(winchHeader).toContainText('3 overdue')

  const safetySection = page.locator('.equipment-group').filter({ hasText: 'Lines Safety' })
  await expect(safetySection.getByRole('button', { name: /Lines Safety/ })).toContainText('Due soon')

  // All is well: no line.
  const deckSection = page.locator('.equipment-group').filter({ hasText: 'Lines Deck' })
  const deckHeader = deckSection.getByRole('button', { name: /Lines Deck/ })
  await expect(deckHeader).toContainText('· 1')
  await expect(deckHeader).not.toContainText('overdue')
  await expect(deckHeader).not.toContainText('Due soon')
  await expect(deckHeader).not.toContainText('No reading yet')

  // A collapsed group never hides an equipment that needs attention.
  await winchHeader.click()
  await expect(winchHeader).toHaveAttribute('aria-expanded', 'false')
  await expect(winchHeader).toContainText('3 overdue')
  await expect(card(page, 'Lines Port Winch')).toBeHidden()
})

test('a card shows the equipment photo, or its emoji without one', async ({ page }) => {
  const emoji = await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Emoji Eq', icon: '⛵' })
  const photo = await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Photo Eq' })
  const res = await page.request.put(`${API}/equipments/${photo.id}/photo`, {
    multipart: { file: { name: 'lines-photo.png', mimeType: 'image/png', buffer: PNG } },
  })
  expect(res.ok(), `PUT photo: ${await res.text()}`).toBeTruthy()
  expect(emoji.id).toBeTruthy()

  await page.goto('/s/my-space/equipments')

  await expect(card(page, 'Lines Emoji Eq')).toContainText('⛵')
  await expect(card(page, 'Lines Emoji Eq').getByRole('img')).toHaveCount(0)
  await expect(card(page, 'Lines Photo Eq').getByRole('img', { name: 'Lines Photo Eq' })).toBeVisible()
})

test('an out-of-service equipment is hidden until Show out of service, then dimmed with its date, and the choice is remembered', async ({ page }) => {
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines Old Dinghy', decommissioned_at: '2024-03-03' })
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Lines New Dinghy' })

  await page.goto('/s/my-space/equipments')
  await expect(card(page, 'Lines Old Dinghy')).toHaveCount(0)
  await expect(card(page, 'Lines New Dinghy')).toBeVisible()

  // The run shares one database: earlier specs left out-of-service equipments
  // too, so the label's count is read from the API, not assumed.
  const list = await (await page.request.get(`${API}/spaces/my-space/equipments`)).json()
  const outOfService = list.filter((e: { decommissioned_at?: string | null }) => e.decommissioned_at != null).length
  const checkbox = page.getByLabel(`Show out of service (${outOfService})`)
  await expect(checkbox).not.toBeChecked()
  await checkbox.check()

  const old = card(page, 'Lines Old Dinghy')
  await expect(old).toBeVisible()
  await expect(old).toContainText('Out of service since Mar 3, 2024')
  await expect(old).toHaveClass(/card--dimmed/)

  // Remembered per browser.
  await page.reload()
  await expect(page.getByLabel(`Show out of service (${outOfService})`)).toBeChecked()
  await expect(card(page, 'Lines Old Dinghy')).toBeVisible()
})
