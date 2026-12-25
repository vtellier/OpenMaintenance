import { API, apiPost, expect, failedRequest, test } from '../fixtures'

/**
 * Flow, not a bug: the Group picker's options, and its inline "+ New group"
 * form, which refuses a name another group has and whose Cancel puts the
 * picker back (doc/gui/equipments.md, "The Group picker"). Creating a group from it is
 * pinned by equipment-groups.spec.ts.
 * Issue: #150, #175
 */

test('the picker lists No group, the groups by name, then + New group', async ({ page }) => {
  await apiPost(page, '/spaces/my-space/groups', { name: 'Picker Order Zulu' })
  await apiPost(page, '/spaces/my-space/groups', { name: 'picker order alpha' })

  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Add equipment' }).getByLabel('Group', { exact: true })
  await expect(picker).toHaveValue('')
  const options = picker.getByRole('option')
  await expect(options.filter({ hasText: 'Picker Order Zulu' })).toHaveCount(1)

  const labels = await options.allTextContents()
  expect(labels[0]).toBe('No group')
  expect(labels[labels.length - 1]).toBe('+ New group')
  // Each group is its icon, then its name; earlier specs left other groups.
  const names = labels.slice(1, -1).map(l => l.replace(/^\S+ /, ''))
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })))
  expect(names.indexOf('picker order alpha')).toBeLessThan(names.indexOf('Picker Order Zulu'))
})

test('"+ New group" refuses a name another group has, ignoring case, and creates nothing', async ({ page, expectErrors }) => {
  await apiPost(page, '/spaces/my-space/groups', { name: 'Picker Taken Masts' })

  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Add equipment' })
  await modal.getByLabel('Group', { exact: true }).selectOption({ label: '+ New group' })
  const newGroup = modal.locator('.group-picker__new')
  await newGroup.getByLabel('New group name').fill('picker taken MASTS')

  expectErrors(failedRequest('/api/spaces/my-space/groups', 409))
  await newGroup.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(newGroup.locator('.flash--error')).toHaveText('A group with this name already exists')
  await expect(newGroup.getByLabel('New group name')).toHaveValue('picker taken MASTS')

  const groups: { name: string }[] = await (await page.request.get(`${API}/spaces/my-space/groups`)).json()
  expect(groups.filter(g => g.name.toLowerCase() === 'picker taken masts')).toHaveLength(1)
})

// Bug: the picker showed "No group" after Cancel, while the form still saved
// the group picked before.
// Issue: https://github.com/vtellier/OpenMaintenance/issues/175
test('Cancel on "+ New group" puts the picker back to the group picked before', async ({ page }) => {
  const kept = await apiPost(page, '/spaces/my-space/groups', { name: 'Picker Kept Booms' })

  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Add equipment' })
  const picker = modal.getByLabel('Group', { exact: true })
  await picker.selectOption({ label: '🗂️ Picker Kept Booms' })
  await expect(picker).toHaveValue(String(kept.id))

  await picker.selectOption({ label: '+ New group' })
  const newGroup = modal.locator('.group-picker__new')
  await newGroup.getByLabel('New group name').fill('Picker Never created')
  // The inline form's Cancel, not the equipment form's.
  await newGroup.getByRole('button', { name: 'Cancel', exact: true }).click()

  await expect(newGroup).toHaveCount(0)
  await expect(picker).toHaveValue(String(kept.id))
  const groups: { name: string }[] = await (await page.request.get(`${API}/spaces/my-space/groups`)).json()
  expect(groups.map(g => g.name)).not.toContain('Picker Never created')

  // What the picker shows is what Save sends.
  await modal.getByPlaceholder('e.g. Main Engine').fill('Picker Kept Boom Vang')
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(modal).toHaveCount(0)
  const equipments: { name: string, group_id?: number }[] = await (await page.request.get(`${API}/spaces/my-space/equipments`)).json()
  expect(equipments.find(eq => eq.name === 'Picker Kept Boom Vang')?.group_id).toBe(kept.id)
})

// Issue: https://github.com/vtellier/OpenMaintenance/issues/175
test('Cancel on "+ New group" with No group puts the picker back to No group', async ({ page }) => {
  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Add equipment' })
  const picker = modal.getByLabel('Group', { exact: true })
  await expect(picker).toHaveValue('')

  await picker.selectOption({ label: '+ New group' })
  const newGroup = modal.locator('.group-picker__new')
  await newGroup.getByLabel('New group name').fill('Picker Never created either')
  await newGroup.getByRole('button', { name: 'Cancel', exact: true }).click()

  await expect(newGroup).toHaveCount(0)
  await expect(picker).toHaveValue('')
  await modal.getByPlaceholder('e.g. Main Engine').fill('Picker Ungrouped Fender')
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(modal).toHaveCount(0)
  const equipments: { name: string, group_id?: number | null }[] = await (await page.request.get(`${API}/spaces/my-space/equipments`)).json()
  const fender = equipments.find(eq => eq.name === 'Picker Ungrouped Fender')
  expect(fender).toBeDefined()
  expect(fender?.group_id ?? null).toBeNull()
})

// Issue: https://github.com/vtellier/OpenMaintenance/issues/175
test('Cancel on "+ New group" on the Edit page puts the picker back to the equipment\'s group', async ({ page }) => {
  const group = await apiPost(page, '/spaces/my-space/groups', { name: 'Picker Edit Winches' })
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Picker Edit Winch', group_id: group.id })

  await page.goto(`/s/my-space/equipments/${eq.id}/edit`)
  const picker = page.getByLabel('Group', { exact: true })
  await expect(picker).toHaveValue(String(group.id))
  await picker.selectOption({ label: '+ New group' })
  await page.locator('.group-picker__new').getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(picker).toHaveValue(String(group.id))
})

// Bug: with the inline "+ New group" form open, picking an existing group in
// the select left the form open and the select stuck on "+ New group", while
// the form saved the group just picked.
// Issue: https://github.com/vtellier/OpenMaintenance/issues/210
test('Picking an existing group while the "+ New group" form is open closes the form', async ({ page }) => {
  const picked = await apiPost(page, '/spaces/my-space/groups', { name: 'Picker Picked Sails' })

  await page.goto('/s/my-space/equipments')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Add equipment' })
  const picker = modal.getByLabel('Group', { exact: true })
  await picker.selectOption({ label: '+ New group' })
  const newGroup = modal.locator('.group-picker__new')
  await newGroup.getByLabel('New group name').fill('Picker Never created')

  await picker.selectOption({ label: '🗂️ Picker Picked Sails' })

  await expect(newGroup).toHaveCount(0)
  await expect(picker).toHaveValue(String(picked.id))
})
