import { API, apiPost, expect, type Page, test } from '../fixtures'

/**
 * Feature, not a bug: equipment groups organise the Equipments list
 * (doc/gui/equipments.md, doc/gui/history.md, ADR 0002).
 * Issue: https://github.com/vtellier/OpenMaintenance/issues/112
 */

function section(page: Page, groupName: string) {
  return page.locator('.equipment-group').filter({ hasText: groupName })
}

test('a group created from the equipment form shows its equipments, its worst line, and stays collapsed after a reload', async ({ page }) => {
  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByPlaceholder('e.g. Main Engine').fill('Groups Port Winch')
  await page.getByLabel('Group', { exact: true }).selectOption({ label: '+ New group' })
  await page.getByLabel('New group name').fill('Groups Winches')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByLabel('Group', { exact: true })).toHaveValue(/^\d+$/)
  await page.getByRole('button', { name: 'Save', exact: true }).click()

  // Saving a new equipment opens its page (doc/gui/equipments.md, "Flow: Add
  // or edit an equipment"); the list is checked back on it.
  await page.waitForURL(/\/s\/my-space\/equipments\/\d+$/)
  await page.goto('/s/my-space/equipments')

  const winches = section(page, 'Groups Winches')
  const header = winches.getByRole('button', { name: /Groups Winches/ })
  await expect(header).toContainText('1')
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  await expect(winches.locator('.card').filter({ hasText: 'Groups Port Winch' })).toBeVisible()

  await header.click()
  await expect(header).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByText('Groups Port Winch')).toBeHidden()

  // An overdue task (its expiry date is past) shows on the
  // collapsed header: a collapsed group never hides an overdue equipment.
  const equipments = await (await page.request.get(`${API}/spaces/my-space/equipments`)).json()
  const portWinch = equipments.find((eq: { name: string }) => eq.name === 'Groups Port Winch')
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: portWinch.id, name: 'Groups Grease winch', kind: 'expiry', current_expiry_date: '2020-01-01' })

  await page.reload()
  await expect(header).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByText('Groups Port Winch')).toBeHidden()
  await expect(header).toContainText('1 overdue')
})

test('deleting a group keeps its equipments, now ungrouped', async ({ page }) => {
  const sails = await apiPost(page, '/spaces/my-space/groups', { name: 'Groups Sails' })
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Groups Genoa', group_id: sails.id })

  await page.goto('/s/my-space/equipments')
  await section(page, 'Groups Sails').getByRole('button', { name: 'Group actions' }).click()
  await section(page, 'Groups Sails').getByRole('button', { name: 'Delete' }).click()
  const confirm = page.getByRole('dialog', { name: 'Delete group' })
  await expect(confirm).toContainText('Delete the group "Groups Sails"? Its 1 equipment is kept and no longer belongs to a group.')
  await confirm.getByRole('button', { name: 'Delete' }).click()

  await expect(section(page, 'Groups Sails')).toHaveCount(0)
  const genoa = page.locator('.card').filter({ hasText: 'Groups Genoa' })
  await expect(genoa).toBeVisible()
  await expect(page.locator('.equipment-group').locator('.card').filter({ hasText: 'Groups Genoa' })).toHaveCount(0)
})

test('changing the icon from the edit form keeps its group', async ({ page }) => {
  const safety = await apiPost(page, '/spaces/my-space/groups', { name: 'Groups Safety' })
  const jacket = await apiPost(page, '/spaces/my-space/equipments', { name: 'Groups Life Jacket', icon: '⛵', group_id: safety.id })

  // The icon picker left the equipment page with #322: it lives in the edit
  // form (doc/gui/equipments.md, "Flow: Add or edit an equipment").
  await page.goto(`/s/my-space/equipments/${jacket.id}/edit`)
  await page.getByRole('button', { name: /Choose icon/ }).click()
  await page.getByRole('button', { name: 'Reset to 🔧' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.waitForURL(`/s/my-space/equipments/${jacket.id}`)

  await expect.poll(async () => {
    const eq = await (await page.request.get(`${API}/equipments/${jacket.id}`)).json()
    return { icon: eq.icon, group: eq.group_id }
  }).toEqual({ icon: '🔧', group: safety.id })
})

test('the History filter shows the interventions of every equipment of a group', async ({ page }) => {
  const deck = await apiPost(page, '/spaces/my-space/groups', { name: 'Groups Deck' })
  const windlass = await apiPost(page, '/spaces/my-space/equipments', { name: 'Groups Windlass', group_id: deck.id })
  const cleat = await apiPost(page, '/spaces/my-space/equipments', { name: 'Groups Cleat', group_id: deck.id })
  const engine = await apiPost(page, '/spaces/my-space/equipments', { name: 'Groups Engine' })
  for (const [eq, task] of [[windlass, 'Groups Service windlass'], [cleat, 'Groups Check cleat'], [engine, 'Groups Engine service']]) {
    const t = await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: task, months_interval: 12 })
    await apiPost(page, '/spaces/my-space/interventions', { task_id: t.id, date: '2026-01-15' })
  }

  await page.goto('/s/my-space/history')
  await page.getByLabel('Equipment', { exact: true }).selectOption({ label: '🗂️ Groups Deck' })

  const rows = page.locator('.history-item')
  await expect(rows.filter({ hasText: 'Groups Service windlass' })).toBeVisible()
  await expect(rows.filter({ hasText: 'Groups Check cleat' })).toBeVisible()
  await expect(rows.filter({ hasText: 'Groups Engine service' })).toHaveCount(0)
})

test('a group created from the form, then the form cancelled, shows as an empty section and keeps the list whole', async ({ page }) => {
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Groups Anchor' })
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Groups Zinc anode' })

  await page.goto('/s/my-space/equipments')
  await expect(page.locator('.card').filter({ hasText: 'Groups Zinc anode' })).toHaveCount(1)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByLabel('Group', { exact: true }).selectOption({ label: '+ New group' })
  await page.getByLabel('New group name').fill('Groups Mooring')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByLabel('Group', { exact: true })).toHaveValue(/^\d+$/)
  await page.getByRole('dialog', { name: 'Add equipment' }).getByRole('button', { name: 'Cancel', exact: true }).click()
  // Closing the form with changes asks first (doc/gui/design.md, "Common parts").
  await page.getByRole('alertdialog', { name: 'Leave without saving?' }).getByRole('button', { name: 'Leave' }).click()

  await expect(section(page, 'Groups Mooring')).toContainText('No equipment in this group.')
  // The cards around the new section are listed once each.
  await expect(page.locator('.card').filter({ hasText: 'Groups Anchor' })).toHaveCount(1)
  await expect(page.locator('.card').filter({ hasText: 'Groups Zinc anode' })).toHaveCount(1)
})
