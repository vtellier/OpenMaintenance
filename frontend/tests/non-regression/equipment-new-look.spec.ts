import { apiPost, expect, test } from '../fixtures'

/**
 * Review of #322: the equipment screens' look against the approved prototype
 * (doc/gui/design.md, "Look" and "Common parts", and the prototype):
 * fully round mint buttons instead of the square bordered .btn, no underlined
 * button-links (Update, Report, Keep it), no browser-blue links, the
 * hour-meter block mint, the name close to its notes, the group's menu button
 * a round icon button, and the page top bar on the pages below the equipment
 * section instead of a "← Back" link.
 *
 * The colors asserted are the light theme's tokens (doc/gui/design.md,
 * "Colors"): mint #e3f0f0, link #0d4b5e.
 */

const MINT = 'rgb(227, 240, 240)'
const LINK = 'rgb(13, 75, 94)'

async function roundAndMint(locator: { evaluate: (fn: (el: HTMLElement) => unknown) => Promise<unknown> }) {
  const style = await locator.evaluate(el => {
    const s = getComputedStyle(el)
    return { radius: parseFloat(s.borderTopLeftRadius), bg: s.backgroundColor }
  }) as { radius: number; bg: string }
  return style
}

test.describe('the pages below the equipment section have the page top bar', () => {
  for (const [path, heading, tag] of [
    ['edit', 'Edit equipment', 'edit'],
    ['delete', 'Delete equipment', 'delete'],
    ['edit/hours', 'Update hours', 'hours'],
    ['edit/hours/correct', 'Correct reading', 'correct'],
  ] as const) {
    test(`the ${heading} page: Back names the equipment it leads to, no "← Back" link`, async ({ page }) => {
      const eq = await apiPost(page, '/spaces/my-space/equipments', { name: `Look Topbar ${tag}`, tracks_hours: true, hours: 100 })

      await page.goto(`/s/my-space/equipments/${eq.id}/${path}`)
      await expect(page.getByRole('heading', { name: heading })).toBeVisible()

      // The page top bar of the new look (doc/gui/design.md, "Common parts"):
      // Back with the name of where it leads.
      const back = page.locator('.topbar__back')
      await expect(back).toBeVisible()
      await expect(back).toContainText(`Look Topbar ${tag}`)
      await expect(back).toHaveAttribute('href', `/s/my-space/equipments/${eq.id}`)
      await expect(page.getByText('← Back')).toHaveCount(0)
    })
  }
})

test('the equipment page keeps the prototype look: round mint buttons, no underlined button-links, mint hour meter, name close to its notes, no browser-blue links', async ({ page }) => {
  const eq = await apiPost(page, '/spaces/my-space/equipments', { name: 'Look Detail Engine', description: 'Look notes line', tracks_hours: true, hours: 512 })
  await apiPost(page, '/spaces/my-space/tasks', { equipment_id: eq.id, name: 'Look Detail Oil', months_interval: 12 })

  await page.goto(`/s/my-space/equipments/${eq.id}`)
  const name = page.getByRole('heading', { name: 'Look Detail Engine', level: 1 })
  await expect(name).toBeVisible()

  // No underlined Update: a button-link carries no underline.
  const update = page.getByRole('link', { name: 'Update', exact: true })
  await expect(update).toBeVisible()
  expect(await update.evaluate(el => getComputedStyle(el).textDecorationLine)).toBe('none')

  // The program's Add: fully round, on the mint token, not the square
  // bordered .btn.
  const add = await roundAndMint(page.getByRole('button', { name: 'Add', exact: true }))
  expect(add.radius).toBeGreaterThanOrEqual(20)
  expect(add.bg).toBe(MINT)

  // The hour-meter block is mint, as the prototype's note.
  const meter = page.locator('.hour-meter')
  await expect(meter).toBeVisible()
  expect(await meter.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(MINT)

  // The name sits close to its notes, not a section gap away.
  const gap = await page.evaluate(() => {
    const n = document.querySelector('h1')!.getBoundingClientRect()
    const p = document.querySelector('.equipment-notes')!.getBoundingClientRect()
    return p.top - n.bottom
  })
  expect(gap).toBeLessThanOrEqual(12)

  // No browser-blue link: a plain link takes the link token.
  const history = page.getByRole('link', { name: 'See all in the history' })
  await expect(history).toBeVisible()
  expect(await history.evaluate(el => getComputedStyle(el).color)).toBe(LINK)
})

test('the list keeps the prototype look: a round mint Add, and the group menu a round icon button, not a small box', async ({ page }) => {
  const group = await apiPost(page, '/spaces/my-space/groups', { name: 'Look List Group' })
  await apiPost(page, '/spaces/my-space/equipments', { name: 'Look List Winch', group_id: group.id })

  await page.goto('/s/my-space/equipments')
  const add = await roundAndMint(page.getByRole('button', { name: 'Add', exact: true }))
  expect(add.radius).toBeGreaterThanOrEqual(20)
  expect(add.bg).toBe(MINT)

  // Scope to this spec's own group: the run shares one database.
  const menu = page.locator('.equipment-group').filter({ hasText: 'Look List Group' }).getByRole('button', { name: 'Group actions' })
  await expect(menu).toBeVisible()
  const menuStyle = await menu.evaluate(el => {
    const s = getComputedStyle(el)
    return { radius: parseFloat(s.borderTopLeftRadius), border: s.borderTopWidth }
  }) as { radius: number; border: string }
  expect(menuStyle.radius).toBeGreaterThanOrEqual(20)
  expect(menuStyle.border).toBe('0px')
})
